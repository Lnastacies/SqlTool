#!/usr/bin/env node
// 双架构打包入口
// 背景：每次发版需要同时提供 32 位与 64 位安装包，且文件名必须能区分架构。
// 流程：统一构建一次 → 分别调用 electron-builder 打包 x64 / ia32 → 汇总安装包、blockmap 与更新清单到 out 根目录。
const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')

const projectRoot = path.resolve(__dirname, '..', '..')
const outRoot = path.resolve(projectRoot, 'out')
const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8'))
const version = pkg.version

// Electron 22 是最后一个支持 Windows 7/8/8.1 的大版本；32 位包固定使用该运行时。
// 64 位包继续保持当前 Electron 28，不受 Win7 兼容改造影响。
const WIN7_ELECTRON_VERSION = '22.3.27'
const MODERN_ELECTRON_VERSION = '28.3.3'

// 需要产出的架构；updateFileName 为汇总到 out 根目录后的更新清单文件名
const ARCH_TARGETS = [
  {
    arch: 'x64',
    label: '64 位',
    electronVersion: MODERN_ELECTRON_VERSION,
    updateFileName: 'latest.yml',
  },
  {
    arch: 'ia32',
    label: '32 位（Win7 兼容）',
    electronVersion: WIN7_ELECTRON_VERSION,
    updateFileName: 'latest-ia32.yml',
  },
]

function log(message) {
  console.log(`[双架构打包] ${message}`)
}

function fail(message) {
  console.error(`[双架构打包] [错误] ${message}`)
  process.exit(1)
}

function formatBytes(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`
}

// 清理单个架构输出目录，避免旧版本的 win-unpacked 造成文件占用或混入旧产物
function cleanOutputDir(outputDir) {
  if (!fs.existsSync(outputDir)) return
  try {
    fs.rmSync(outputDir, { recursive: true, force: true })
  } catch (error) {
    fail(`无法清理旧构建目录 ${outputDir}: ${error.message}。请先关闭正在运行的 SQLTool 或文件预览程序后重试`)
  }
}

// 复制文件并记录大小，便于从构建日志确认最终交付物
function copyArtifact(source, target, description) {
  if (!fs.existsSync(source)) {
    fail(`未找到${description}: ${source}`)
  }
  fs.copyFileSync(source, target)
  log(`已汇总${description}: ${target} (${formatBytes(fs.statSync(target).size)})`)
}

// 按目标架构执行 electron-builder；输出目录按架构隔离，避免 32/64 位互相覆盖
function buildArch(target) {
  const outputDir = path.join(outRoot, target.arch)
  cleanOutputDir(outputDir)
  fs.mkdirSync(outputDir, { recursive: true })

  log(
    `开始打包 ${target.label} (${target.arch})，Electron=${target.electronVersion}，输出目录=${outputDir}`,
  )
  execSync(
    `npx electron-builder --win --${target.arch} --publish never --config.directories.output="${outputDir}" --config.electronVersion=${target.electronVersion}`,
    {
      cwd: projectRoot,
      stdio: 'inherit',
      env: {
        ...process.env,
        // 32 位 Electron 运行时需要额外下载；默认使用国内镜像，避免 GitHub 连接不稳定导致打包中断
        ELECTRON_MIRROR: process.env.ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/',
      },
    },
  )

  const installerName = `${pkg.build?.productName || 'SQLTool'} Setup ${version}-${target.arch}.exe`
  const installerPath = path.join(outputDir, installerName)
  if (!fs.existsSync(installerPath)) {
    const files = fs.readdirSync(outputDir).join(', ')
    fail(`未找到 ${target.label} 安装包 ${installerPath}。当前输出目录文件: ${files}`)
  }

  const rootInstallerPath = path.join(outRoot, installerName)
  copyArtifact(installerPath, rootInstallerPath, `${target.label}安装包`)

  const blockmapPath = `${installerPath}.blockmap`
  if (fs.existsSync(blockmapPath)) {
    copyArtifact(blockmapPath, `${rootInstallerPath}.blockmap`, `${target.label}增量更新索引`)
  }

  const updateSource = path.join(outputDir, 'latest.yml')
  copyArtifact(updateSource, path.join(outRoot, target.updateFileName), `${target.label}更新清单`)

  log(`${target.label}打包完成: ${rootInstallerPath}`)
}

try {
  log(
    `版本=${version}，架构=${ARCH_TARGETS.map(item => `${item.arch}(Electron ${item.electronVersion})`).join(' + ')}`,
  )
  log('统一构建主进程与渲染层')
  execSync('npm run build', { cwd: projectRoot, stdio: 'inherit' })

  fs.mkdirSync(outRoot, { recursive: true })
  for (const target of ARCH_TARGETS) {
    buildArch(target)
  }
  log('双架构安装包全部生成完成')
} catch (error) {
  fail(error.message)
}
