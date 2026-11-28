import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Modal, Steps, message } from 'antd'
import type {
  DatabaseType,
  TableExportBatchRequest,
  TableExportObjectMetadata,
  TableExportOptions,
} from '../../types'
import TableExportContentStep from './TableExportContentStep'
import TableExportFormatStep from './TableExportFormatStep'
import TableExportReviewStep from './TableExportReviewStep'
import { createTableExportOptions } from './tableTransferDefaults'

interface TableExportDialogProps {
  open: boolean
  databaseType: DatabaseType
  objects: TableExportObjectMetadata[]
  initialSelection?: string[]
  exporting: boolean
  /** 字段仍在后台分批加载，用于提示与拦截“下一步” */
  fieldsLoading?: boolean
  onCancel: () => void
  onExport: (request: TableExportBatchRequest) => Promise<void>
}

function initialObjectNames(
  objects: TableExportObjectMetadata[],
  preferred: string[] = [],
): string[] {
  const available = new Set(objects.map(object => object.name))
  const selected = preferred.filter(name => available.has(name))
  return selected.length > 0 ? selected : objects.slice(0, 1).map(item => item.name)
}

export default function TableExportDialog({
  open,
  databaseType,
  objects,
  initialSelection,
  exporting,
  fieldsLoading,
  onCancel,
  onExport,
}: TableExportDialogProps) {
  const [step, setStep] = useState(0)
  const [selectedNames, setSelectedNames] = useState<string[]>([])
  const [columnsByObject, setColumnsByObject] = useState<
    Record<string, string[]>
  >({})
  const [options, setOptions] = useState<
    Omit<TableExportOptions, 'columns'>
  >(createTableExportOptions())
  const wasOpenRef = useRef(false)

  // 仅在“打开”这一刻重置步骤与选择；字段后续分批到达时不能重置用户已做的选择
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setStep(0)
      setSelectedNames(initialObjectNames(objects, initialSelection))
      // 只初始化已带字段的对象，空字段等后台补齐后再默认全选
      setColumnsByObject(Object.fromEntries(
        objects
          .filter(object => object.columns.length > 0)
          .map(object => [object.name, object.columns]),
      ))
      setOptions(createTableExportOptions())
    }
    wasOpenRef.current = open
  }, [initialSelection, objects, open])

  // 后台分批加载的字段到达后增量合并；已存在（含用户手动清空成 []）不覆盖
  useEffect(() => {
    if (!open) return
    setColumnsByObject(previous => {
      let changed = false
      const next = { ...previous }
      for (const object of objects) {
        if (object.columns.length > 0 && next[object.name] === undefined) {
          next[object.name] = object.columns
          changed = true
        }
      }
      return changed ? next : previous
    })
  }, [objects, open])

  const selectedObjects = useMemo(
    () => objects
      .filter(object => selectedNames.includes(object.name))
      .map(object => ({
        name: object.name,
        objectType: object.objectType,
        columns: columnsByObject[object.name] || [],
      })),
    [columnsByObject, objects, selectedNames],
  )

  const continueFromContent = () => {
    if (selectedObjects.length === 0) {
      message.warning('请至少选择一个导出对象')
      return
    }
    const emptyObject = selectedObjects.find(item => item.columns.length === 0)
    if (emptyObject) {
      // 字段是异步分批加载的，加载期间不要让用户误以为没有字段
      if (fieldsLoading) {
        message.info('字段仍在加载，请稍候再试')
      } else {
        message.warning(`请为对象“${emptyObject.name}”选择至少一个字段`)
      }
      return
    }
    setStep(1)
  }

  const submit = async () => {
    await onExport({ objects: selectedObjects, options })
  }

  const footer = step === 0
    ? [
      <Button key="cancel" onClick={onCancel}>取消</Button>,
      <Button key="next" type="primary" onClick={continueFromContent}>
        下一步
      </Button>,
    ]
    : step === 1
      ? [
        <Button key="back" onClick={() => setStep(0)}>上一步</Button>,
        <Button key="next" type="primary" onClick={() => setStep(2)}>
          下一步
        </Button>,
      ]
      : [
        <Button key="back" disabled={exporting} onClick={() => setStep(1)}>
          上一步
        </Button>,
        <Button
          key="export"
          type="primary"
          loading={exporting}
          onClick={() => void submit()}
        >
          导出
        </Button>,
      ]

  const objectLabel = objects[0]?.objectType === 'view' ? '视图' : '表'

  return (
    <Modal
      open={open}
      width={980}
      title={`导出向导：${objectLabel}`}
      footer={footer}
      onCancel={onCancel}
      maskClosable={false}
      keyboard={!exporting}
      destroyOnHidden
      className="table-export-modal"
    >
      <Steps
        size="small"
        current={step}
        items={[
          { title: '对象与字段' },
          { title: '文件格式' },
          { title: '确认导出' },
        ]}
      />

      {step === 0 && (
        <TableExportContentStep
          objects={objects}
          selectedNames={selectedNames}
          columnsByObject={columnsByObject}
          fieldsLoading={fieldsLoading}
          onSelectedNamesChange={setSelectedNames}
          onColumnsChange={(name, columns) => setColumnsByObject(
            previous => ({ ...previous, [name]: columns }),
          )}
        />
      )}
      {step === 1 && (
        <TableExportFormatStep value={options} onChange={setOptions} />
      )}
      {step === 2 && (
        <TableExportReviewStep
          databaseType={databaseType}
          objects={selectedObjects}
          options={options}
        />
      )}
    </Modal>
  )
}
