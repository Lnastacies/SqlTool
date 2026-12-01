/**
 * SQL 智能补全。
 *
 * 提供四类提示：
 * 1. SQL 关键字 / 内置函数 / 语句片段（静态词库）；
 * 2. 当前连接与数据库下的表名（异步缓存，补全回调内不做 await）；
 * 3. 语句中 FROM / JOIN 引用的表及其列名；
 * 4. 输入 `别名.` / `表名.` 时的列名成员补全。
 *
 * 性能约定：补全回调必须同步返回，元数据统一由 sqlSchemaCache 后台加载，
 * 避免在按键路径上产生 IPC 等待导致输入卡顿。
 */
import * as monaco from 'monaco-editor'
import {
  SQL_FUNCTIONS,
  SQL_KEYWORDS,
  SQL_SNIPPETS,
} from './sqlCompletionCatalog'
import {
  getCachedSqlTables,
  getCachedTableColumns,
  primeSqlSchema,
} from './sqlSchemaCache'

export interface SqlEditorContext {
  connId: string
  database: string
}

/** 模型 -> 查询上下文（连接/数据库），由 QueryWorkspace 在挂载与切换上下文时写入。 */
const contextByModel = new WeakMap<
  monaco.editor.ITextModel,
  SqlEditorContext
>()

let providerRegistered = false

/** 绑定编辑器模型对应的查询上下文，并预热表清单缓存。 */
export function bindSqlEditorContext(
  model: monaco.editor.ITextModel | null | undefined,
  context: SqlEditorContext,
): void {
  if (!model) return
  contextByModel.set(model, context)
  primeSqlSchema(context.connId, context.database)
}

/** 解绑模型上下文，避免编辑器销毁后残留引用。 */
export function unbindSqlEditorContext(
  model: monaco.editor.ITextModel | null | undefined,
): void {
  if (!model) return
  contextByModel.delete(model)
}

/** 判断某个单词是否属于不应被当作别名的子句关键字。 */
const CLAUSE_KEYWORDS = new Set([
  'WHERE', 'ON', 'GROUP', 'ORDER', 'HAVING', 'LIMIT', 'OFFSET', 'UNION',
  'SET', 'VALUES', 'RETURNING', 'WINDOW', 'FOR', 'LOCK', 'INTO',
])

interface ReferencedTable {
  table: string
  alias?: string
}

/** 解析引用表时最多回看的字符数，避免超大 SQL 每次按键都扫描全文。 */
const REFERENCE_SCAN_LIMIT = 8000

/** 读取光标前的文本（限制长度），用于解析 FROM/JOIN 引用。 */
function getRecentTextBeforeCursor(
  model: monaco.editor.ITextModel,
  position: monaco.Position,
): string {
  const text = model.getValueInRange(new monaco.Range(
    1, 1, position.lineNumber, position.column,
  ))
  return text.length > REFERENCE_SCAN_LIMIT
    ? text.slice(-REFERENCE_SCAN_LIMIT)
    : text
}

