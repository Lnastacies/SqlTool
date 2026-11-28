import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'

/** 首帧未测量到容器宽度时的默认视口宽度（像素） */
const DEFAULT_VIEWPORT_WIDTH = 1400

export interface ColumnWindowRange {
  /** 可视窗口起始列索引（含） */
  start: number
  /** 可视窗口结束列索引（含） */
  end: number
  /** 左侧占位列宽度（放置被裁掉的列） */
  leftWidth: number
  /** 右侧占位列宽度 */
  rightWidth: number
}

/**
 * 宽表横向窗口计算。
 * antd Table 的 virtual 只虚拟化行，列仍会全量渲染（200 列 × 30 行约 6000 个单元格），
 * 这里根据横向偏移只保留可视区附近的列，其余列用左右占位列撑住总宽度。
 *
 * @param containerRef 表格外壳容器
 * @param columnWidths 每个数据列的宽度（不含选择列）
 * @param leadingWidth 选择列等前置固定列宽度
 * @param enabled 仅宽表启用，普通表保持原样
 * @param overscan 可视区左右额外保留的像素，减少快速滚动时的空白
 */
export function useVirtualColumnWindow(
  containerRef: RefObject<HTMLElement>,
  columnWidths: number[],
  leadingWidth: number,
  enabled: boolean,
  overscan = 400,
): ColumnWindowRange | null {
  const [scrollLeft, setScrollLeft] = useState(0)
  const [viewportWidth, setViewportWidth] = useState(0)
  const frameRef = useRef(0)

  useEffect(() => {
    if (!enabled) return undefined
    const container = containerRef.current
    if (!container) return undefined

    const read = () => {
      // rc-table 虚拟表把横向偏移记录在表头 scrollLeft 上，行内容通过 transform 跟随
      const header = container.querySelector<HTMLElement>('.ant-table-header')
      const nextLeft = Math.max(0, header?.scrollLeft || 0)
      const nextWidth = container.clientWidth || 0
      setScrollLeft(prev => (Math.abs(prev - nextLeft) < 1 ? prev : nextLeft))
      setViewportWidth(prev => (prev === nextWidth ? prev : nextWidth))
    }
    // 滚动时按帧合并，避免每个 wheel 事件都重算窗口
    const schedule = () => {
      if (frameRef.current) return
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = 0
        read()
      })
    }

    read()
    // 表头的 scrollLeft 由 rc-table 程序化设置，用捕获阶段监听；
    // 同时监听滚轮，兼容虚拟表通过 wheel 直接驱动横向偏移的情况。
    container.addEventListener('scroll', schedule, true)
    container.addEventListener('wheel', schedule, { passive: true })
    const observer = new ResizeObserver(schedule)
    observer.observe(container)
    return () => {
      container.removeEventListener('scroll', schedule, true)
      container.removeEventListener('wheel', schedule)
      observer.disconnect()
      if (frameRef.current) window.cancelAnimationFrame(frameRef.current)
    }
  }, [containerRef, enabled])

  const prefixWidths = useMemo(() => {
    const prefix = new Array<number>(columnWidths.length + 1)
    prefix[0] = 0
    for (let index = 0; index < columnWidths.length; index += 1) {
      prefix[index + 1] = prefix[index] + columnWidths[index]
    }
    return prefix
  }, [columnWidths])

  return useMemo(() => {
    if (!enabled || columnWidths.length === 0) return null
    const totalWidth = leadingWidth + prefixWidths[prefixWidths.length - 1]
    // 首帧还没量到真实宽度时用默认视口，保证第一次渲染就是窗口化的，
    // 否则会先全量渲染上百列、测量后再重渲染，首屏白白浪费一次重绘。
    const effectiveViewport = viewportWidth || DEFAULT_VIEWPORT_WIDTH
    // 总宽度没有超出可视区时无需窗口化
    if (totalWidth <= effectiveViewport) return null

    const startX = Math.max(0, scrollLeft - overscan)
    const endX = Math.min(totalWidth, scrollLeft + effectiveViewport + overscan)

    // 找到右边界刚超过 startX 的列
    let start = 0
    for (let index = 0; index < columnWidths.length; index += 1) {
      if (leadingWidth + prefixWidths[index + 1] > startX) {
        start = index
        break
      }
      start = index
    }
    // 找到左边界仍小于 endX 的最后一列
    let end = columnWidths.length - 1
    for (let index = columnWidths.length - 1; index >= 0; index -= 1) {
      if (leadingWidth + prefixWidths[index] < endX) {
        end = index
        break
      }
      end = index
    }
    if (end < start) end = start

    return {
      start,
      end,
      leftWidth: prefixWidths[start],
      rightWidth: prefixWidths[columnWidths.length] - prefixWidths[end + 1],
    }
  }, [enabled, columnWidths.length, prefixWidths, leadingWidth, scrollLeft, viewportWidth, overscan])
}
