import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReloadOutlined from '@ant-design/icons/ReloadOutlined'
import TableOutlined from '@ant-design/icons/TableOutlined'
import { Dropdown, Empty, Table, Tooltip } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import {
  DATABASE_OBJECT_ACTIONS,
  type DatabaseObjectAction,
} from '../features/database-objects/databaseObjectPresentation'
import type {
  DatabaseObjectSelection,
} from '../features/database-objects/databaseObjectModel'
import type { TableSummary } from '../types'
import {
  formatTableDateTime,
  formatTableSize,
} from './tableSummaryFormat'
import {
  buildTableObjectContextMenu,
} from '../features/tables/tableObjectContextMenu'
import { TableBatchActionBar } from '../features/tables/TableBatchActionBar'
import { useTableSelection } from '../features/tables/useTableSelection'
import type { TableBatchAction } from '../features/tables/tableBatchOperations'
import DebouncedSearchInput from '../components/DebouncedSearchInput'
import {
  buildTableSearchIndex,
  createTableSearchFilter,
} from './tableOverviewSearch'

/** 超过该耗时（毫秒）的搜索相关计算写入日志，便于后续排查输入卡顿 */
const SEARCH_SLOW_LOG_THRESHOLD_MS = 8
/** 表数量超过该值时，索引重建耗时也写入日志 */
const SEARCH_LOG_ROW_THRESHOLD = 500

interface DatabaseTableOverviewProps {
  database: string
  rows: TableSummary[]
  loading: boolean
  error: string
  selectedObject: DatabaseObjectSelection | null
  onSelectObject: (selection: DatabaseObjectSelection) => void
  onOpenTable: (tableName: string) => void
  onTableAction: (
    action: DatabaseObjectAction,
    tableName?: string,
  ) => void
  onBatchAction: (action: TableBatchAction, tableNames: string[]) => void
  onBatchExport: (tableNames: string[]) => void
  /** 顶部导入向导：无需先选表，进入全量目标表选择 */
  onOpenImportWizard: () => void
  /** 顶部导出向导：无勾选时进入全量表勾选 */
  onOpenExportWizard: () => void
  onRefresh: () => void
}

