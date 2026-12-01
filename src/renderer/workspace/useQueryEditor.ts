/**
 * 查询 SQL 编辑器状态管理。
 *
 * 背景：
 * - 此前编辑器为受控模式（value + 每次 onChange 写全局文档状态），且光标移动也写全局状态，
 *   导致每个字符触发两次 App 级重渲染（左侧连接树、表清单、标签页全部重渲染），输入明显卡顿；
 * - 现在改为「编辑器本地持有内容 + 关键节点同步」：
 *   1. 输入期间只更新本地 ref，不触发 React 状态更新；
 *   2. 首次输入立即同步一次，保证「未保存标记」「执行按钮可用」及时生效；
 *   3. 失焦、卸载、执行、保存时再同步/读取最新内容；
 *   4. 外部更新（片段插入、打开文件、另存为）通过 executeEdits 回写，保留撤销栈。
 */
import { useCallback, useEffect, useRef } from 'react'
import type { MutableRefObject } from 'react'
import type { OnMount } from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import {
  registerEditor,
  unregisterEditor,
} from '../monaco/editorRegistry'
import {
  bindSqlEditorContext,
  unbindSqlEditorContext,
} from '../monaco/sqlCompletion'
import { writeWorkspaceLog } from './workspaceLog'

interface UseQueryEditorOptions {
  documentId: string
  sql: string
  dirty: boolean
  connId: string
  database: string
  /** 将编辑器最新内容同步到全局文档状态 */
  onCommitSql: (patch: { sql: string; dirty: boolean }) => void
}

interface QueryEditorController {
  editorRef: MutableRefObject<editor.IStandaloneCodeEditor | undefined>
  handleEditorMount: OnMount
  handleEditorChange: (value?: string) => void
}

export function useQueryEditor({
  documentId,
  sql,
  dirty,
  connId,
  database,
  onCommitSql,
}: UseQueryEditorOptions): QueryEditorController {
  const editorRef = useRef<editor.IStandaloneCodeEditor>()
  /** 编辑器内的实时内容，输入期间唯一数据源 */
  const latestSqlRef = useRef(sql)
  /** 最近一次同步到全局文档状态的内容 */
  const syncedSqlRef = useRef(sql)
  const dirtyRef = useRef(dirty)
  /** 外部回写标志，避免程序化 executeEdits 被当成用户输入再次提交 */
  const applyingExternalRef = useRef(false)
  const contextRef = useRef({ connId, database })
  const commitRef = useRef(onCommitSql)
  const disposablesRef = useRef<Array<{ dispose: () => void }>>([])

  // 每次渲染保持最新回调与上下文引用，供事件回调使用（不触发额外渲染）
  commitRef.current = onCommitSql
  contextRef.current = { connId, database }
  dirtyRef.current = dirty

  /** 主动把最新内容同步到全局状态（失焦/卸载等场景） */
  const flushSql = useCallback((reason: string) => {
    const value = latestSqlRef.current
    if (value === syncedSqlRef.current) return
    syncedSqlRef.current = value
    dirtyRef.current = true
    commitRef.current({ sql: value, dirty: true })
    void writeWorkspaceLog(
      'info',
      `同步查询编辑器内容: 文档=${documentId}, 原因=${reason}, 长度=${value.length}`,
      'QueryEditor',
    )
  }, [documentId])

  // 外部 sql 变更（片段插入 / 打开文件 / 另存为）回写编辑器，保留撤销栈
  useEffect(() => {
    // sql 与最近一次提交值相同，说明是自身同步回声，不能覆盖用户正在输入的内容
    if (sql === syncedSqlRef.current) return
    latestSqlRef.current = sql
    syncedSqlRef.current = sql
    const editorInstance = editorRef.current
    const model = editorInstance?.getModel()
    if (!editorInstance || !model || model.getValue() === sql) return
    applyingExternalRef.current = true
    try {
      editorInstance.executeEdits('sqltool-external-sync', [{
        range: model.getFullModelRange(),
        text: sql,
        forceMoveMarkers: true,
      }])
      editorInstance.pushUndoStop()
    } finally {
      applyingExternalRef.current = false
    }
    void writeWorkspaceLog(
      'info',
      `外部 SQL 更新已写回编辑器: 文档=${documentId}, 长度=${sql.length}`,
      'QueryEditor',
    )
  }, [documentId, sql])

  const handleEditorChange = useCallback((value?: string) => {
    if (value === undefined) return
    latestSqlRef.current = value
    if (applyingExternalRef.current) return
    // 已处于未保存状态时，输入期间不再写全局状态，避免每次按键触发整棵组件树重渲染
    if (dirtyRef.current) return
    dirtyRef.current = true
    syncedSqlRef.current = value
    commitRef.current({ sql: value, dirty: true })
    void writeWorkspaceLog(
      'info',
      `查询编辑器首次修改: 文档=${documentId}, 长度=${value.length}`,
      'QueryEditor',
    )
  }, [documentId])

  const handleBlur = useCallback(() => {
    flushSql('失焦')
  }, [flushSql])

  const handleEditorMount = useCallback<OnMount>((mountedEditor) => {
    const editorInstance = mountedEditor as editor.IStandaloneCodeEditor
    editorRef.current = editorInstance
    const currentValue = editorInstance.getValue()
    latestSqlRef.current = currentValue
    syncedSqlRef.current = currentValue
    registerEditor(documentId, editorInstance)
    bindSqlEditorContext(editorInstance.getModel(), contextRef.current)
    disposablesRef.current.push(
      editorInstance.onDidBlurEditorText(handleBlur),
    )
    void writeWorkspaceLog(
      'info',
      `查询编辑器已挂载: 文档=${documentId}, 连接=${contextRef.current.connId || '未选择'}, 数据库=${contextRef.current.database || '未选择'}, 初始长度=${currentValue.length}`,
      'QueryEditor',
    )
  }, [documentId, handleBlur])

  // 连接/数据库切换时更新补全上下文并预热元数据
  useEffect(() => {
    const model = editorRef.current?.getModel()
    if (model) bindSqlEditorContext(model, { connId, database })
  }, [connId, database])

  // 组件卸载：兜底同步未落库内容并清理注册表/补全上下文
  useEffect(() => {
    const instance = editorRef.current
    if (instance) {
      // 兼容 React StrictMode 的双次 effect：重新注册，避免首次清理后丢失编辑器引用
      registerEditor(documentId, instance)
      bindSqlEditorContext(instance.getModel(), contextRef.current)
    }
    return () => {
      flushSql('卸载')
      disposablesRef.current.forEach(disposable => disposable.dispose())
      disposablesRef.current = []
      const editorInstance = editorRef.current
      const model = editorInstance?.getModel()
      if (model) unbindSqlEditorContext(model)
      if (editorInstance) unregisterEditor(documentId, editorInstance)
      editorRef.current = undefined
    }
  }, [documentId, flushSql])

  return { editorRef, handleEditorMount, handleEditorChange }
}
