/**
 * SQL 补全用元数据缓存。
 *
 * 设计目标：
 * - 补全需要「当前连接 + 数据库」下的表名与列名，但不能每次按键都发起 IPC；
 * - 使用 连接+库 维度的内存缓存，表清单 TTL 60 秒、列信息 TTL 5 分钟；
 * - 同一目标的加载请求去重，避免光标移动/连续输入触发重复拉取；
 * - 关键加载过程写入本地日志，便于排查补全数据缺失问题。
 */

interface ColumnEntry {
  values: string[]
  loadedAt: number
}

interface SchemaEntry {
  tables?: string[]
  tablesLoadedAt: number
  tablesLoading?: Promise<void>
  columns: Map<string, ColumnEntry>
  columnsLoading: Set<string>
}

const TABLE_TTL_MS = 60_000
const COLUMN_TTL_MS = 5 * 60_000
/** 缓存条目上限，避免长时间运行后无限增长。 */
const MAX_ENTRY_COUNT = 20

const schemaCache = new Map<string, SchemaEntry>()

function cacheKey(connId: string, database: string): string {
  return `${connId}::${database}`
}

function getEntry(connId: string, database: string): SchemaEntry {
  const key = cacheKey(connId, database)
  const existing = schemaCache.get(key)
  if (existing) return existing
  // 超出上限时淘汰最早写入的条目（Map 保持插入顺序）
  if (schemaCache.size >= MAX_ENTRY_COUNT) {
    const oldestKey = schemaCache.keys().next().value
    if (oldestKey) schemaCache.delete(oldestKey)
  }
  const created: SchemaEntry = {
    tablesLoadedAt: 0,
    tablesLoading: undefined,
    columns: new Map(),
    columnsLoading: new Set(),
  }
  schemaCache.set(key, created)
  return created
}

async function writeSchemaLog(
  level: 'info' | 'warn',
  message: string,
): Promise<void> {
  try {
    await window.logger?.write(level, 'SqlCompletion', message)
  } catch {
    // 日志失败不影响补全主流程
  }
}

/** 拉取表清单（内部去重；失败时保留旧缓存并记录日志）。 */
function loadTables(connId: string, database: string): void {
  const entry = getEntry(connId, database)
  if (entry.tablesLoading) return
  const startedAt = performance.now()
  entry.tablesLoading = (async () => {
    try {
      // 补全只需要表名，使用轻量的 getTables 而非带统计信息的 getTableSummaries
      const result = await window.database.getTables(connId, database)
      if (result.success && Array.isArray(result.data)) {
        entry.tables = result.data
        entry.tablesLoadedAt = Date.now()
        void writeSchemaLog(
          'info',
          `加载补全表清单完成: 连接=${connId}, 数据库=${database}, 表数=${entry.tables.length}, 耗时=${(performance.now() - startedAt).toFixed(1)}ms`,
        )
      } else {
        // 失败也记录时间，避免补全回调在 TTL 内反复重试造成 IPC 风暴
        entry.tablesLoadedAt = Date.now()
        void writeSchemaLog(
          'warn',
          `加载补全表清单失败: 连接=${connId}, 数据库=${database}, 原因=${result.error?.message || '未知错误'}`,
        )
      }
    } catch (error) {
      entry.tablesLoadedAt = Date.now()
      void writeSchemaLog(
        'warn',
        `加载补全表清单异常: 连接=${connId}, 数据库=${database}, 原因=${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    } finally {
      entry.tablesLoading = undefined
    }
  })()
}

/**
 * 获取表清单（同步返回已有缓存）。
 * 缓存为空或已过期时在后台刷新，本次调用返回旧数据或空数组，不阻塞补全。
 */
export function getCachedSqlTables(
  connId: string,
  database: string,
): string[] {
  if (!connId || !database) return []
  const entry = getEntry(connId, database)
  const expired = Date.now() - entry.tablesLoadedAt > TABLE_TTL_MS
  if (!entry.tables || expired) {
    loadTables(connId, database)
  }
  return entry.tables ?? []
}

/** 预热表清单缓存：打开查询上下文时提前加载，首次弹出补全即可命中。 */
export function primeSqlSchema(connId?: string, database?: string): void {
  if (!connId || !database) return
  const entry = getEntry(connId, database)
  if (!entry.tables || Date.now() - entry.tablesLoadedAt > TABLE_TTL_MS) {
    loadTables(connId, database)
  }
}

/**
 * 获取指定表的列名。
 *
 * @returns 命中缓存时返回列名数组；未加载时返回 undefined 并触发后台加载，
 *          下一次补全请求即可命中，避免在补全回调中 await 造成输入卡顿。
 */
export function getCachedTableColumns(
  connId: string,
  database: string,
  tableName: string,
): string[] | undefined {
  if (!connId || !database || !tableName) return undefined
  const entry = getEntry(connId, database)
  const cached = entry.columns.get(tableName)
  if (cached && Date.now() - cached.loadedAt <= COLUMN_TTL_MS) {
    return cached.values
  }
  if (entry.columnsLoading.has(tableName)) return cached?.values
  entry.columnsLoading.add(tableName)
  const startedAt = performance.now()
  void window.database.getTableMetadata(connId, database, tableName)
    .then(result => {
      if (result.success && result.data?.fields) {
        entry.columns.set(tableName, {
          values: result.data.fields.map(field => field.name),
          loadedAt: Date.now(),
        })
        void writeSchemaLog(
          'info',
          `加载补全列信息完成: 连接=${connId}, 数据库=${database}, 表=${tableName}, 列数=${result.data.fields.length}, 耗时=${(performance.now() - startedAt).toFixed(1)}ms`,
        )
      } else {
        // 失败结果做负缓存，避免持续输入时反复请求同一个不可用表
        entry.columns.set(tableName, { values: [], loadedAt: Date.now() })
      }
    })
    .catch(error => {
      entry.columns.set(tableName, { values: [], loadedAt: Date.now() })
      void writeSchemaLog(
        'warn',
        `加载补全列信息失败: 连接=${connId}, 数据库=${database}, 表=${tableName}, 原因=${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    })
    .finally(() => {
      entry.columnsLoading.delete(tableName)
    })
  return cached?.values
}

/** 主动失效某个连接/库的补全缓存（表结构变更后可调用）。 */
export function invalidateSqlSchema(
  connId?: string,
  database?: string,
): void {
  if (!connId) {
    schemaCache.clear()
    return
  }
  if (!database) {
    for (const key of schemaCache.keys()) {
      if (key.startsWith(`${connId}::`)) schemaCache.delete(key)
    }
    return
  }
  schemaCache.delete(cacheKey(connId, database))
}
