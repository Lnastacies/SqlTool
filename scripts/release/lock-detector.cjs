// 输出目录占用预检模块
// 背景（历史教训）：electron-builder 重建 out/win-unpacked 时需先清空目录，
// 若 app.asar 被外部进程（如 Trae CN IDE 的文件索引、资源管理器预览）锁定，
// 会以 ERR_ELECTRON_BUILDER_CANNOT_EXECUTE 失败且错误信息不直观。
// 本模块在打包前主动预检：尝试清理 win-unpacked，被占用时通过 Restart Manager 定位占用进程并给出明确指引。
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

// 调用 PowerShell 脚本定位锁定指定文件的进程，返回描述行数组
function detectFileLockers(filePath) {
  const scriptPath = path.join(__dirname, 'detect-file-lock.ps1')
  try {
    const stdout = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Path', filePath],
      { encoding: 'utf8' },
    )
    return stdout.split(/\r?\n/).filter(line => line.startsWith('LOCKER') || line.startsWith('ERROR'))
  } catch (error) {
    // 检测脚本本身失败不阻断主流程，仅返回空列表由上层给出通用提示
    console.warn(`[占用检测] Restart Manager 查询失败: ${error.message}`)
    return []
  }
}

// 打包前预检：确保 out/win-unpacked 可被重建
// write=false 时为演练模式：只报告目录存在性，不执行删除
// 返回 { blocked: boolean, message: string }
function ensureUnpackedDirClean(outDir, { write = true } = {}) {
  const unpackedDir = path.join(outDir, 'win-unpacked')
  if (!fs.existsSync(unpackedDir)) {
    return { blocked: false, message: '输出目录不存在旧构建产物，无需清理' }
  }

  if (!write) {
    return { blocked: false, message: `检测到旧构建产物 ${unpackedDir}（演练模式不清理，实际发版时将先删除）` }
  }

  try {
    fs.rmSync(unpackedDir, { recursive: true, force: true })
    return { blocked: false, message: '旧构建产物已清理' }
  } catch (error) {
    // 清理失败 → 定位占用进程，输出可执行的解决指引
    const asarPath = path.join(unpackedDir, 'resources', 'app.asar')
    const lockers = fs.existsSync(asarPath) ? detectFileLockers(asarPath) : []
    const lines = [
      `无法清理 ${unpackedDir}: ${error.message}`,
    ]
    if (lockers.length > 0) {
      lines.push('占用进程检测结果:')
      for (const locker of lockers) {
        lines.push(`  ${locker}`)
      }
    } else {
      lines.push('未能定位具体占用进程（可能为系统级句柄）')
    }
    lines.push('处理建议: 关闭正在运行的 SQLTool / 重启 Trae CN IDE（其文件索引会锁定 app.asar）后重试')
    return { blocked: true, message: lines.join('\n') }
  }
}

module.exports = { ensureUnpackedDirClean, detectFileLockers }
