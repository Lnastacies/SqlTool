import type { IPCResponse } from '../../types'

export type TableBatchAction = 'delete' | 'truncate'

export interface TableBatchFailure {
  table: string
  reason: string
}

export interface TableBatchProgress {
  processed: number
  total: number
  currentTable: string
  succeeded: number
  failed: number
}

export interface TableBatchSummary {
  action: TableBatchAction
  total: number
  succeeded: string[]
  failed: TableBatchFailure[]
  cancelled: boolean
}

export interface RunTableBatchOptions {
  action: TableBatchAction
  connId: string
  database: string
  tables: string[]
  /** 复用既有单表 IPC，不在渲染层拼 SQL */
  execute: (tableName: string) => Promise<IPCResponse<unknown>>
  onProgress?: (progress: TableBatchProgress) => void
  /** 单表成功后的界面联动（关闭数据标签、刷新已打开数据页等） */
  onTableSucceeded?: (tableName: string) => void | Promise<void>
  shouldStop?: () => boolean
}

const ACTION_LABEL: Record<TableBatchAction, string> = {
  delete: '删除',
  truncate: '清空',
}

/** 日志中的表名预览，避免一次性写入过多表名 */
const LOG_PREVIEW_LIMIT = 10

function formatTableNamesForLog(tables: string[]): string {
  if (tables.length === 0) return '无'
  const preview = tables.slice(0, LOG_PREVIEW_LIMIT).join(',')
  return tables.length > LOG_PREVIEW_LIMIT
    ? `${preview} 等 ${tables.length} 张表`
    : preview
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 批量删除/清空编排：逐表顺序执行，单表失败不中断整体。
 * 每张表完成后回调进度，最终返回成功/失败汇总。
 */
export async function runTableBatchOperation(
  options: RunTableBatchOptions,
): Promise<TableBatchSummary> {
  const {
    action,
    connId,
    database,
    tables,
    execute,
    onProgress,
    onTableSucceeded,
    shouldStop,
  } = options
  const label = ACTION_LABEL[action]
  const summary: TableBatchSummary = {
    action,
    total: tables.length,
    succeeded: [],
    failed: [],
    cancelled: false,
  }

  void window.logger.write(
    'info',
    'TableBatch',
    `批量${label}开始: 连接=${connId}, 数据库=${database}, 表数=${tables.length}, 表=${formatTableNamesForLog(tables)}`,
  )

  for (let index = 0; index < tables.length; index += 1) {
    if (shouldStop?.()) {
      summary.cancelled = true
      void window.logger.write(
        'info',
        'TableBatch',
        `批量${label}被用户中止: 已处理=${index}/${tables.length}`,
      )
      break
    }

    const table = tables[index]
    const startedAt = Date.now()
    try {
      const response = await execute(table)
      if (!response.success) {
        throw new Error(
          response.error?.detail
          || response.error?.message
          || `${label}表失败`,
        )
      }
      summary.succeeded.push(table)
      void window.logger.write(
        'info',
        'TableBatch',
        `批量${label}表成功: 表=${table}, 耗时=${Date.now() - startedAt}ms`,
      )
      await onTableSucceeded?.(table)
    } catch (error) {
      const reason = errorMessage(error)
      summary.failed.push({ table, reason })
      void window.logger.write(
        'error',
        'TableBatch',
        `批量${label}表失败: 表=${table}, 原因=${reason}, 耗时=${Date.now() - startedAt}ms`,
      )
    }

    onProgress?.({
      processed: index + 1,
      total: tables.length,
      currentTable: table,
      succeeded: summary.succeeded.length,
      failed: summary.failed.length,
    })
  }

  const failureDetail = summary.failed.length > 0
    ? summary.failed.map(item => `${item.table}(${item.reason})`).join('; ')
    : '无'
  void window.logger.write(
    summary.failed.length > 0 ? 'warn' : 'info',
    'TableBatch',
    `批量${label}汇总: 成功=${summary.succeeded.length}, 失败=${summary.failed.length}, 取消=${summary.cancelled}, 失败详情=${failureDetail}`,
  )

  return summary
}
