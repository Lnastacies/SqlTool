// 版本引用扫描与同步模块
// 职责：
//   1. syncFallbackSites    —— 同步渲染层/主进程中的兜底版本号（与 package.json 保持一致）
//   2. collectStaleReferences —— 扫描 src 下残留的旧版本号硬编码（防止漏改导致界面显示旧版本）
//   3. hasChangelogEntry    —— 检查版本更新记录中是否已包含目标版本条目
const fs = require('fs')
const path = require('path')

// 已知的兜底版本号引用点清单（新增版本展示位后需在此登记）
// regex 使用捕获组保留前后文，仅替换中间的版本数字
const FALLBACK_SITES = [
  {
    name: 'AboutDialog 兜底版本',
    file: 'src/renderer/components/AboutDialog.tsx',
    regex: /(version:\s*')\d+\.\d+\.\d+(')/,
    build: newVersion => `$1${newVersion}$2`,
  },
  {
    name: 'ChangelogDialog 兜底版本',
    file: 'src/renderer/components/ChangelogDialog.tsx',
    regex: /(FALLBACK_VERSION\s*=\s*')v\d+\.\d+\.\d+(')/,
    build: newVersion => `$1v${newVersion}$2`,
  },
  {
    name: '主进程 appInfo 兜底版本',
    file: 'src/main/index.ts',
    regex: /(version:\s*app\.getVersion\(\)\s*\|\|\s*pkg\.version\s*\|\|\s*')\d+\.\d+\.\d+(')/,
    build: newVersion => `$1${newVersion}$2`,
  },
]

// 同步所有兜底版本引用点
// write=false 时为演练模式：只计算替换结果，不实际写文件
// 返回 { name, file, ok, changed, detail } 数组；任一引用点正则未命中视为结构变更，ok=false
function syncFallbackSites(projectRoot, newVersion, { write = true } = {}) {
  return FALLBACK_SITES.map(site => {
    const absolutePath = path.join(projectRoot, site.file)
    const raw = fs.readFileSync(absolutePath, 'utf-8')
    if (!site.regex.test(raw)) {
      return {
        name: site.name,
        file: site.file,
        ok: false,
        changed: false,
        detail: '未命中版本号模式，文件结构可能已变化，请人工检查',
      }
    }
    const replaced = raw.replace(site.regex, site.build(newVersion))
    const changed = replaced !== raw
    if (changed && write) {
      fs.writeFileSync(absolutePath, replaced, 'utf-8')
    }
    return {
      name: site.name,
      file: site.file,
      ok: true,
      changed,
      detail: changed
        ? write ? '已更新' : '待更新（演练模式未写入）'
        : '已是目标版本，无需修改',
    }
  })
}

// 递归遍历目录，回调每个文件绝对路径
function walkFiles(directory, callback) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      walkFiles(fullPath, callback)
    } else {
      callback(fullPath)
    }
  }
}

// 扫描 src 下残留的旧版本号硬编码
// 说明：
//   - ChangelogDialog.tsx 为版本更新历史记录，包含旧版本号属正常现象，跳过扫描
//   - 三个兜底引用文件已由 syncFallbackSites 负责同步，同样跳过
function collectStaleReferences(projectRoot, oldVersion) {
  const srcDir = path.join(projectRoot, 'src')
  const skipFiles = new Set(
    ['src/renderer/components/ChangelogDialog.tsx', ...FALLBACK_SITES.map(site => site.file)]
      .map(file => path.join(projectRoot, file)),
  )
  const findings = []
  walkFiles(srcDir, absolutePath => {
    // 仅扫描 TS/TSX 源码文件
    if (!/\.(ts|tsx)$/.test(absolutePath) || skipFiles.has(absolutePath)) return
    const lines = fs.readFileSync(absolutePath, 'utf-8').split(/\r?\n/)
    lines.forEach((text, index) => {
      if (text.includes(oldVersion)) {
        findings.push({
          file: path.relative(projectRoot, absolutePath),
          line: index + 1,
          text: text.trim(),
        })
      }
    })
  })
  return findings
}

// 检查版本更新记录中是否已登记目标版本条目（如 version: 'v1.2.0'）
function hasChangelogEntry(projectRoot, newVersion) {
  const changelogPath = path.join(projectRoot, 'src/renderer/components/ChangelogDialog.tsx')
  const raw = fs.readFileSync(changelogPath, 'utf-8')
  return raw.includes(`version: 'v${newVersion}'`)
}

module.exports = {
  FALLBACK_SITES,
  syncFallbackSites,
  collectStaleReferences,
  hasChangelogEntry,
}
