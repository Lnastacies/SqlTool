import { type RefObject, useLayoutEffect, useState } from 'react'

/**
 * 观察容器宽度。
 * 普通表需要按容器宽度补一个尾部填充列，使各列声明的宽度严格生效，
 * 避免 antd 在表格宽度不足时把所有列一起拉伸/压缩。
 */
export function useElementWidth(ref: RefObject<HTMLElement>): number {
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return undefined
    const read = () => {
      const next = element.clientWidth || 0
      setWidth(prev => (prev === next ? prev : next))
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])

  return width
}
