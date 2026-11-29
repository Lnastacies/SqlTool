import React, { memo, useMemo, useRef, useState } from 'react'
import { Table } from 'antd'
import CellValueDisplay, { formatCellValueText } from './CellValueDisplay'
import CellValuePreviewModal from './CellValuePreviewModal'
import DataColumnHeader from './DataColumnHeader'
import DataCellEditor from './DataCellEditor'
import { describeCellEditor } from './cellEditorUtils'
import type { DataGridRow } from './dataEditingTypes'
import ResizableHeaderCell from './ResizableHeaderCell'
import { useDataGridBodyHeight } from './useDataGridBodyHeight'
import { useElementWidth } from './useElementWidth'
import { useResizableColumnWidths } from './useResizableColumnWidths'
import { useVirtualColumnWindow } from './useVirtualColumnWindow'
import { writeWorkspaceLog } from './workspaceLog'
import type { DataWorkspaceDocument } from './workspaceTypes'

/** 选择列宽度，需与 rowSelection.columnWidth 保持一致 */
const SELECTION_COLUMN_WIDTH = 30
/** 列数超过该阈值才启用横向窗口化，避免普通表引入额外开销 */
const VIRTUAL_COLUMN_THRESHOLD = 24
/**
 * 自定义表头单元格：注入列宽拖拽分隔线。
 * 定义在模块级，保证 components 引用稳定，避免 antd 内部 getComponent 每次重建。
 */
const GRID_COMPONENTS = {
  header: { cell: ResizableHeaderCell },
}

interface CellPreviewState {
  column: string
  text: string
}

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
  // 每列默认宽度只算一次；用户拖拽过的列由 useResizableColumnWidths 覆盖
  const defaultColumnWidths = useMemo(
    () => document.columns.map(column => getColumnWidth(
      fieldMap.get(column) || fieldMap.get(column.toLowerCase()),
    )),
    [document.columns, fieldMap],
  )
  // 最终列宽同时用于列定义和横向窗口计算，保证占位列与滚动条总宽一致
  const {
    widths: columnWidths,
    resizeColumn,
    resetColumn,
  } = useResizableColumnWidths(
    document.id,
    defaultColumnWidths,
    document.columns,
  )
  // 双击单元格时展示完整内容：行高固定 23px 无法换行，长文本只能弹窗查看
  const [cellPreview, setCellPreview] = useState<CellPreviewState | null>(null)
  const viewportWidth = useElementWidth(gridRef)
  // 宽表场景下启用虚拟滚动，仅渲染可视区域的行/列，避免上百列时卡顿
  const totalColumnWidth = useMemo(
    () => SELECTION_COLUMN_WIDTH + columnWidths.reduce(
      (sum, width) => sum + width,
      0,
    ),
    [columnWidths],
  )
  /**
   * 尾部填充列的宽度。
   * antd 的表格宽度取 max(scroll.x, 100%)，当所有列宽之和小于容器宽度时，
   * 浏览器会把剩余空间分摊到所有列上，导致拖宽一列时其他列一起变化。
   * 这里补一个不可拖拽的空白列吃掉剩余空间，让每列声明宽度严格生效。
   */
  const fillerWidth = Math.max(0, viewportWidth - totalColumnWidth)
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
      .map((column, offset) => {
        const field = fieldMap.get(column) || fieldMap.get(column.toLowerCase())
        const primary = (
          document.primaryKeys.includes(column)
          || Boolean(field?.primary)
        )
        // 窗口化后 built 的下标是相对窗口的，需要换算回整表列宽
        const columnWidth = columnWidths[windowStart + offset]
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
          width: columnWidth,
          ellipsis: true,
          // 拖拽结束/双击恢复时才写日志，避免拖拽过程高频写文件
          onHeaderCell: (() => ({
            onResize: (nextWidth: number) => resizeColumn(column, nextWidth),
            onResizeEnd: (nextWidth: number) => {
              void writeWorkspaceLog(
                'info',
                `调整列宽: 文档=${document.id}, 表=${JSON.stringify(document.objectName)}, 列=${column}, 宽度=${nextWidth}px`,
              )
            },
            onResizeReset: () => {
              resetColumn(column)
              void writeWorkspaceLog(
                'info',
                `重置列宽: 文档=${document.id}, 表=${JSON.stringify(document.objectName)}, 列=${column}`,
              )
            },
          })) as unknown as () => React.HTMLAttributes<HTMLTableCellElement>,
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
              <CellValueDisplay
                value={value}
                useDefault={usesDefault}
                // 只读模式下双击展开完整内容；编辑模式由输入框接管
                onDoubleClick={() => setCellPreview({
                  column,
                  text: formatCellValueText(value, usesDefault),
                })}
              />
            )
          },
        }
      })
    if (!columnWindow) {
      if (fillerWidth < 2) return built
      // 普通表尾部填充列：只撑满剩余宽度，保证各列声明宽度不被浏览器分摊
      return [
        ...built,
        {
          key: '__grid_filler',
          title: '' as const,
          width: fillerWidth,
          className: 'data-virtual-spacer data-grid-filler',
          render: () => null,
        },
      ]
    }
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
    document.id,
    document.objectName,
    windowStart,
    windowEnd,
    columnWindow,
    columnWidths,
    fillerWidth,
    resizeColumn,
    resetColumn,
    fieldMap,
    editMode,
    deletedRows,
    sampleValues,
    onCellChange,
    onSortChange,
  ])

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
        components={GRID_COMPONENTS}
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
      <CellValuePreviewModal
        column={cellPreview?.column ?? null}
        text={cellPreview?.text ?? ''}
        onClose={() => setCellPreview(null)}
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
