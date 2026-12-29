import * as fs from 'fs'
import * as path from 'path'
import { resolveFallbackLogDir, resolveLogDir, tryPrepareLogDir } from './logging/logDirResolver'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface LogConfig {
  logLevel: LogLevel
  maxFileSize: number
  maxFiles: number
  logDir: string
}

export interface LogEntry {
  timestamp: string
  level: LogLevel
  module: string
  message: string
  error?: Error
}

/**
 * 获取默认日志目录。
 * 统一放在应用目录下的 logs：打包版为 exe 所在安装目录，开发运行为项目根目录；
 * 目录不可写时降级到 userData/logs，降级原因由 Logger 写入日志首条记录。
 */
export class Logger {
  private config: LogConfig
  private currentFile = ''
  private currentSize: number = 0
  private logDirReady = false
  /** 目录尚未解析（默认目录依赖 Electron app，延迟到首次写入时解析） */
  private pendingLogDir = false
  /** 降级提示：在首次写日志时作为首条记录落盘，避免降级过程不可见 */
  private degradedNotice = ''

  constructor(config?: Partial<LogConfig>) {
    this.pendingLogDir = !config?.logDir
    this.config = {
      logLevel: config?.logLevel || 'info',
      maxFileSize: config?.maxFileSize || 10 * 1024 * 1024,
      maxFiles: config?.maxFiles || 10,
      logDir: config?.logDir || ''
    }
    if (!this.pendingLogDir) {
      this.resetCurrentFile()
    }
  }

  private resetCurrentFile(): void {
    this.currentFile = this.getLogFileName()
    this.currentSize = this.getCurrentFileSize()
  }

  private ensureLogDir(): void {
    if (this.logDirReady) return

    if (this.pendingLogDir) {
      const resolution = resolveLogDir()
      this.pendingLogDir = false
      this.config.logDir = resolution.logDir
      if (resolution.degradedReason && resolution.degradedFrom) {
        this.degradedNotice = `日志目录已降级: 原目录=${resolution.degradedFrom}`
          + `, 原因=${resolution.degradedReason}, 当前目录=${resolution.logDir}`
      }
      this.resetCurrentFile()
    }

    const primaryError = tryPrepareLogDir(this.config.logDir)
    if (!primaryError) {
      this.logDirReady = true
      this.writeDegradedNotice()
      return
    }

    // 首选目录（应用目录）不可写：降级到 userData/logs 并保留降级说明
    const fallback = resolveFallbackLogDir()
    if (fallback && !tryPrepareLogDir(fallback)) {
      console.error(`[Logger] 日志目录不可写(${primaryError})，已降级到: ${fallback}`)
      this.degradedNotice = `日志目录已降级: 原目录=${this.config.logDir}`
        + `, 原因=${primaryError}, 当前目录=${fallback}`
      this.config.logDir = fallback
      this.resetCurrentFile()
      this.logDirReady = true
      this.writeDegradedNotice()
      return
    }

    // 目录创建失败时降级为仅控制台输出，避免日志模块导致应用启动崩溃
    console.error(`[Logger] 日志目录不可用，已降级为控制台输出: ${this.config.logDir}`, primaryError)
  }

  /** 降级发生时把原因写成首条日志，便于后续排查“日志为什么不在安装目录” */
  private writeDegradedNotice(): void {
    if (!this.degradedNotice) return
    const notice = this.degradedNotice
    this.degradedNotice = ''
    this.log('warn', 'Logger', notice)
  }

  private getLogFileName(): string {
    const now = new Date()
    const dateStr = now.toISOString().split('T')[0].replace(/-/g, '')
    return path.join(this.config.logDir, `sqltool_${dateStr}.log`)
  }

  private getCurrentFileSize(): number {
    if (fs.existsSync(this.currentFile)) {
      return fs.statSync(this.currentFile).size
    }
    return 0
  }

  private shouldRotate(): boolean {
    return this.currentSize >= this.config.maxFileSize
  }

