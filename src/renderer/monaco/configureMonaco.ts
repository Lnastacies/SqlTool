import { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import { registerSqlCompletionProvider } from './sqlCompletion'

export function configureMonaco(): void {
  // Electron 生产环境禁止加载远程脚本，Monaco 及 Worker 必须随应用本地打包。
  self.MonacoEnvironment = {
    getWorker: () => new EditorWorker(),
  }
  loader.config({ monaco })

  // SQL 补全提供者只依赖内置 sql 语言标识，注册一次即可全局生效
  registerSqlCompletionProvider()

  void window.logger?.write(
    'info',
    'Monaco',
    '已配置本地 Monaco 运行时、编辑器 Worker 与 SQL 智能补全',
  )
}
