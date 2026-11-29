import { useCallback, useEffect, useMemo, useState } from 'react'

/** 列宽下限：保证拖动后表头仍能放下 PK/NN 标识与排序图标 */
export const MIN_COLUMN_WIDTH = 64
/** 列宽上限：避免单列被拖到极宽导致横向滚动条与窗口化计算失真 */
export const MAX_COLUMN_WIDTH = 900

const EMPTY_WIDTHS: Record<string, number> = {}
/** 同一表格文档的列宽缓存：切换网格/记录视图导致组件卸载后仍能恢复 */
const widthCache = new Map<string, Record<string, number>>()
/** 缓存文档数量上限，避免长时间使用后无限增长 */
const MAX_CACHED_DOCUMENTS = 30

interface ColumnWidthState {
  documentId: string
  widths: Record<string, number>
}

/** 把拖拽得到的宽度收敛到允许区间 */
export function clampColumnWidth(width: number): number {
  return Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)))
}

function readCachedWidths(documentId: string): Record<string, number> {
  return widthCache.get(documentId) ?? EMPTY_WIDTHS
}

function writeCachedWidths(
  documentId: string,
  widths: Record<string, number>,
): void {
  // 重新插入以刷新 LRU 顺序
  widthCache.delete(documentId)
  widthCache.set(documentId, widths)
  while (widthCache.size > MAX_CACHED_DOCUMENTS) {
    const oldest = widthCache.keys().next().value
    if (oldest === undefined) break
    widthCache.delete(oldest)
  }
}

/**
 * 列宽覆盖状态。
 * 默认宽度仍由字段类型推导，这里只记录用户拖拽过的列；
 * 返回的 widths 是“默认宽度 + 覆盖值”的最终数组，供列定义与列窗口化共用，
 * 避免两者使用不同宽度导致占位列与滚动条总宽不一致。
 */
export function useResizableColumnWidths(
  documentId: string,
  defaultWidths: number[],
  columns: string[],
) {
  const [state, setState] = useState<ColumnWidthState>(() => ({
    documentId,
    widths: readCachedWidths(documentId),
  }))

  // 文档切换时同步成目标文档的缓存值，避免沿用上一张表的覆盖宽度
  useEffect(() => {
    setState({
      documentId,
      widths: readCachedWidths(documentId),
    })
  }, [documentId])

  const overrides = state.documentId === documentId
    ? state.widths
    : readCachedWidths(documentId)

  const widths = useMemo(
    () => columns.map((column, index) => (
      overrides[column] ?? defaultWidths[index] ?? MIN_COLUMN_WIDTH
    )),
    [columns, defaultWidths, overrides],
  )

  const resizeColumn = useCallback((column: string, width: number) => {
    const nextWidth = clampColumnWidth(width)
    setState(prev => {
      const base = prev.documentId === documentId
        ? prev.widths
        : readCachedWidths(documentId)
      if (base[column] === nextWidth) return prev
      const nextWidths = { ...base, [column]: nextWidth }
      writeCachedWidths(documentId, nextWidths)
      return { documentId, widths: nextWidths }
    })
  }, [documentId])

  const resetColumn = useCallback((column: string) => {
    setState(prev => {
      const base = prev.documentId === documentId
        ? prev.widths
        : readCachedWidths(documentId)
      if (!(column in base)) return prev
      const nextWidths = { ...base }
      delete nextWidths[column]
      writeCachedWidths(documentId, nextWidths)
      return { documentId, widths: nextWidths }
    })
  }, [documentId])

  return { widths, resizeColumn, resetColumn }
}
