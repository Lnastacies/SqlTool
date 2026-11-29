import React from 'react'

interface CellValueDisplayProps {
  value: unknown
  useDefault?: boolean
  /** 只读模式双击单元格时触发，用于展开查看完整内容 */
  onDoubleClick?: () => void
}

/** 原生 title 提示的最大长度，超长文本交给双击弹窗查看，避免浏览器渲染超长提示卡顿 */
const MAX_TITLE_LENGTH = 2000

/** 把任意单元格值转成用于展示/悬停/展开的纯文本 */
export function formatCellValueText(
  value: unknown,
  useDefault = false,
): string {
  if (useDefault) return 'DEFAULT'
  if (value === null || value === undefined) return 'NULL'
  if (value instanceof Uint8Array) {
    return `[BINARY ${value.length} bytes]`
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

function resolveCellClass(value: unknown, useDefault: boolean): string {
  if (useDefault) return 'cell-default'
  if (value === null || value === undefined) return 'cell-null'
  if (value instanceof Uint8Array) return 'cell-binary'
  return ''
}

export default function CellValueDisplay({
  value,
  useDefault = false,
  onDoubleClick,
}: CellValueDisplayProps) {
  const text = formatCellValueText(value, useDefault)
  // 截断时靠原生 title 悬停查看；超长内容截短提示，完整内容用双击弹窗查看
  const title = text.length > MAX_TITLE_LENGTH
    ? `${text.slice(0, MAX_TITLE_LENGTH)}…`
    : text
  const className = resolveCellClass(value, useDefault)

  return (
    <span
      className={`cell-value-text${className ? ` ${className}` : ''}`}
      title={text ? title : undefined}
      onDoubleClick={onDoubleClick}
    >
      {text}
    </span>
  )
}
