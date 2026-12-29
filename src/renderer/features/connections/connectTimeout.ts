/**
 * 渲染层建连超时兜底。
 *
 * 主进程已对建连加硬超时，这里再保一层：一旦 IPC 本身没有响应
 * （主进程阻塞、窗口与主进程通信异常等），对话框和树的 loading
 * 也必须能在有限时间内复位，不能永远停在“连接中”。
 */

/** 渲染层等待上限：比主进程硬超时再宽 20 秒，避免正常超时提示被抢先覆盖 */
export function rendererConnectTimeoutMs(timeoutSeconds?: number): number {
  return Math.max(1, timeoutSeconds || 30) * 1000 + 20_000
}

/** 给 IPC 调用加超时，超时后抛出可展示的中文错误 */
export async function withUiConnectTimeout<T>(
  task: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(
        `连接超时：${Math.round(timeoutMs / 1000)} 秒内未收到连接结果，请检查数据库服务与网络后重试`,
      )),
      timeoutMs,
    )
  })
  try {
    return await Promise.race([task, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}
