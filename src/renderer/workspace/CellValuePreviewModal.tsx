import React from 'react'
import { Modal } from 'antd'

interface CellValuePreviewModalProps {
  column: string | null
  text: string
  onClose: () => void
}

/**
 * 只读模式下双击单元格弹出的完整内容查看器。
 * 表格行高固定 23px 无法换行，长文本只能在这里完整查看。
 */
export default function CellValuePreviewModal({
  column,
  text,
  onClose,
}: CellValuePreviewModalProps) {
  return (
    <Modal
      open={column !== null}
      title={column ? `查看内容 · ${column}` : '查看内容'}
      footer={null}
      width={760}
      onCancel={onClose}
      destroyOnClose
    >
      <pre className="cell-value-preview">{text}</pre>
    </Modal>
  )
}
