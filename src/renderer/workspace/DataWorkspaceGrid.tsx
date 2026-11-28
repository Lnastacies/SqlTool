import React, { memo, useMemo, useRef } from 'react'
import { Table } from 'antd'
import CellValueDisplay from './CellValueDisplay'
import DataColumnHeader from './DataColumnHeader'
import DataCellEditor from './DataCellEditor'
import { describeCellEditor } from './cellEditorUtils'
import type { DataGridRow } from './dataEditingTypes'
import { useDataGridBodyHeight } from './useDataGridBodyHeight'
import { useVirtualColumnWindow } from './useVirtualColumnWindow'
import type { DataWorkspaceDocument } from './workspaceTypes'

/** 选择列宽度，需与 rowSelection.columnWidth 保持一致 */
const SELECTION_COLUMN_WIDTH = 30
/** 列数超过该阈值才启用横向窗口化，避免普通表引入额外开销 */
const VIRTUAL_COLUMN_THRESHOLD = 24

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
  // 行高只与当前表格上下文相关；不要把 total 放进 key，
  // 否则异步补齐总数时会重新观察容器并再次强制回流。
  const bodyHeight = useDataGridBodyHeight(
    gridRef,
    [document.id, document.columns.length, document.pageSize].join(':'),
    document.id,
  )
  const fieldMap = useMemo(
    () => new Map(
      document.fields.flatMap(field => [
        [field.name, field] as const,
        [field.name.toLowerCase(), field] as const,
      ]),
    ),
    [document.fields],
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
  // 每列宽度只算一次：既用于列定义，也用于横向窗口计算
  const columnWidths = useMemo(
    () => document.columns.map(column => getColumnWidth(
      fieldMap.get(column) || fieldMap.get(column.toLowerCase()),
    )),
    [document.columns, fieldMap],
  )
  // 列较多时按横向滚动位置做窗口化，只渲染可视区附近的列
  const columnWindow = useVirtualColumnWindow(
    gridRef,
    columnWidths,
    SELECTION_COLUMN_WIDTH,
    document.columns.length > VIRTUAL_COLUMN_THRESHOLD,
  )
  const windowStart = columnWindow?.start ?? 0
  const windowEnd = columnWindow?.end ?? document.columns.length - 1

  // 只构建窗口内的列；200 列时表头与单元格数量从 200+ 降到约 10 个。
  // 窗口外部分用左右占位列补齐宽度，保证总宽度与滚动条一致。
  const columns = useMemo(() => {
    const built = document.columns
      .slice(windowStart, windowEnd + 1)
      .map(column => {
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
    if (!columnWindow) return built
    // 占位列只负责撑宽，不渲染内容，且位于可视区之外
    return [
      {
        key: '__virtual-left',
        title: '' as const,
        width: columnWindow.leftWidth,
        className: 'data-virtual-spacer',
        render: () => null,
      },
      ...built,
      {
        key: '__virtual-right',
        title: '' as const,
        width: columnWindow.rightWidth,
        className: 'data-virtual-spacer',
        render: () => null,
      },
    ]
  }, [
    document.columns,
    document.primaryKeys,
    document.query.sorts,
    windowStart,
    windowEnd,
    columnWindow,
    fieldMap,
    editMode,
    deletedRows,
    sampleValues,
    onCellChange,
    onSortChange,
  ])

  // 宽表场景下启用虚拟滚动，仅渲染可视区域的行/列，避免上百列时卡顿
  const totalColumnWidth = useMemo(
    () => SELECTION_COLUMN_WIDTH + columnWidths.reduce(
      (sum, width) => sum + width,
      0,
    ),
    [columnWidths],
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
          columnWidth: SELECTION_COLUMN_WIDTH,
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
// 注意：不能因为 document 引用相同就直接跳过渲染——行勾选状态
// （selectedRowKeys）是独立 props，数据文档不变时也必须响应。
export default memo(DataWorkspaceGrid, (prev, next) => {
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
