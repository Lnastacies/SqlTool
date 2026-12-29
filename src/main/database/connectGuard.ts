/**
 * 建连超时兜底。
 *
 * 驱动自身的 connectTimeout 只在「服务端返回第一个数据包之前」有效：
 * mysql2 收到任意一个字节后就会清掉计时器（node_modules/mysql2/lib/base/connection.js），
 * 因此当服务端只回了半个握手包或网络设备吞掉后续报文时，建连会永久挂起，
 * 表现为界面一直停在「连接中」且没有任何报错。
 * 这里在主进程再加一层硬超时，保证 IPC 调用一定会在有限时间内返回结果。
 */

/** 建连超时错误：与驱动自身报错区分开，便于上层给出针对性提示 */
export class ConnectTimeoutError extends Error {
  readonly timeoutMs: number

  constructor(timeoutMs: number) {
    super(`连接超时：${Math.round(timeoutMs / 1000)} 秒内未完成握手`)
    this.name = 'ConnectTimeoutError'
    this.timeoutMs = timeoutMs
  }
}

/**
 * 计算建连硬超时：在用户配置的超时之上留 5 秒容错，
 * 正常失败仍由驱动先返回明确原因，这里只兜底驱动挂起的情况。
 */
export function resolveConnectTimeoutMs(timeoutSeconds?: number): number {
  return Math.max(1, timeoutSeconds || 30) * 1000 + 5000
}

/**
 * 给建连 / 测试连接加硬超时。
 * @param task 驱动侧的建连 Promise
 * @param timeoutMs 硬超时时间
 * @param onLateResult 超时之后才成功的结果回调，用于释放迟到的连接，避免连接泄漏
 */
export async function withConnectTimeout<T>(
  task: Promise<T>,
  timeoutMs: number,
  onLateResult?: (value: T) => void,
): Promise<T> {
  let timedOut = false
  // 只有超时已经发生后才需要回收迟到的结果；正常建连成功不能触发释放
  if (onLateResult) {
    task.then(value => {
      if (timedOut) onLateResult(value)
    }).catch(() => undefined)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      reject(new ConnectTimeoutError(timeoutMs))
    }, timeoutMs)
  })
  try {
    return await Promise.race([task, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** 语句级超时错误：驱动只有连接级超时，单条 SQL 挂起时不会自行结束 */
export class QueryTimeoutError extends Error {
  readonly timeoutMs: number

  constructor(timeoutMs: number) {
    super(`SQL 执行超时：${Math.round(timeoutMs / 1000)} 秒内无响应`)
    this.name = 'QueryTimeoutError'
    this.timeoutMs = timeoutMs
  }
}

/**
 * 给单条 SQL 加执行超时。
 * 语句一旦挂起，该连接的命令队列会被永久堵死，后续操作全部排在它后面，
 * 因此调用方拿到 QueryTimeoutError 后需要释放该连接再重试。
 */
export async function withQueryTimeout<T>(
  task: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new QueryTimeoutError(timeoutMs)), timeoutMs)
  })
  try {
    return await Promise.race([task, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** 取 SQL 首个关键字作为语句类型，仅用于超时日志定位 */
export function describeSqlType(sql: string): string {
  const match = /^\s*([A-Za-z]+)/.exec(sql)
  return match ? match[1].toUpperCase() : 'UNKNOWN'
}

/** 常见网络/权限错误的中文排查提示，避免界面只弹驱动原文 */
const FAILURE_HINTS: Array<{
  match: (error: any) => boolean
  build: (detail: string, target: { host: string; port: number; username: string }) => string
}> = [
  {
    // MySQL/MariaDB 1130：账号没有从当前来源主机连接的授权
    match: error => error?.errno === 1130 || /is not allowed to connect/i.test(String(error?.message || '')),
    build: (detail, target) => `账号 ${target.username} 没有从当前主机远程连接 ${target.host}:${target.port} 的权限，`
      + `请在服务端授权后重试（原始信息：${detail}）`,
  },
  {
    // MySQL/MariaDB 1045：口令错误，或该账号缺少当前来源主机的授权
    match: error => error?.errno === 1045 || /access denied for user/i.test(String(error?.message || '')),
    build: (detail, target) => `账号 ${target.username} 登录 ${target.host}:${target.port} 被拒绝：`
      + `请确认密码正确，且该账号已授权从当前主机连接（原始信息：${detail}）`,
  },
  {
    match: error => error?.code === 'ECONNREFUSED' || /ECONNREFUSED/i.test(String(error?.message || '')),
    build: (detail, target) => `无法连接 ${target.host}:${target.port}：目标端口未监听或数据库服务未启动（原始信息：${detail}）`,
  },
  {
    match: error => error?.code === 'ENOTFOUND' || error?.code === 'EAI_AGAIN'
      || /ENOTFOUND|EAI_AGAIN/i.test(String(error?.message || '')),
    build: (detail, target) => `无法解析主机 ${target.host}：请检查主机地址与 DNS 配置（原始信息：${detail}）`,
  },
  {
    match: error => /ETIMEDOUT/i.test(String(error?.message || '')),
    build: (detail, target) => `连接 ${target.host}:${target.port} 超时：请检查网络与防火墙（原始信息：${detail}）`,
  },
]

/** 取错误的可读信息：同时兼容 Error 实例与 { code, errno, message } 形态的驱动错误 */
function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  const message = (error as { message?: unknown } | null)?.message
  if (typeof message === 'string') return message
  return error == null ? '' : String(error)
}

/** 统一生成可落地的连接失败提示，超时与常见权限/网络错误补充可排查方向 */
export function describeConnectFailure(
  error: unknown,
  target: { host: string; port: number; username: string },
): string {
  if (error instanceof ConnectTimeoutError) {
    const seconds = Math.round(error.timeoutMs / 1000)
    return `连接超时：${target.host}:${target.port} 在 ${seconds} 秒内没有响应，`
      + `请检查网络是否可达、防火墙是否放行，以及账号 ${target.username} 是否具备远程连接权限`
  }
  const message = errorMessage(error).trim()
  if (!message) return '连接失败'
  const hint = FAILURE_HINTS.find(item => item.match(error))
  return hint ? hint.build(message, target) : message
}