export default function DatabaseTableOverview({
  database,
  rows,
  loading,
  error,
  selectedObject,
  onSelectObject,
  onOpenTable,
  onTableAction,
  onBatchAction,
  onBatchExport,
  onOpenImportWizard,
  onOpenExportWizard,
  onRefresh,
}: DatabaseTableOverviewProps) {
  const [searchText, setSearchText] = useState('')
  const [contextMenuName, setContextMenuName] = useState('')
  const {
    selectedNames,
    setSelectedNames,
    pruneSelection,
    clearSelection,
  } = useTableSelection(database)
  const selectedName = selectedObject?.kind === 'table'
    ? selectedObject.name
    : ''

  useEffect(() => {
    setSearchText('')
    setContextMenuName('')
  }, [database])

  // 表列表刷新后剔除已不存在的表，避免批量操作命中过期选择
  useEffect(() => {
    if (!loading) pruneSelection(rows.map(row => row.name))
  }, [loading, rows, pruneSelection])

  // 勾选链路可观测性：只在批量操作条出现/消失时写一次日志。
  // 逐行勾选不写日志，避免每次点击都走 IPC 反而拖慢主线程。
  const batchBarVisibleRef = useRef(false)
  useEffect(() => {
    const visible = selectedNames.length > 0
    if (visible === batchBarVisibleRef.current) return
    batchBarVisibleRef.current = visible
    void window.logger.write(
      'info',
      'TableBatch',
      `表清单批量操作条${visible ? '显示' : '隐藏'}: 数据库=${database}, 当前已选=${selectedNames.length}`,
    )
  }, [selectedNames.length, database])

  // 表名小写索引：只在列表数据变化时重建，避免每次输入都对全部表名重复做大小写转换
  const indexBuildMsRef = useRef(0)
  const searchIndex = useMemo(() => {
    const startedAt = performance.now()
    const built = buildTableSearchIndex(rows)
    indexBuildMsRef.current = performance.now() - startedAt
    return built
  }, [rows])

  // 索引重建只在列表规模较大时记录一次，避免逐键刷日志
  const indexLoggedRef = useRef<typeof searchIndex | null>(null)
  useEffect(() => {
    if (indexLoggedRef.current === searchIndex) return
    indexLoggedRef.current = searchIndex
    if (searchIndex.rows.length < SEARCH_LOG_ROW_THRESHOLD) return
    void window.logger.write(
      'info',
      'TableSearch',
      `表清单搜索索引重建: 数据库=${database}, 表数=${searchIndex.rows.length}, 耗时=${indexBuildMsRef.current.toFixed(1)}ms`,
    )
  }, [database, searchIndex])

  // 过滤器带关键字结果缓存：连续退格/重输时直接复用上次结果
  const filterTableRows = useMemo(
    () => createTableSearchFilter(searchIndex),
    [searchIndex],
  )

  const filteredRows = useMemo(() => {
    const startedAt = performance.now()
    const matched = filterTableRows(searchText)
    const elapsed = performance.now() - startedAt
    // 只记录慢路径：匹配已不是瓶颈，出现异常耗时时再落日志便于排查
    if (elapsed >= SEARCH_SLOW_LOG_THRESHOLD_MS) {
      void window.logger.write(
        'warn',
        'TableSearch',
        `表清单搜索匹配耗时偏高: 数据库=${database}, 关键字=${searchText}, 表数=${rows.length}, 命中=${matched.length}, 耗时=${elapsed.toFixed(1)}ms`,
      )
    }
    return matched
  }, [database, filterTableRows, rows.length, searchText])

  // 列定义与渲染函数与选择状态无关，缓存后避免每次勾选都重建整张表的列
  const columns = useMemo<ColumnsType<TableSummary>>(() => [
    {
      key: 'name',
      title: '名称',
      dataIndex: 'name',
      width: 210,
      fixed: 'left',
      render: name => (
        <span className="table-overview__name">
          <TableOutlined />
          <span>{name}</span>
        </span>
      ),
    },
    {
      key: 'rowCount',
      title: '记录行数',
      dataIndex: 'rowCount',
      width: 92,
      align: 'right',
      render: value => value == null ? '' : Number(value).toLocaleString(),
    },
    {
      key: 'sizeBytes',
      title: '大小',
      dataIndex: 'sizeBytes',
      width: 88,
      align: 'right',
      render: formatTableSize,
    },
    {
      key: 'createdAt',
      title: '已创建',
      dataIndex: 'createdAt',
      width: 156,
      render: formatTableDateTime,
    },
    {
      key: 'updatedAt',
      title: '已修改',
      dataIndex: 'updatedAt',
      width: 156,
      render: formatTableDateTime,
    },
    {
      key: 'engine',
      title: '引擎',
      dataIndex: 'engine',
      width: 100,
    },
    {
      key: 'comment',
      title: '注释',
      dataIndex: 'comment',
      width: 220,
      ellipsis: true,
    },
    {
      key: 'type',
      title: '类型',
      dataIndex: 'type',
      width: 90,
    },
  ], [])

  // 勾选回调保持稳定，并用内容比较避免相同选择触发额外渲染
  const handleSelectionChange = useCallback((keys: React.Key[]) => {
    const next = keys.map(String)
    setSelectedNames(previous => (
      previous.length === next.length
      && previous.every((name, index) => name === next[index])
        ? previous
        : next
    ))
  }, [setSelectedNames])

  // 选择配置缓存：只有已选集合变化时才更新，稳定列/数据后表格不会整块重建
  const rowSelection = useMemo(() => ({
    selectedRowKeys: selectedNames,
    preserveSelectedRowKeys: true,
    columnWidth: 30,
    onChange: handleSelectionChange,
  }), [selectedNames, handleSelectionChange])

  const rowClassName = useCallback(
    (row: TableSummary) => (row.name === selectedName
      ? 'ant-table-row-selected'
      : ''),
    [selectedName],
  )

  const onRow = useCallback((row: TableSummary) => ({
    onClick: () => onSelectObject({ name: row.name, category: 'tables', kind: 'table' }),
    onDoubleClick: () => onOpenTable(row.name),
    onContextMenu: () => {
      onSelectObject({ name: row.name, category: 'tables', kind: 'table' })
      setContextMenuName(row.name)
    },
  }), [onSelectObject, onOpenTable])

  return (
    <section className="table-overview">
      <header className="table-overview__titlebar">
        <TableOutlined />
        <strong>表</strong>
        <span>@ {database}</span>
      </header>
      <div className="table-overview__toolbar">
        <div className="table-overview__commands">
          {DATABASE_OBJECT_ACTIONS.tables.map(action => (
            <button
              key={action.id}
              type="button"
              title={action.label}
              aria-label={action.label}
              disabled={loading || (
                action.requiresSelection
                && !selectedName
                && action.id !== 'import'
                && action.id !== 'export'
              )}
              onClick={() => {
                // 顶部导入/导出向导独立入口：
                // - 导入：无需先选表，进入全量目标表选择；
                // - 导出：已有勾选时只导出勾选表，否则进入全量表勾选。
                if (action.id === 'import') {
                  onOpenImportWizard()
                  return
                }
                if (action.id === 'export') {
                  if (selectedNames.length > 0) {
                    void window.logger.write(
                      'info',
                      'TableBatch',
                      `顶部导出按已勾选集合执行: 数据库=${database}, 已选=${selectedNames.length}`,
                    )
                    onBatchExport([...selectedNames])
                    return
                  }
                  onOpenExportWizard()
                  return
                }
                // 有勾选行时，删除/清空也按选中集合走批量确认。
                // 否则工具栏只作用于“最后点选”的单行，容易与批量操作区混淆，
                // 出现“勾选多张却只删掉一张”的情况。
                const batchAction: TableBatchAction | null = action.id === 'delete'
                  ? 'delete'
                  : action.id === 'truncate' ? 'truncate' : null
                if (batchAction && selectedNames.length > 0) {
                  void window.logger.write(
                    'info',
                    'TableBatch',
                    `工具栏${action.label}按已选集合执行: 数据库=${database}, 已选=${selectedNames.length}, 表=${selectedNames.slice(0, 10).join(',')}${selectedNames.length > 10 ? ' 等' : ''}`,
                  )
                  onBatchAction(batchAction, [...selectedNames])
                  return
                }
                onTableAction(action, selectedName || undefined)
              }}
            >
              {action.icon}
              <span>{action.label}</span>
            </button>
          ))}
          <Tooltip title="刷新表列表">
            <button
              type="button"
              aria-label="刷新表列表"
              disabled={loading}
              onClick={onRefresh}
            >
              <ReloadOutlined spin={loading} />
            </button>
          </Tooltip>
        </div>
        {selectedNames.length > 0 && (
          <TableBatchActionBar
            count={selectedNames.length}
            onDelete={() => onBatchAction('delete', [...selectedNames])}
            onTruncate={() => onBatchAction('truncate', [...selectedNames])}
            onExport={() => onBatchExport([...selectedNames])}
            onClear={clearSelection}
          />
        )}
        <DebouncedSearchInput
          className="table-overview__search"
          placeholder="搜索表"
          disabled={loading}
          resetKey={database}
          onDebouncedChange={setSearchText}
        />
      </div>
      {error && <div className="table-overview__error">{error}</div>}
      <Dropdown
        open={Boolean(contextMenuName)}
        trigger={['contextMenu']}
        menu={{
          items: buildTableObjectContextMenu({
            onAction: action => {
              const tableName = contextMenuName
              setContextMenuName('')
              onTableAction(action, tableName)
            },
          }),
        }}
        onOpenChange={open => {
          if (!open) setContextMenuName('')
        }}
      >
        <div className="table-overview__table">
          <Table<TableSummary>
            rowKey="name"
            size="small"
            columns={columns}
            dataSource={filteredRows}
            loading={loading}
            pagination={false}
            scroll={{ x: 1142, y: 'calc(100vh - 218px)' }}
            rowSelection={rowSelection}
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={searchText ? '没有匹配的表' : '该数据库暂无表'}
                />
              ),
            }}
            rowClassName={rowClassName}
            onRow={onRow}
          />
        </div>
      </Dropdown>
      <footer className="table-overview__summary">
        {loading ? '正在读取表明细' : `${filteredRows.length} 个表`}
      </footer>
    </section>
  )
}