  private rotate(): void {
    if (!fs.existsSync(this.currentFile)) return

    let index = 1
    let rotatedFile: string
    do {
      rotatedFile = `${this.currentFile}.${index}`
      index++
    } while (fs.existsSync(rotatedFile))

    fs.renameSync(this.currentFile, rotatedFile)
    this.currentSize = 0

    this.cleanupOldLogs()
  }

  private cleanupOldLogs(): void {
    const files = fs.readdirSync(this.config.logDir)
      .filter(f => f.startsWith('sqltool_') && f.endsWith('.log'))
      .sort((a, b) => b.localeCompare(a))

    if (files.length > this.config.maxFiles) {
      const filesToDelete = files.slice(this.config.maxFiles)
      for (const file of filesToDelete) {
        fs.unlinkSync(path.join(this.config.logDir, file))
      }
    }
  }

  private formatTimestamp(): string {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const day = String(now.getDate()).padStart(2, '0')
    const hours = String(now.getHours()).padStart(2, '0')
    const minutes = String(now.getMinutes()).padStart(2, '0')
    const seconds = String(now.getSeconds()).padStart(2, '0')
    const ms = String(now.getMilliseconds()).padStart(3, '0')
    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}.${ms}`
  }

  private formatLog(entry: LogEntry): string {
    const timestamp = this.formatTimestamp()
    const level = `[${entry.level.toUpperCase()}]`
    const module = `[${entry.module}]`
    let message = `${timestamp} ${level} ${module} ${entry.message}`
    
    if (entry.error) {
      message += `\n${entry.error.stack || entry.error.message}`
    }
    
    return message + '\n'
  }

  private shouldLog(level: LogLevel): boolean {
    const levels: LogLevel[] = ['debug', 'info', 'warn', 'error']
    return levels.indexOf(level) >= levels.indexOf(this.config.logLevel)
  }

  debug(module: string, message: string, error?: Error): void {
    if (!this.shouldLog('debug')) return
    this.log('debug', module, message, error)
  }

  info(module: string, message: string, error?: Error): void {
    if (!this.shouldLog('info')) return
    this.log('info', module, message, error)
  }

  warn(module: string, message: string, error?: Error): void {
    if (!this.shouldLog('warn')) return
    this.log('warn', module, message, error)
  }

  error(module: string, message: string, error?: Error): void {
    if (!this.shouldLog('error')) return
    this.log('error', module, message, error)
  }

  private log(level: LogLevel, module: string, message: string, error?: Error): void {
    const entry: LogEntry = { timestamp: this.formatTimestamp(), level, module, message, error }
    const logStr = this.formatLog(entry)

    if (level === 'error') {
      console.error(logStr.trim())
    } else if (level === 'warn') {
      console.warn(logStr.trim())
    } else {
      console.log(logStr.trim())
    }

    // 延迟创建目录：首次写日志时才确保目录存在，避免构造函数阻塞启动流程
    this.ensureLogDir()
    if (!this.logDirReady) return

    try {
      if (this.shouldRotate()) {
        this.rotate()
      }

      fs.appendFileSync(this.currentFile, logStr)
      this.currentSize += Buffer.byteLength(logStr, 'utf-8')
    } catch (err) {
      console.error(`[Logger] 写入日志文件失败: ${(err as Error).message}`)
    }
  }

  getLogFiles(): string[] {
    this.ensureLogDir()
    // 目录可能尚未创建（延迟初始化），读取前判空
    if (!fs.existsSync(this.config.logDir)) return []
    return fs.readdirSync(this.config.logDir)
      .filter(f => f.startsWith('sqltool_') && f.endsWith('.log'))
      .sort((a, b) => b.localeCompare(a))
  }

  getLogContent(fileName: string): string {
    this.ensureLogDir()
    const filePath = path.join(this.config.logDir, fileName)
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf-8')
    }
    return ''
  }

  clearLogs(): void {
    const files = this.getLogFiles()
    for (const file of files) {
      fs.unlinkSync(path.join(this.config.logDir, file))
    }
    this.currentSize = 0
  }
}

export const logger = new Logger()
