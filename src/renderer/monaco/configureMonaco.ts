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

  // 与全局主题变量保持一致：浅色编辑器背景使用 --surface(#ffffff)，
  // 深色编辑器背景使用 --surface(#1f2125)，避免查询窗口固定黑底。
  monaco.editor.defineTheme('sqltool-light', {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#ffffff',
    },
  })
  monaco.editor.defineTheme('sqltool-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#1f2125',
    },
  })

  // SQL 补全提供者只依赖内置 sql 语言标识，注册一次即可全局生效
  registerSqlCompletionProvider()

  void window.logger?.write(
    'info',
    'Monaco',
    '已配置本地 Monaco 运行时、编辑器 Worker 与 SQL 智能补全',
  )
}
