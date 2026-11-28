import {
  type RefObject,
  useLayoutEffect,
  useState,
} from 'react'
import { writeLayoutOverflowLog } from '../layoutDiagnostics'

const MIN_BODY_HEIGHT = 96
const INITIAL_BODY_HEIGHT = 240

export function useDataGridBodyHeight(
  containerRef: RefObject<HTMLDivElement>,
  measurementKey: string,
  diagnosticKey: string,
): number {
  const [bodyHeight, setBodyHeight] = useState(INITIAL_BODY_HEIGHT)

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return undefined

    // 只读取高度（一次强制回流），不做多余的尺寸诊断读取
    const readHeight = () => {
      const header = container.querySelector<HTMLElement>('.ant-table-header')
      const nextHeight = Math.max(
        MIN_BODY_HEIGHT,
        Math.floor(
          container.clientHeight
          - (header?.getBoundingClientRect().height || 0)
          - 2,
        ),
      )
      setBodyHeight(current => current === nextHeight ? current : nextHeight)
    }

    let frame = 0
    let diagnoseTimer: number | undefined
    // 宽表挂载时 ResizeObserver 会连续回调，用 rAF 合并，避免每帧重复强制回流
    const schedule = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        readHeight()
        // 布局稳定后再写一次诊断日志：scrollWidth/scrollHeight 会强制回流，
        // 必须避开渲染高峰，否则宽表场景会成倍放大耗时
        window.clearTimeout(diagnoseTimer)
        diagnoseTimer = window.setTimeout(() => {
          writeLayoutOverflowLog(
            'DataWorkspaceLayout',
            `data-grid:${diagnosticKey}`,
            container,
          )
        }, 320)
      })
    }

    schedule()
    const observer = new ResizeObserver(schedule)
    observer.observe(container)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      window.clearTimeout(diagnoseTimer)
      observer.disconnect()
    }
  }, [containerRef, diagnosticKey, measurementKey])

  return bodyHeight
}