/** 去掉标识符的引号，并只保留最后一段（schema.table -> table）。 */
function normalizeIdentifier(raw: string): string {
  const cleaned = raw.replace(/[`"[\]]/g, '').trim()
  if (!cleaned) return ''
  const segments = cleaned.split('.')
  return segments[segments.length - 1] || ''
}

/** 从 SQL 文本中解析 FROM / JOIN 引用的表及别名。 */
function extractReferencedTables(text: string): ReferencedTable[] {
  const pattern = /\b(?:from|join)\s+([A-Za-z0-9_$`"[\].]+)(?:\s+(?:as\s+)?([A-Za-z0-9_$`"]+))?/gi
  const result: ReferencedTable[] = []
  const seen = new Set<string>()
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    const table = normalizeIdentifier(match[1])
    if (!table || !/^[A-Za-z_][A-Za-z0-9_$]*$/.test(table)) continue
    let alias = match[2] ? normalizeIdentifier(match[2]) : undefined
    if (alias && CLAUSE_KEYWORDS.has(alias.toUpperCase())) alias = undefined
    const key = `${table.toLowerCase()}::${alias?.toLowerCase() || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ table, alias })
    // 仅解析最近引用的少量表，避免长 SQL 生成过量候选
    if (result.length >= 3) break
  }
  return result
}

/** 生成关键字插入文本：跟随当前输入的大小写习惯。 */
function matchCase(keyword: string, typedWord: string): string {
  if (typedWord && /^[A-Z]/.test(typedWord)) return keyword
  return keyword.toLowerCase()
}

function toRange(
  position: monaco.Position,
  word: monaco.editor.IWordAtPosition,
): monaco.Range {
  return new monaco.Range(
    position.lineNumber,
    word.startColumn,
    position.lineNumber,
    word.endColumn,
  )
}

/** 构造静态词库建议（关键字 / 函数 / 片段）。 */
function buildStaticSuggestions(
  typedWord: string,
  range: monaco.Range,
): monaco.languages.CompletionItem[] {
  const suggestions: monaco.languages.CompletionItem[] = []
  for (const keyword of SQL_KEYWORDS) {
    suggestions.push({
      label: keyword,
      kind: monaco.languages.CompletionItemKind.Keyword,
      detail: 'SQL 关键字',
      insertText: matchCase(keyword, typedWord),
      filterText: keyword,
      sortText: `2_${keyword}`,
      range,
    })
  }
  for (const fn of SQL_FUNCTIONS) {
    suggestions.push({
      label: fn,
      kind: monaco.languages.CompletionItemKind.Function,
      detail: 'SQL 函数',
      insertText: `${matchCase(fn, typedWord)}(\${1})`,
      insertTextRules:
        monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
      filterText: fn,
      sortText: `3_${fn}`,
      range,
    })
  }
  for (const snippet of SQL_SNIPPETS) {
    suggestions.push({
      label: snippet.label,
      kind: monaco.languages.CompletionItemKind.Snippet,
      detail: snippet.detail,
      insertText: snippet.body,
      insertTextRules:
        monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
      filterText: snippet.label,
      sortText: `4_${snippet.label}`,
      range,
    })
  }
  return suggestions
}

/** 构造列名建议。 */
function buildColumnSuggestions(
  columns: string[],
  table: string,
  range: monaco.Range,
): monaco.languages.CompletionItem[] {
  return columns.map(column => ({
    label: column,
    kind: monaco.languages.CompletionItemKind.Field,
    detail: `列 · ${table}`,
    insertText: column,
    filterText: column,
    sortText: `1_${column}`,
    range,
  }))
}

/** 构造表名建议。 */
function buildTableSuggestions(
  tables: string[],
  range: monaco.Range,
): monaco.languages.CompletionItem[] {
  return tables.map(table => ({
    label: table,
    kind: monaco.languages.CompletionItemKind.Struct,
    detail: '表',
    insertText: table,
    filterText: table,
    sortText: `0_${table}`,
    range,
  }))
}

/**
 * 处理 `别名.` / `表名.` 成员补全。
 * 返回 null 表示当前光标不在成员访问位置，需要走普通补全。
 */
function buildMemberSuggestions(
  model: monaco.editor.ITextModel,
  position: monaco.Position,
  context: SqlEditorContext,
  range: monaco.Range,
): monaco.languages.CompletionItem[] | null {
  const linePrefix = model.getLineContent(position.lineNumber)
    .slice(0, position.column - 1)
  const memberMatch = /([`"[\].A-Za-z0-9_$]+)\.([`"A-Za-z0-9_$]*)$/.exec(linePrefix)
  if (!memberMatch) return null

  const qualifier = normalizeIdentifier(memberMatch[1])
  if (!qualifier) return null

  const textBeforeCursor = getRecentTextBeforeCursor(model, position)
  const referenced = extractReferencedTables(textBeforeCursor)
  const matched = referenced.find(item =>
    (item.alias && item.alias.toLowerCase() === qualifier.toLowerCase())
    || item.table.toLowerCase() === qualifier.toLowerCase())
  const table = matched?.table || qualifier
  const columns = getCachedTableColumns(context.connId, context.database, table)
  if (!columns) return []
  return buildColumnSuggestions(columns, table, range)
}

/** 注册 SQL 补全提供者（全局仅注册一次）。 */
export function registerSqlCompletionProvider(): void {
  if (providerRegistered) return
  providerRegistered = true

  monaco.languages.registerCompletionItemProvider('sql', {
    triggerCharacters: ['.'],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position)
      const range = toRange(position, word)
      const context = contextByModel.get(model)
      const suggestions: monaco.languages.CompletionItem[] = []

      if (context) {
        const memberSuggestions = buildMemberSuggestions(
          model,
          position,
          context,
          range,
        )
        if (memberSuggestions) {
          // 成员补全只返回列，避免关键字干扰
          return { suggestions: memberSuggestions }
        }
      }

      // 静态词库始终可用，保证未选择数据库时也能获得语法提示
      suggestions.push(...buildStaticSuggestions(word.word, range))

      if (context) {
        suggestions.push(
          ...buildTableSuggestions(
            getCachedSqlTables(context.connId, context.database),
            range,
          ),
        )
        const textBeforeCursor = getRecentTextBeforeCursor(model, position)
        const referenced = extractReferencedTables(textBeforeCursor)
        for (const item of referenced) {
          const columns = getCachedTableColumns(
            context.connId,
            context.database,
            item.table,
          )
          if (columns?.length) {
            suggestions.push(
              ...buildColumnSuggestions(columns, item.table, range),
            )
          }
        }
      }

      return { suggestions }
    },
  })

  void window.logger?.write(
    'info',
    'SqlCompletion',
    '已注册 SQL 智能补全（关键字/函数/片段/表名/列名）',
  )
}
