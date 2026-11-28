import { useCallback, useEffect, useState } from 'react'

/**
 * 表清单多选状态。
 * - 切换数据库（resetKey 变化）时清空选择；
 * - 表格数据刷新后剔除已不存在的表，避免批量操作命中已删除对象；
 * - 筛选不会自动清理选择，隐藏行保持已选状态（全选仍只作用于当前可见数据）。
 */
export function useTableSelection(resetKey: string) {
  const [selectedNames, setSelectedNames] = useState<string[]>([])

  useEffect(() => {
    setSelectedNames([])
  }, [resetKey])

  const pruneSelection = useCallback((availableNames: string[]) => {
    const available = new Set(availableNames)
    setSelectedNames(previous => {
      const next = previous.filter(name => available.has(name))
      return next.length === previous.length ? previous : next
    })
  }, [])

  const clearSelection = useCallback(() => {
    setSelectedNames([])
  }, [])

  return {
    selectedNames,
    setSelectedNames,
    pruneSelection,
    clearSelection,
  }
}
