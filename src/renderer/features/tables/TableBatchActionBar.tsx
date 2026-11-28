import React from 'react'
import {
  ClearOutlined,
  CloseOutlined,
  DeleteOutlined,
  ExportOutlined,
} from '@ant-design/icons'

interface TableBatchActionBarProps {
  count: number
  onDelete: () => void
  onTruncate: () => void
  onExport: () => void
  onClear: () => void
}

/** 表清单多选后出现的紧凑批量操作区 */
export function TableBatchActionBar({
  count,
  onDelete,
  onTruncate,
  onExport,
  onClear,
}: TableBatchActionBarProps) {
  return (
    <div className="table-overview__batch" role="group" aria-label="批量操作">
      <span className="table-overview__batch-count">已选 {count} 个表</span>
      <button type="button" className="is-danger" onClick={onDelete} title="批量删除表">
        <DeleteOutlined />
        <span>删除</span>
      </button>
      <button type="button" className="is-danger" onClick={onTruncate} title="批量清空表数据">
        <ClearOutlined />
        <span>清空</span>
      </button>
      <button type="button" onClick={onExport} title="批量导出表数据">
        <ExportOutlined />
        <span>导出</span>
      </button>
      <button type="button" onClick={onClear} title="清除选择">
        <CloseOutlined />
        <span>清除</span>
      </button>
    </div>
  )
}
