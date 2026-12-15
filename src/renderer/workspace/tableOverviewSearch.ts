import type { TableSummary } from '../types'

/** 搜索索引：小写表名与原始行按同一顺序对齐，避免每次输入都重复做大小写转换 */
export interface TableSearchIndex {
  rows: TableSummary[]
  loweredNames: string[]
}

export function buildTableSearchIndex(rows: TableSummary[]): TableSearchIndex {
  const loweredNames = new Array<string>(rows.length)
  for (let index = 0; index < rows.length; index += 1) {
    loweredNames[index] = rows[index].name.toLocaleLowerCase()
  }
  return { rows, loweredNames }
}

/**
 * 在索引上做子串匹配。
 * 入参 keyword 必须是已 trim 且已小写化的关键字，调用方负责归一化，
 * 这样批量匹配时不需要每行重复归一化。
 */
function matchLoweredKeyword(
  index: TableSearchIndex,
  keyword: string,
): TableSummary[] {
  const matched: TableSummary[] = []
  for (let row = 0; row < index.loweredNames.length; row += 1) {
    if (index.loweredNames[row].includes(keyword)) {
      matched.push(index.rows[row])
    }
  }
  return matched
}

/** 关键字结果缓存容量：足够覆盖用户连续退格/重输的常见路径 */
const DEFAULT_CACHE_CAPACITY = 24

/**
 * 基于索引生成带结果缓存的过滤器。
 * 匹配语义与改造前完全一致：关键字 trim + toLocaleLowerCase 后做子串匹配，
 * 命中行保持原有顺序；空关键字直接返回原始行数组。
 */
export function createTableSearchFilter(
  index: TableSearchIndex,
  capacity = DEFAULT_CACHE_CAPACITY,
): (rawKeyword: string) => TableSummary[] {
  const cache = new Map<string, TableSummary[]>()

  return (rawKeyword: string) => {
    const keyword = rawKeyword.trim().toLocaleLowerCase()
    if (!keyword) return index.rows

    const cached = cache.get(keyword)
    if (cached) return cached

    const matched = matchLoweredKeyword(index, keyword)
    // Map 按插入顺序淘汰最早的条目，避免长会话下缓存无限增长
    if (cache.size >= capacity) {
      const oldestKey = cache.keys().next().value
      if (oldestKey !== undefined) cache.delete(oldestKey)
    }
    cache.set(keyword, matched)
    return matched
  }
}
