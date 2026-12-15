#!/usr/bin/env node
// SQLTool 发版脚本（入口编排）
// 完整流程：解析目标版本 → 输出目录占用预检 → 同步版本引用 → 旧版本残留扫描 → 构建打包 → 产物版本闭环校验
//
// 用法：
//   npm run release                # 递增修订号（patch），如 1.1.0 -> 1.1.1
//   npm run release -- --minor     # 递增次版本号，如 1.1.0 -> 1.2.0
//   npm run release -- --major     # 递增主版本号，如 1.1.0 -> 2.0.0
//   npm run release -- 1.2.0       # 直接指定目标版本号
//   npm run release -- --dry-run   # 演练模式：只检查与预演，不写入文件、不打包
const path = require('path')
const fs = require('fs')
const { execSync } = require('child_process')

// 注意：require 无扩展名路径不会自动解析 .cjs 后缀，必须显式写出完整文件名
const { readCurrentVersion, bumpVersion, writePackageVersion } = require('./version-manager.cjs')
const { syncFallbackSites, collectStaleReferences, hasChangelogEntry } = require('./version-scanner.cjs')
const { ensureUnpackedDirClean } = require('./lock-detector.cjs')
const { verifyArtifacts } = require('./artifact-verifier.cjs')

const LOG_PREFIX = '[发版脚本]'

function log(message) {
  console.log(`${LOG_PREFIX} ${message}`)
}

function logWarn(message) {
  console.warn(`${LOG_PREFIX} [警告] ${message}`)
}

function logError(message) {
  console.error(`${LOG_PREFIX} [错误] ${message}`)
}

function logStep(index, title) {
  log(`────── 步骤 ${index}/6：${title} ──────`)
}

// 解析命令行参数，返回 { explicit, bump, dryRun }
function parseArgs(argv) {
  let explicit = null
  let bump = 'patch'
  let dryRun = false
  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true
    } else if (arg === '--major' || arg === '--minor' || arg === '--patch') {
      bump = arg.slice(2)
    } else if (/^\d+\.\d+\.\d+$/.test(arg)) {
      explicit = arg
    } else {
      throw new Error(`无法识别的参数 "${arg}"，支持: --major/--minor/--patch/--dry-run 或 x.y.z 版本号`)
    }
  }
  return { explicit, bump, dryRun }
}

// 读取打包输出目录配置（package.json → build.directories.output，缺省 out）
function resolveOutputDir(projectRoot) {
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8'))
  return path.resolve(projectRoot, pkg.build?.directories?.output || 'out')
}

function main() {
  const projectRoot = path.resolve(__dirname, '..', '..')
  const pkgPath = path.join(projectRoot, 'package.json')
  const { explicit, bump, dryRun } = parseArgs(process.argv.slice(2))

  // ── 步骤 1：解析目标版本号 ──
  logStep(1, '解析目标版本号')
  const currentVersion = readCurrentVersion(pkgPath)
  const targetVersion = explicit || bumpVersion(currentVersion, bump)
  log(`当前版本: ${currentVersion}`)
  log(`目标版本: ${targetVersion}（${explicit ? '显式指定' : `${bump} 递增`}）`)
  if (dryRun) {
    log('演练模式（--dry-run）：仅检查与预演，不写入文件、不执行打包')
  }

  // ── 步骤 2：输出目录占用预检 ──
  logStep(2, '输出目录占用预检')
  const outDir = resolveOutputDir(projectRoot)
  const precheck = ensureUnpackedDirClean(outDir, { write: !dryRun })
  if (precheck.blocked) {
    logError(precheck.message)
    process.exit(1)
  }
  log(precheck.message)

  // ── 步骤 3：同步版本号引用（package.json + 界面兜底显示）──
  logStep(3, '同步版本号引用')
  if (!dryRun) {
    writePackageVersion(pkgPath, targetVersion)
    log(`package.json version: ${currentVersion} -> ${targetVersion}`)
  }
  const syncResults = syncFallbackSites(projectRoot, targetVersion, { write: !dryRun })
  for (const result of syncResults) {
    const status = result.ok ? 'OK' : '失败'
    log(`[${status}] ${result.name} (${result.file}): ${result.detail}`)
    if (!result.ok) {
      logError('兜底版本引用点同步失败，为保证版本闭环一致性终止发版，请人工检查后重试')
      process.exit(1)
    }
  }

  // ── 步骤 4：旧版本残留扫描与更新记录检查 ──
  logStep(4, '旧版本残留扫描')
  const staleRefs = collectStaleReferences(projectRoot, currentVersion)
  if (staleRefs.length > 0) {
    logWarn(`发现 ${staleRefs.length} 处旧版本号 ${currentVersion} 残留，请逐一确认（若为注释/历史数据可忽略）:`)
    for (const ref of staleRefs) {
      logWarn(`  ${ref.file}:${ref.line}  ${ref.text}`)
    }
  } else {
    log('未发现旧版本号残留引用')
  }
  if (!hasChangelogEntry(projectRoot, targetVersion)) {
    logWarn(`版本更新记录（ChangelogDialog.tsx）中尚未登记 v${targetVersion} 条目，建议发版前补充更新内容`)
  }

  if (dryRun) {
    log('演练完成：以上为发版预演结果，实际发版请去掉 --dry-run 参数')
    return
  }

  // ── 步骤 5：构建并打包（x64 + ia32）──
  logStep(5, '构建并打包（双架构：x64 + ia32）')
  execSync('npm run package', { cwd: projectRoot, stdio: 'inherit' })

  // ── 步骤 6：产物版本闭环校验 ──
  logStep(6, '产物版本闭环校验')
  const verification = verifyArtifacts(projectRoot, targetVersion)
  for (const check of verification.checks) {
    const status = check.ok ? 'OK' : '失败'
    log(`[${status}] ${check.name}: ${check.detail}`)
  }
  if (!verification.ok) {
    logError('产物版本校验未全部通过，请勿发布该版本包！请检查上方失败项后重试')
    process.exit(1)
  }

  log(`v${targetVersion} 发版流程完成，产物位置:`)
  for (const installer of verification.artifacts.installers) {
    log(`  ${installer.arch} 安装包: ${installer.path}`)
  }
  for (const update of verification.artifacts.updateYmls) {
    log(`  ${update.arch} 更新清单: ${update.path}`)
  }
  for (const appExe of verification.artifacts.appExes) {
    log(`  ${appExe.arch} 免安装版: ${path.dirname(appExe.path)}`)
  }
}

try {
  main()
} catch (error) {
  logError(error.message)
  process.exit(1)
}
