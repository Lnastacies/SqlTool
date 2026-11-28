import React from 'react'
import { Button, Select, Space, Table, Tag, Tooltip, Typography } from 'antd'
import type { TableExportObjectMetadata } from '../../types'

const { Text } = Typography

interface TableExportContentStepProps {
  objects: TableExportObjectMetadata[]
  selectedNames: string[]
  columnsByObject: Record<string, string[]>
  /** 字段仍在后台加载，用于在字段列给出加载提示 */
  fieldsLoading?: boolean
  onSelectedNamesChange: (names: string[]) => void
  onColumnsChange: (name: string, columns: string[]) => void
}

/**
 * 导出第一步：选择导出对象与字段。
 * 对象列表使用 Table + Checkbox 行选择，
 * 字段选择附带"全选/清空"快捷按钮，减少逐项操作。
 */
export default function TableExportContentStep({
  objects,
  selectedNames,
  columnsByObject,
  fieldsLoading,
  onSelectedNamesChange,
  onColumnsChange,
}: TableExportContentStepProps) {
  const selected = new Set(selectedNames)
  const totalFields = selectedNames.reduce(
    (sum, name) => sum + (columnsByObject[name]?.length || 0),
    0,
  )

  return (
    <div className="table-export-content">
      <Table
        size="small"
        rowKey="name"
        pagination={false}
        // 矮窗口下按视口收缩表格高度，保证底部按钮仍在可视区
        scroll={{ y: 'max(140px, min(380px, calc(100vh - 400px)))' }}
        dataSource={objects}
        rowSelection={{
          selectedRowKeys: selectedNames,
          preserveSelectedRowKeys: true,
          onChange: keys => onSelectedNamesChange(keys.map(String)),
        }}
        columns={[
          {
            title: '对象',
            dataIndex: 'name',
            width: 220,
            ellipsis: true,
            render: (name, object) => (
              <Space size={4} title={name}>
                <Tag color={object.objectType === 'view' ? 'cyan' : 'blue'}>
                  {object.objectType === 'view' ? '视图' : '表'}
                </Tag>
                <span>{name}</span>
              </Space>
            ),
          },
          {
            title: '导出字段',
            key: 'columns',
            render: (_, object) => {
              const current = columnsByObject[object.name] || []
              const isDisabled = !selected.has(object.name)
              // 字段尚未返回时先不挂载 Select：上百个 Select 会拖慢弹窗首帧，
              // 等分批字段到达后再逐批替换为真实字段选择器。
              if (object.columns.length === 0) {
                return (
                  <Text type="secondary">
                    {fieldsLoading ? '字段加载中…' : '暂无字段'}
                  </Text>
                )
              }
              return (
                // 窄窗口下允许换行：Select 与“全选/清空”不再挤出单元格
                <Space size={6} wrap style={{ width: '100%' }}>
                  <Select
                    mode="multiple"
                    size="small"
                    maxTagCount="responsive"
                    style={{ flex: '1 1 160px', minWidth: 140 }}
                    disabled={isDisabled}
                    value={current}
                    placeholder="选择导出字段"
                    options={object.columns.map(column => ({
                      value: column,
                      label: column,
                    }))}
                    onChange={columns => onColumnsChange(object.name, columns)}
                  />
                  {/* 快捷操作：全选或清空字段，减少逐项点击 */}
                  <Tooltip title="全选字段">
                    <Button
                      size="small"
                      type="link"
                      disabled={isDisabled}
                      onClick={() => onColumnsChange(object.name, object.columns)}
                    >
                      全选
                    </Button>
                  </Tooltip>
                  {current.length > 0 && (
                    <Tooltip title="清空字段">
                      <Button
                        size="small"
                        type="link"
                        disabled={isDisabled}
                        onClick={() => onColumnsChange(object.name, [])}
                      >
                        清空
                      </Button>
                    </Tooltip>
                  )}
                </Space>
              )
            },
          },
          {
            title: '字段数',
            key: 'count',
            width: 70,
            align: 'right',
            render: (_, object) => {
              const count = (columnsByObject[object.name] || []).length
              if (!selected.has(object.name)) {
                return <Text type="secondary">-</Text>
              }
              if (fieldsLoading && object.columns.length === 0) {
                return <Text type="secondary">加载中</Text>
              }
              return <Text strong>{count}/{object.columns.length}</Text>
            },
          },
        ]}
      />

      {/* 汇总信息条 */}
      <div className="table-export-content__summary">
        <Text type="secondary">
          已选择 <Text strong>{selectedNames.length}</Text> 个对象，
          共 <Text strong>{totalFields}</Text> 个字段
        </Text>
      </div>
    </div>
  )
}
