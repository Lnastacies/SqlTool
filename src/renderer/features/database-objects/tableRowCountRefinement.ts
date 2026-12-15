/**
 * 表清单“记录行数”精确化。
 *
 * 背景：表清单首屏行数取自 information_schema.TABLES.TABLE_ROWS 等
 * 采样估算值，空表/小表上常出现“实际 1 行、显示 0 行”的固定偏差。
 * 这里在表清单渲染完成后，分批调用后台执行真实 COUNT(*) 并回填，
 * 首屏速度不受影响，界面最终显示精确行数。
 *
 * 约束：
 *  - 只统计还没精确过的表（rowCountExact=false），避免重复全表扫描；
 *  - 请求过期（切库/刷新）时立即停止，不再回填；
 *  - 全过程写本地日志，便于跟踪每批统计耗时与差异条数。
 */
import type { TableSummary } from '../../types'

const LOG_TAG = 'TableRowCount'
/** 单批表数量：过大导致单次 IPC 变长，过小则往返次数过多 */
const CHUNK_SIZE = 50

export interface TableRowCountRefinementOptions {
  connId: string
  database: string
  /** 当前表清单（含缓存回填的精确值） */
  summaries: TableSummary[]
  /** 返回 true 表示请求已过期，应立即停止 */
  isStale: () => boolean
  /** 回填新的表清单（内部已生成新数组，无变化时不会调用） */
  onPatch: (next: TableSummary[]) => void
}

/**
 * 把精确行数合并进表清单。
 * 无任何变化时返回原数组引用，避免触发多余渲染。
 */
export function applyTableRowCounts(
  summaries: TableSummary[],
  counts: Record<string, number>,
): TableSummary[] {
  let changed = false
  const next = summaries.map(item => {
    const exact = counts[item.name]
    if (exact === undefined) return item
    if (item.rowCount === exact && item.rowCountExact) return item
    changed = true
    return { ...item, rowCount: exact, rowCountExact: true }
  })
  return changed ? next : summaries
}

/**
 * 后台刷新表清单时，沿用缓存中已精确统计的行数。
 *
 * 否则“缓存秒开 → 后台刷新”会把界面上的精确行数回退成估算值，
 * 用户会看到行数先正确、随后又变错。
 */
export function inheritExactRowCounts(
  fresh: TableSummary[],
  previous?: TableSummary[],
): TableSummary[] {
  if (!previous || previous.length === 0) return fresh
  const exactRows = new Map<string, number>()
  for (const item of previous) {
    if (item.rowCountExact && typeof item.rowCount === 'number') {
      exactRows.set(item.name, item.rowCount)
    }
  }
  if (exactRows.size === 0) return fresh
  return fresh.map(item => {
    const exact = exactRows.get(item.name)
    if (exact === undefined || item.rowCount === exact) return item
    return { ...item, rowCount: exact, rowCountExact: true }
  })
}

/** 分批统计并回填；返回时表示全部批次处理完毕或已中止 */
export async function startTableRowCountRefinement(
  options: TableRowCountRefinementOptions,
): Promise<void> {
  const { connId, database, isStale, onPatch } = options
  const pendingNames = options.summaries
    .filter(item => !item.rowCountExact)
    .map(item => item.name)
  if (pendingNames.length === 0) {
    void window.logger.write(
      'info',
      LOG_TAG,
      `表行数已全部精确，跳过统计: 连接=${connId}, 数据库=${database}, 表数=${options.summaries.length}`,
    )
    return
  }

  const startedAt = Date.now()
  let current = options.summaries
  let counted = 0
  let failed = 0
  let corrected = 0
  for (let index = 0; index < pendingNames.length; index += CHUNK_SIZE) {
    if (isStale()) {
      void window.logger.write(
        'info',
        LOG_TAG,
        `表行数精确化中止(请求已过期): 连接=${connId}, 数据库=${database}, 已统计=${counted}/${pendingNames.length}`,
      )
      return
    }
    const chunk = pendingNames.slice(index, index + CHUNK_SIZE)
    const response = await window.database.countTableRowsBatch(
      connId,
      database,
      chunk,
    )
    if (!response?.success || !response.data) {
      failed += chunk.length
      void window.logger.write(
        'warn',
        LOG_TAG,
        `表行数精确化批次失败: 连接=${connId}, 数据库=${database}, 批次=${Math.floor(index / CHUNK_SIZE) + 1}, 表数=${chunk.length}, 原因=${response?.error?.message || '未知错误'}`,
      )
      continue
    }
    if (isStale()) return
    const counts = response.data
    const successCount = Object.keys(counts).length
    const next = applyTableRowCounts(current, counts)
    if (next !== current) {
      // 统计差异条数，便于确认估算值与真实值的偏差规模
      const changedRows = next.reduce(
        (sum, item, position) => (
          item === current[position] ? sum : sum + 1
        ),
        0,
      )
      corrected += changedRows
      current = next
      onPatch(next)
    }
    counted += successCount
    failed += chunk.length - successCount
    void window.logger.write(
      'info',
      LOG_TAG,
      `表行数精确化进度: 连接=${connId}, 数据库=${database}, 已统计=${Math.min(index + CHUNK_SIZE, pendingNames.length)}/${pendingNames.length}, 本批成功=${successCount}, 累计修正=${corrected}, 耗时=${Date.now() - startedAt}ms`,
    )
  }
  void window.logger.write(
    'info',
    LOG_TAG,
    `表行数精确化完成: 连接=${connId}, 数据库=${database}, 待统计=${pendingNames.length}, 成功=${counted}, 失败=${failed}, 修正=${corrected}, 总耗时=${Date.now() - startedAt}ms`,
  )
}
