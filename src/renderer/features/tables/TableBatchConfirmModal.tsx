import React from 'react'
import { Modal, Tag } from 'antd'
import type { TableBatchAction } from './tableBatchOperations'

interface TableBatchConfirmModalProps {
  open: boolean
  action: TableBatchAction
  tables: string[]
  /** 存在未提交数据修改的表，用于确认提示 */
  dirtyTables?: string[]
  onCancel: () => void
  onConfirm: () => void
}

/** 确认框最多直接列出的表名数量，超出后折叠显示总数 */
const MAX_VISIBLE_TABLES = 8

const ACTION_TITLE: Record<TableBatchAction, string> = {
  delete: '批量删除表',
  truncate: '批量清空表数据',
}

export function TableBatchConfirmModal({
  open,
  action,
  tables,
  dirtyTables = [],
  onCancel,
  onConfirm,
}: TableBatchConfirmModalProps) {
  const visibleTables = tables.slice(0, MAX_VISIBLE_TABLES)
  const hiddenCount = tables.length - visibleTables.length
  const isDelete = action === 'delete'

  return (
    <Modal
      open={open}
      title={ACTION_TITLE[action]}
      okText={isDelete ? '确认删除' : '确认清空'}
      cancelText="取消"
      okButtonProps={{ danger: isDelete }}
      onOk={onConfirm}
      onCancel={onCancel}
      destroyOnClose
    >
      <div className="table-batch-confirm">
        <p className={`table-batch-confirm__warning${isDelete ? ' is-danger' : ''}`}>
          {isDelete
            ? '将永久删除以下表的表结构与全部数据，删除后不可恢复。'
            : '将清空以下表的全部数据，仅保留表结构。'}
        </p>
        <div className="table-batch-confirm__list">
          {visibleTables.map(table => (
            <Tag key={table} className="table-batch-confirm__tag">{table}</Tag>
          ))}
          {hiddenCount > 0 && (
            <Tag className="table-batch-confirm__tag is-more">
              …等共 {tables.length} 张表
            </Tag>
          )}
        </div>
        <p className="table-batch-confirm__summary">
          共 {tables.length} 张表
          {dirtyTables.length > 0 && `，其中 ${dirtyTables.length} 张存在未提交的数据修改`}
        </p>
      </div>
    </Modal>
  )
}
