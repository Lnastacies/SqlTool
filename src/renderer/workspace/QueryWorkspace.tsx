import React, { useCallback, useEffect, useState } from 'react'
import { message } from 'antd'
import Editor from '@monaco-editor/react'
import type { ConnectionData } from '../types'
import type { QueryExecutionMode } from './queryExecutionSql'
import QueryResultPanel from './QueryResultPanel'
import QueryWorkspaceToolbar from './QueryWorkspaceToolbar'
import {
  connectionEnvStyle,
  normalizeConnectionColor,
} from '../features/connections/connectionEnvColor'
import type { QueryWorkspaceDocument } from './workspaceTypes'
import { buildQueryResultCsv } from './queryResultCsv'
import { useQueryEditor } from './useQueryEditor'

/** 编辑器配置保持常量引用，避免父组件重渲染时反复 updateOptions。 */
const QUERY_EDITOR_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 13,
  fontFamily: "'Consolas', 'Monaco', 'Courier New', monospace",
  wordWrap: 'on' as const,
  automaticLayout: true,
  scrollBeyondLastLine: false,
  tabSize: 4,
  insertSpaces: false,
  // 输入过程中即时弹出补全（关键字/函数/片段/表名/列名）
  quickSuggestions: { other: true, comments: false, strings: true },
  suggestOnTriggerCharacters: true,
  acceptSuggestionOnEnter: 'on' as const,
  tabCompletion: 'on' as const,
  wordBasedSuggestions: 'currentDocument' as const,
  // 防止补全弹窗被编辑器容器的 overflow 裁切
  fixedOverflowWidgets: true,
}

interface QueryWorkspaceProps {
  document: QueryWorkspaceDocument
  /** 当前应用主题：查询编辑器必须跟随，避免浅色界面出现固定黑底编辑区 */
  theme: 'light' | 'dark'
  connections: Map<string, ConnectionData>
  activeConnections: Set<string>
  onExecute: (documentId: string, mode: QueryExecutionMode) => void
  onCancel: (documentId: string) => void
  onContextChange: (
    documentId: string,
    patch: { connId?: string; database?: string },
  ) => void
  onTransaction: (
    documentId: string,
    action: 'begin' | 'commit' | 'rollback',
  ) => void
  onUpdate: (
    documentId: string,
    patch: Partial<QueryWorkspaceDocument>,
  ) => void
}

export default function QueryWorkspace({
  document,
  theme,
  connections,
  activeConnections,
  onExecute,
  onCancel,
  onContextChange,
  onTransaction,
  onUpdate,
}: QueryWorkspaceProps) {
  const [databases, setDatabases] = useState<string[]>([])

  // 编辑器内容本地持有，仅在首次输入/失焦/卸载等关键节点同步到全局状态，
  // 避免每个字符触发 App 级重渲染导致输入卡顿
  const handleCommitSql = useCallback((
    patch: { sql: string; dirty: boolean },
  ) => {
    onUpdate(document.id, patch)
  }, [document.id, onUpdate])

  const { handleEditorMount, handleEditorChange } = useQueryEditor({
    documentId: document.id,
    sql: document.sql,
    dirty: document.dirty,
    connId: document.connId,
    database: document.database,
    onCommitSql: handleCommitSql,
  })

  useEffect(() => {
    if (!document.connId || !activeConnections.has(document.connId)) {
      setDatabases([])
      return
    }

    let cancelled = false
    window.database.getDatabases(document.connId)
      .then(result => {
        if (!cancelled) {
          setDatabases(
            result.success && Array.isArray(result.data) ? result.data : [],
          )
        }
      })
      .catch(error => {
        console.error('加载查询数据库列表失败:', error)
        void window.logger?.write(
          'error',
          'QueryWorkspace',
          `加载查询数据库列表失败: 会话=${document.id}, 连接=${document.connId}, 原因=${error instanceof Error ? error.message : String(error)}`,
        )
        if (!cancelled) setDatabases([])
      })
    return () => {
      cancelled = true
    }
  }, [activeConnections, document.connId, document.id])

  const handleExportResult = useCallback(() => {
    // 优先导出当前选中的结果集，否则取最近一次执行的结果
    const activeIndex = document.activeResultIndex >= 0
      ? document.activeResultIndex
      : document.resultSets.length - 1
    const resultSet = document.resultSets[activeIndex]
    if (!resultSet) {
      message.warning('没有可导出的查询结果')
      return
    }
    const suggestedName = `${(document.name || '查询').replace(/[<>:"/\\|?*]/g, '_')}_结果${activeIndex + 1}.csv`
    void window.resultExport.exportCsv({ suggestedName, content: buildQueryResultCsv(resultSet) })
      .then(result => {
        if (!result.success) {
          const detail = result.error?.message ?? '未知错误'
          message.error(`导出查询结果失败：${detail}`)
          return
        }
        if (result.data?.cancelled) {
          message.info('已取消导出')
          return
        }
        message.success(`查询结果已导出：${result.data?.filePath ?? ''}`)
      })
      .catch(error => {
        const detail = error instanceof Error ? error.message : String(error)
        void window.logger?.write(
          'error',
          'QueryWorkspace',
          `导出查询结果失败: 会话=${document.id}, 结果集=${activeIndex + 1}, 原因=${detail}`,
        )
        message.error(`导出查询结果失败：${detail}`)
      })
  }, [document])

  // 关键主题日志：切换明暗主题时记录编辑器实际使用的 Monaco 主题，便于排查黑底问题
  useEffect(() => {
    void window.logger?.write(
      'info',
      'QueryWorkspace',
      `查询编辑器应用主题: 会话=${document.id}, 主题=${theme}, Monaco=${theme === 'dark' ? 'sqltool-dark' : 'sqltool-light'}`,
    )
  }, [document.id, theme])

  return (
    <div
      className={`query-panel${
        normalizeConnectionColor(connections.get(document.connId)?.color)
          ? ' query-panel--env'
          : ''
      }`}
      style={connectionEnvStyle(connections.get(document.connId)?.color)}
    >
      <QueryWorkspaceToolbar
        document={document}
        connections={connections}
        activeConnections={activeConnections}
        databases={databases}
        onExecute={mode => onExecute(document.id, mode)}
        onCancel={() => onCancel(document.id)}
        onContextChange={patch => onContextChange(document.id, patch)}
        onTransaction={action => onTransaction(document.id, action)}
        onExport={handleExportResult}
      />

      <div className="query-editor-container">
        <Editor
          height="100%"
          language="sql"
          theme={theme === 'dark' ? 'sqltool-dark' : 'sqltool-light'}
          // 非受控初始化：输入过程由 Monaco 内部维护，避免受控值回流造成光标跳动与重渲染
          defaultValue={document.sql}
          onMount={handleEditorMount}
          onChange={handleEditorChange}
          options={QUERY_EDITOR_OPTIONS}
        />
      </div>

      <QueryResultPanel
        document={document}
        onActiveResultChange={activeResultIndex => {
          onUpdate(document.id, { activeResultIndex })
        }}
      />
    </div>
  )
}
