// 产物版本闭环校验模块（双架构）
// 对 x64 / ia32 两套产物做一致性校验：
//   1. 各架构 latest*.yml 更新清单中的 version
//   2. 各架构免安装版 SQLTool.exe 的 PE 版本资源（ProductVersion / FileVersion）
//   3. 各架构 NSIS 安装包文件名版本 + 内部 PE 版本资源
// PE 版本通过 PowerShell 读取 VS_VERSION_INFO，与应用"关于"对话框所依赖的 app.getVersion() 链路一致
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

// 双架构产物目标；updateFileName 为汇总到 out 根目录后的更新清单文件名
const ARCH_TARGETS = [
  { arch: 'x64', label: '64 位', updateFileName: 'latest.yml' },
  { arch: 'ia32', label: '32 位', updateFileName: 'latest-ia32.yml' },
]

// 通过 PowerShell 读取 exe 的版本信息（VS_VERSION_INFO）
function getExeVersionInfo(exePath) {
  const script =
    `(Get-Item -LiteralPath "${exePath}").VersionInfo | ` +
    `Select-Object ProductVersion, FileVersion | ConvertTo-Json -Compress`
  const stdout = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { encoding: 'utf8' },
  )
  const info = JSON.parse(stdout)
  return {
    productVersion: info.ProductVersion || '',
    fileVersion: info.FileVersion || '',
  }
}

// 校验 exe 版本信息是否包含目标版本
// app 本体的 ProductVersion 为四段式（如 2.0.1.0），需按前缀边界比较
function exeVersionMatches(versionInfo, version) {
  const { productVersion, fileVersion } = versionInfo
  return (
    fileVersion === version ||
    productVersion === version ||
    productVersion.startsWith(`${version}.`)
  )
}

// 解析指定更新清单中的 version 字段
function readLatestYmlVersion(outDir, fileName) {
  const latestYmlPath = path.join(outDir, fileName)
  if (!fs.existsSync(latestYmlPath)) {
    return { exists: false, version: '', path: latestYmlPath }
  }
  const raw = fs.readFileSync(latestYmlPath, 'utf-8')
  const match = raw.match(/^version:\s*(\S+)/m)
  return { exists: true, version: match ? match[1] : '', path: latestYmlPath }
}

// 在输出目录中查找指定架构的 NSIS 安装包（命名规则: SQLTool Setup x.y.z-arch.exe）
function findInstaller(outDir, version, arch) {
  if (!fs.existsSync(outDir)) return ''
  const expectedName = `SQLTool Setup ${version}-${arch}.exe`.toLowerCase()
  const entry = fs.readdirSync(outDir).find(name => name.toLowerCase() === expectedName)
  return entry ? path.join(outDir, entry) : ''
}

// 查找指定架构免安装版 SQLTool.exe；electron-builder 对 ia32 可能使用 win-ia32-unpacked
function findUnpackedExe(outDir, arch) {
  const candidates = [
    path.join(outDir, arch, 'win-unpacked', 'SQLTool.exe'),
    path.join(outDir, arch, 'win-ia32-unpacked', 'SQLTool.exe'),
  ]
  const found = candidates.find(candidate => fs.existsSync(candidate))
  if (found) return found

  const archDir = path.join(outDir, arch)
  if (!fs.existsSync(archDir)) return ''
  for (const entry of fs.readdirSync(archDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.endsWith('unpacked')) continue
    const exePath = path.join(archDir, entry.name, 'SQLTool.exe')
    if (fs.existsSync(exePath)) return exePath
  }
  return ''
}

// 执行全部产物校验
// outDirOverride 仅用于测试时指定输出目录，正常流程从 package.json 读取
// archs 可选；只校验指定架构，默认校验 x64 + ia32
// 返回 { ok, checks, artifacts: { installers, updateYmls, appExes, installer, latestYml, appExe } }
function verifyArtifacts(projectRoot, version, outDirOverride, archs) {
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8'))
  const outDir = outDirOverride
    ? path.resolve(projectRoot, outDirOverride)
    : path.resolve(projectRoot, pkg.build?.directories?.output || 'out')
  const targets = archs && archs.length > 0
    ? ARCH_TARGETS.filter(target => archs.includes(target.arch))
    : ARCH_TARGETS

  const checks = []
  const artifacts = {
    installers: [],
    updateYmls: [],
    appExes: [],
    // 兼容旧调用方：保留第一套（x64）产物路径
    installer: '',
    latestYml: path.join(outDir, 'latest.yml'),
    appExe: '',
  }

  for (const target of targets) {
    // 校验 1：更新清单版本
    const latest = readLatestYmlVersion(outDir, target.updateFileName)
    checks.push({
      name: `${target.label}更新清单版本（${target.updateFileName}）`,
      ok: latest.exists && latest.version === version,
      detail: latest.exists ? `version=${latest.version}` : '文件不存在',
    })
    artifacts.updateYmls.push({ arch: target.arch, path: latest.path, version: latest.version })

    // 校验 2：免安装版 SQLTool.exe PE 版本
    const appExePath = findUnpackedExe(outDir, target.arch)
    if (appExePath) {
      const appVersionInfo = getExeVersionInfo(appExePath)
      artifacts.appExes.push({ arch: target.arch, path: appExePath })
      if (!artifacts.appExe) artifacts.appExe = appExePath
      checks.push({
        name: `${target.label}免安装版 SQLTool.exe PE 版本`,
        ok: exeVersionMatches(appVersionInfo, version),
        detail: `ProductVersion=${appVersionInfo.productVersion} FileVersion=${appVersionInfo.fileVersion}`,
      })
    } else {
      checks.push({
        name: `${target.label}免安装版 SQLTool.exe PE 版本`,
        ok: false,
        detail: `未找到 out/${target.arch}/win-unpacked/SQLTool.exe`,
      })
    }

    // 校验 3：安装包文件名 + 内部 PE 版本
    const installerPath = findInstaller(outDir, version, target.arch)
    if (installerPath) {
      const installerVersionInfo = getExeVersionInfo(installerPath)
      artifacts.installers.push({ arch: target.arch, path: installerPath })
      if (!artifacts.installer) artifacts.installer = installerPath
      checks.push({
        name: `${target.label}安装包 PE 版本`,
        ok: exeVersionMatches(installerVersionInfo, version),
        detail: `ProductVersion=${installerVersionInfo.productVersion} FileVersion=${installerVersionInfo.fileVersion}`,
      })
    } else {
      checks.push({
        name: `${target.label}安装包`,
        ok: false,
        detail: `未找到 "SQLTool Setup ${version}-${target.arch}.exe"`,
      })
    }
  }

  return { ok: checks.every(check => check.ok), checks, artifacts }
}

module.exports = { verifyArtifacts, getExeVersionInfo, ARCH_TARGETS }
