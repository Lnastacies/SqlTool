import { logger } from '../logger'

/**
 * 连接保活巡检目标。
 * 每个目标对应一条真实底层连接（基础连接或查询会话专用连接），
 * 由目标自身提供探活动作与失效后的清理动作。
 */
export interface ConnectionHealthTarget {
  /** 唯一标识，用于保存上一次探活状态 */
  key: string
  /** 日志标识，例如“连接=xxx, 名称=yyy, 类型=MySQL” */
  label: string
  /** 建连时间戳，用于日志中计算连接已存活时长 */
  startedAt: number
  /** 执行一次轻量探活；返回 false 表示当前忙碌，本次跳过 */
  ping: () => Promise<boolean>
  /** 探活明确失败后的清理动作（剔除基础连接或关闭查询会话） */
  handleFailure: (error: unknown) => Promise<void>
}

export interface ConnectionHealthMonitorOptions {
  /** 获取当前需要巡检的目标；每次巡检都会重新获取 */
  listTargets: () => ConnectionHealthTarget[]
  /** 巡检间隔，默认 60 秒，用于在服务端空闲回收前持续保活 */
  intervalMs?: number
  /** 单次探活超时，默认 15 秒；超时视为可能正在执行长任务，不判定失效 */
  pingTimeoutMs?: number
}

interface TargetHealthState {
  lastSuccessAt: number
  inFlight: boolean
}

/** 将毫秒时长格式化为便于日志阅读的文本 */
function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  return `${Math.floor(seconds / 60)}min${seconds % 60}s`
}

/**
 * 连接保活巡检器。
 * 设计要点：
 * 1. 定时发送轻量探活，重置服务端会话空闲计时，避免被 wait_timeout / 中间网络空闲回收；
 * 2. 探活失败立即通过 handleFailure 剔除失效连接，避免用户下次操作时才卡住；
 * 3. 探活超时不判定失效，防止正在执行备份/导入等长任务时误杀连接。
 */
export class ConnectionHealthMonitor {
  private readonly intervalMs: number
  private readonly pingTimeoutMs: number
  private readonly listTargets: () => ConnectionHealthTarget[]
  private readonly states = new Map<string, TargetHealthState>()
  private timer?: ReturnType<typeof setInterval>
  private checking = false

  constructor(options: ConnectionHealthMonitorOptions) {
    this.listTargets = options.listTargets
    this.intervalMs = options.intervalMs ?? 60_000
    this.pingTimeoutMs = options.pingTimeoutMs ?? 15_000
  }

  start(): void {
    if (this.timer) return
    logger.info(
      'ConnectionHealth',
      `启动连接保活: 间隔=${this.intervalMs}ms, 单次探活超时=${this.pingTimeoutMs}ms`,
    )
    this.timer = setInterval(() => {
      void this.checkNow('定时保活')
    }, this.intervalMs)
    // 巡检定时器不应阻止应用退出
    this.timer.unref?.()
  }

  stop(): void {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = undefined
    this.states.clear()
    logger.info('ConnectionHealth', '连接保活已停止')
  }

  /**
   * 立即执行一次巡检。
   * 用于系统休眠恢复、窗口重新激活等场景，避免状态滞后到下一个定时间隔。
   */
  async checkNow(trigger: string): Promise<void> {
    if (this.checking) {
      logger.debug('ConnectionHealth', `上一次保活尚未结束，跳过本次巡检: 触发=${trigger}`)
      return
    }
    this.checking = true
    try {
      const targets = this.listTargets()
      this.pruneStates(targets)
      if (targets.length === 0) return
      logger.debug(
        'ConnectionHealth',
        `开始连接保活巡检: 触发=${trigger}, 目标数=${targets.length}`,
      )
      await Promise.all(targets.map(target => this.checkTarget(target, trigger)))
    } finally {
      this.checking = false
    }
  }

  /** 清理已经断开目标的探活状态，避免 Map 持续增长 */
  private pruneStates(targets: ConnectionHealthTarget[]): void {
    const aliveKeys = new Set(targets.map(target => target.key))
    for (const key of this.states.keys()) {
      if (!aliveKeys.has(key)) this.states.delete(key)
    }
  }

  private async checkTarget(
    target: ConnectionHealthTarget,
    trigger: string,
  ): Promise<void> {
    const now = Date.now()
    let state = this.states.get(target.key)
    if (!state) {
      state = { lastSuccessAt: now, inFlight: false }
      this.states.set(target.key, state)
    }
    if (state.inFlight) {
      logger.debug(
        'ConnectionHealth',
        `上一次探活尚未返回，跳过该目标: ${target.label}`,
      )
      return
    }

    state.inFlight = true
    try {
      const result = await this.pingWithTimeout(target.ping())
      if (result === 'timeout') {
        // 长任务会把探活请求排在后面，超时不能证明连接已失效
        logger.warn(
          'ConnectionHealth',
          `保活探活超时，可能正在执行长任务，本次不判定失效: ${target.label}, 触发=${trigger}`,
        )
        return
      }
      if (!result) {
        logger.debug(
          'ConnectionHealth',
          `当前连接正忙，跳过本次探活: ${target.label}`,
        )
        return
      }
      state.lastSuccessAt = Date.now()
      logger.debug(
        'ConnectionHealth',
        `保活探活成功: ${target.label}, 建连时长=${formatDuration(state.lastSuccessAt - target.startedAt)}`,
      )
    } catch (error) {
      const failedAt = Date.now()
      const message = error instanceof Error ? error.message : String(error)
      logger.warn(
        'ConnectionHealth',
        `保活探活失败，判定连接已失效: ${target.label}, 距上次成功探活=${formatDuration(failedAt - state.lastSuccessAt)}, 建连时长=${formatDuration(failedAt - target.startedAt)}, 触发=${trigger}, 错误=${message}`,
      )
      // 先移除状态，确保后续巡检不会复用这条已失效的目标
      this.states.delete(target.key)
      try {
        await target.handleFailure(error)
      } catch (cleanupError) {
        logger.warn(
          'ConnectionHealth',
          `清理失效连接时出现异常(已忽略): ${target.label}, 原因=${(cleanupError as Error)?.message || String(cleanupError)}`,
        )
      }
      return
    } finally {
      const current = this.states.get(target.key)
      if (current === state) state.inFlight = false
    }
  }

  private async pingWithTimeout(
    ping: Promise<boolean>,
  ): Promise<boolean | 'timeout'> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const timeout = new Promise<'timeout'>(resolve => {
        timer = setTimeout(() => resolve('timeout'), this.pingTimeoutMs)
      })
      return await Promise.race([ping, timeout])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
}
