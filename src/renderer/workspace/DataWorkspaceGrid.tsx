import React, { memo, useMemo, useRef } from 'react'
import { Table } from 'antd'
import CellValueDisplay from './CellValueDisplay'
import DataColumnHeader from './DataColumnHeader'
import DataCellEditor from './DataCellEditor'
import { describeCellEditor } from './cellEditorUtils'
import type { DataGridRow } from './dataEditingTypes'
import { useDataGridBodyHeight } from './useDataGridBodyHeight'
import type { DataWorkspaceDocument } from './workspaceTypes'

interface DataWorkspaceGridProps {
  document: DataWorkspaceDocument
  rows: DataGridRow[]
  editMode: boolean
  selectedRowKeys: string[]
  pendingRows: Record<string, unknown>
  deletedRows: Record<string, unknown>
  onSelectionChange: (keys: string[]) => void
  onCellChange: (
    record: DataGridRow,
    column: string,
    value: unknown,
  ) => void
  onSortChange: (column: string) => void
}

function DataWorkspaceGrid({
  document,
  rows,
  editMode,
  selectedRowKeys,
  pendingRows,
  deletedRows,
  onSelectionChange,
  onCellChange,
  onSortChange,
}: DataWorkspaceGridProps) {
  const gridRef = useRef<HTMLDivElement>(null)
  const bodyHeight = useDataGridBodyHeight(
    gridRef,
    [
      document.id,
      document.columns.join('\u0000'),
      document.pageSize,
      document.total,
    ].join(':'),
    document.id,
  )
  const fieldMap = new Map(
    document.fields.flatMap(field => [
      [field.name, field] as const,
      [field.name.toLowerCase(), field] as const,
    ]),
  )
  // 每列只取一次样本值，避免在每个单元格渲染时重复扫描全部行
  const sampleValues = useMemo(() => {
    const samples = new Map<string, unknown>()
    for (const column of document.columns) {
      for (const row of document.rows) {
        if (row[column] !== null && row[column] !== undefined) {
          samples.set(column, row[column])
          break
        }
      }
    }
    return samples
  }, [document.columns, document.rows])
  const columns = document.columns.map(column => {
    const field = fieldMap.get(column) || fieldMap.get(column.toLowerCase())
    const primary = (
      document.primaryKeys.includes(column)
      || Boolean(field?.primary)
    )
    return {
      title: (
        <DataColumnHeader
          column={column}
          field={field}
          primary={primary}
          sortDirection={document.query.sorts.find(
            sort => sort.field === column,
          )?.direction}
          onSort={() => onSortChange(column)}
        />
      ),
      key: column,
      width: getColumnWidth(field),
      ellipsis: true,
      render: (_value: unknown, record: DataGridRow) => {
        const value = record.data[column]
        const isDraft = record.kind === 'draft'
        const usesDefault = (
          isDraft
          && !Object.prototype.hasOwnProperty.call(record.data, column)
        )
        return editMode && !deletedRows[record.identity] ? (
          <DataCellEditor
            value={value}
            field={field}
            isDraft={isDraft}
            sampleValue={sampleValues.get(column)}
            onChange={nextValue => onCellChange(record, column, nextValue)}
          />
        ) : (
          <CellValueDisplay value={value} useDefault={usesDefault} />
        )
      },
    }
  })

  // 宽表场景下启用虚拟滚动，仅渲染可视区域的行/列，避免上百列时卡顿
  const totalColumnWidth = 30 + columns.reduce(
    (sum, column) => sum + (column.width || 142),
    0,
  )

  return (
    <div
      ref={gridRef}
      className="data-workspace__grid-shell"
      style={{
        '--data-grid-body-height': `${bodyHeight}px`,
      } as React.CSSProperties}
    >
      <Table<DataGridRow>
        virtual
        columns={columns}
        dataSource={rows}
        rowKey={record => record.identity}
        rowSelection={{
          columnWidth: 30,
          selectedRowKeys,
          preserveSelectedRowKeys: true,
          onChange: keys => onSelectionChange(keys.map(String)),
          getCheckboxProps: record => ({
            disabled: Boolean(deletedRows[record.identity]),
          }),
        }}
        rowClassName={record => {
          const classes = []
          if (record.kind === 'draft') classes.push('data-row--inserted')
          if (deletedRows[record.identity]) {
            classes.push('data-row--deleted')
          } else if (pendingRows[record.identity]) {
            classes.push('data-row--modified')
          }
          return classes.join(' ')
        }}
        loading={document.loading}
        bordered
        size="small"
        scroll={{ x: totalColumnWidth, y: bodyHeight }}
        pagination={false}
      />
    </div>
  )
}

// 异步补齐总行数时仅 document.total 变化，此时无需重绘整张表格。
// 只比较真正影响表格内容的字段，避免宽表被整块重建。
export default memo(DataWorkspaceGrid, (prev, next) => {
  if (prev.document === next.document) return true
  const a = prev.document
  const b = next.document
  return (
    a.id === b.id
    && a.columns === b.columns
    && a.rows === b.rows
    && a.fields === b.fields
    && a.primaryKeys === b.primaryKeys
    && a.query === b.query
    && a.loading === b.loading
    && a.editable === b.editable
    && prev.rows === next.rows
    && prev.editMode === next.editMode
    && prev.selectedRowKeys === next.selectedRowKeys
    && prev.pendingRows === next.pendingRows
    && prev.deletedRows === next.deletedRows
  )
})

function getColumnWidth(
  field: DataWorkspaceDocument['fields'][number] | undefined,
): number {
  const kind = describeCellEditor(field, undefined).kind
  if (kind === 'json' || kind === 'binary') return 220
  if (kind === 'datetime') return 168
  if (kind === 'date' || kind === 'time' || kind === 'enum') return 138
  if (kind === 'boolean') return 104
  return 142
}
