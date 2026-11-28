import React from 'react'
import { Button, Modal, Progress } from 'antd'
import type { TableBatchAction, TableBatchSummary } from './tableBatchOperations'

interface TableBatchProgressModalProps {
  open: boolean
  action: TableBatchAction
  running: boolean
  processed: number
  total: number
  currentTable: string
  summary?: TableBatchSummary
  onClose: () => void
}

const ACTION_TITLE: Record<TableBatchAction, string> = {
  delete: '批量删除表',
  truncate: '批量清空表数据',
}

export function TableBatchProgressModal({
  open,
  action,
  running,
  processed,
  total,
  currentTable,
  summary,
  onClose,
}: TableBatchProgressModalProps) {
  const percent = total > 0 ? Math.round((processed / total) * 100) : 0
  const failedCount = summary?.failed.length || 0

  return (
    <Modal
      open={open}
      title={ACTION_TITLE[action]}
      closable={!running}
      maskClosable={false}
      keyboard={!running}
      footer={running ? null : <Button onClick={onClose}>关闭</Button>}
      onCancel={onClose}
    >
      <div className="table-batch-progress">
        <Progress
          percent={percent}
          status={!running && failedCount > 0 ? 'exception' : 'active'}
          showInfo={false}
          size="small"
        />
        <p className="table-batch-progress__text">
          {running
            ? `处理中 ${processed}/${total}${currentTable ? `，最近完成：${currentTable}` : ''}`
            : `处理完成：成功 ${summary?.succeeded.length || 0} / 失败 ${failedCount}`}
        </p>
        {!running && failedCount > 0 && (
          <div className="table-batch-progress__failures">
            {summary?.failed.map(item => (
              <div key={item.table} className="table-batch-progress__failure">
                <span className="table-batch-progress__failure-table">{item.table}</span>
                <span className="table-batch-progress__failure-reason">{item.reason}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
