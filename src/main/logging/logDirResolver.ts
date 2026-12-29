import * as fs from 'fs'
import * as path from 'path'

const { app } = require('electron')

/** 日志目录解析结果 */
export interface LogDirResolution {
  /** 最终使用的日志目录 */
  logDir: string
  /** 降级发生时的原始目录 */
  degradedFrom?: string
  /** 降级原因（创建失败 / 无写权限等） */
  degradedReason?: string
}

/**
 * 探测目录是否可用于写日志：目录不存在则递归创建，随后写入探针文件验证真实写权限。
 * 返回 null 表示可用，否则返回失败原因。
 * 采用真实写探针而非 access 判断，避免 Windows ACL 场景下误判为可写。
 */
export function tryPrepareLogDir(dir: string): string | null {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }
    const probe = path.join(dir, `.write-probe-${process.pid}`)
    fs.writeFileSync(probe, '')
    fs.unlinkSync(probe)
    return null
  } catch (err) {
    return (err as Error).message
  }
}

/** 取到可用的 Electron app 实例；纯 Node 环境下 require('electron') 返回路径字符串，视为不可用 */
function electronApp(): any {
  return app && typeof (app as { getPath?: unknown }).getPath === 'function' ? app : null
}

/**
 * 应用日志目录：统一放在应用目录下的 logs。
 * 打包版取 exe 所在安装目录；开发运行取项目根目录（即开发环境的应用目录）。
 * 无法定位应用目录时返回 null。
 */
function resolveAppLogDir(): string | null {
  try {
    const electron = electronApp()
    if (!electron) return null
    const base = electron.isPackaged
      ? path.dirname(electron.getPath('exe'))
      : electron.getAppPath()
    return path.join(base, 'logs')
  } catch {
    return null
  }
}

/** 降级目录：userData/logs（纯 Node 环境下返回 null） */
export function resolveFallbackLogDir(): string | null {
  try {
    const electron = electronApp()
    if (!electron) return null
    return path.join(electron.getPath('userData'), 'logs')
  } catch {
    return null
  }
}

/**
 * 解析日志目录：
 * 1. 首选应用目录下的 logs（安装目录 / 项目根目录）；
 * 2. 不可写时降级到 userData/logs，并回传降级原因，由 Logger 在日志中显式记录；
 * 3. 纯 Node 测试脚本回退到项目 logs 目录。
 */
export function resolveLogDir(): LogDirResolution {
  const primary = resolveAppLogDir()
  if (primary) {
    const primaryError = tryPrepareLogDir(primary)
    if (!primaryError) return { logDir: primary }

    const fallback = resolveFallbackLogDir()
    if (fallback && !tryPrepareLogDir(fallback)) {
      return { logDir: fallback, degradedFrom: primary, degradedReason: primaryError }
    }
    // 首选与降级目录都不可写：仍返回首选目录，写入失败由 Logger 降级为控制台输出
    return {
      logDir: primary,
      degradedFrom: primary,
      degradedReason: `${primaryError}；降级目录 ${fallback ?? '不可用'} 同样不可写`,
    }
  }
  // 纯 Node 脚本（无 Electron app）回退项目根目录 logs：
  // 编译后本文件位于 dist/main/logging，向上三级即项目根
  return { logDir: path.join(__dirname, '../../../logs') }
}
