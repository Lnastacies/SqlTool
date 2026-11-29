import React, { useRef } from 'react'
import { clampColumnWidth } from './useResizableColumnWidths'

/** 自定义表头单元格额外属性，由列的 onHeaderCell 注入 */
export interface ResizableHeaderExtraProps {
  /** 拖拽过程中回调（已按帧合并） */
  onResize?: (width: number) => void
  /** 拖拽结束时回调，用于只记录一次日志 */
  onResizeEnd?: (width: number) => void
  /** 双击分隔线恢复默认宽度 */
  onResizeReset?: () => void
}

type ResizableHeaderCellProps = React.ThHTMLAttributes<HTMLTableCellElement>
  & ResizableHeaderExtraProps

interface DragState {
  startX: number
  startWidth: number
  pointerId: number
}

/**
 * 可拖拽调整列宽的表头单元格。
 * antd v5 没有内置列宽拖拽，这里通过 components.header.cell 注入一条右侧分隔线，
 * 用 Pointer Events 计算宽度；拖拽期间按帧合并回调，避免每个 move 都触发整表重绘。
 */
export default function ResizableHeaderCell({
  onResize,
  onResizeEnd,
  onResizeReset,
  children,
  className,
  style,
  ...rest
}: ResizableHeaderCellProps) {
  const dragRef = useRef<DragState | null>(null)
  const frameRef = useRef(0)
  const latestWidthRef = useRef(0)

  // 非数据列（选择列、占位列）没有 onResize，保持原生 th 行为
  if (!onResize) {
    return (
      <th {...rest} className={className} style={style}>
        {children}
      </th>
    )
  }

  const endDrag = (event: React.PointerEvent<HTMLSpanElement>) => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    document.body.classList.remove('data-column-resizing')
    if (frameRef.current) {
      window.cancelAnimationFrame(frameRef.current)
      frameRef.current = 0
    }
    try {
      event.currentTarget.releasePointerCapture(drag.pointerId)
    } catch {
      // 指针已释放时忽略，不影响后续交互
    }
    // 取消的最后一帧可能还没提交，释放时补一次，保证最终宽度一定落库
    const finalWidth = latestWidthRef.current || Math.round(drag.startWidth)
    onResize(finalWidth)
    onResizeEnd?.(finalWidth)
  }

  const startDrag = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return
    // 阻止冒泡，避免触发表头排序按钮
    event.preventDefault()
    event.stopPropagation()
    const width = event.currentTarget.parentElement
      ?.getBoundingClientRect().width ?? 0
    latestWidthRef.current = Math.round(width)
    dragRef.current = {
      startX: event.clientX,
      startWidth: width,
      pointerId: event.pointerId,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    document.body.classList.add('data-column-resizing')
  }

  const moveDrag = (event: React.PointerEvent<HTMLSpanElement>) => {
    const drag = dragRef.current
    if (!drag) return
    latestWidthRef.current = clampColumnWidth(
      drag.startWidth + event.clientX - drag.startX,
    )
    // 每帧最多提交一次宽度，200 列宽表拖拽时避免高频整表重渲染
    if (frameRef.current) return
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = 0
      onResize(latestWidthRef.current)
    })
  }

  return (
    <th
      {...rest}
      className={`${className || ''} data-column-resizable-header`.trim()}
      style={style}
    >
      {children}
      <span
        className="data-column-resizer"
        role="separator"
        aria-orientation="vertical"
        title="拖动调整列宽，双击恢复默认"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={event => event.stopPropagation()}
        onDoubleClick={event => {
          event.preventDefault()
          event.stopPropagation()
          onResizeReset?.()
        }}
      />
    </th>
  )
}
