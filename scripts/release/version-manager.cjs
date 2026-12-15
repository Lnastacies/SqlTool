// 版本号管理模块：负责 package.json 版本的读取、格式校验、递增与写回
// 版本号唯一权威来源是 package.json 的 version 字段（app.getVersion() 读取的就是它）
const fs = require('fs')

// 严格的 x.y.z 三段式版本号正则
const SEMVER_RE = /^\d+\.\d+\.\d+$/

// 校验版本号格式，非法时直接抛错终止发版
function assertSemver(version, label = '版本号') {
  if (typeof version !== 'string' || !SEMVER_RE.test(version)) {
    throw new Error(`${label}格式非法: "${version}"，应为 x.y.z 三段式（如 1.2.0）`)
  }
}

// 读取 package.json 中的当前版本号
function readCurrentVersion(pkgPath) {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
  assertSemver(pkg.version, 'package.json version 字段')
  return pkg.version
}

// 按类型递增版本号：major（主版本）/ minor（次版本）/ patch（修订号）
// 递增后低位段归零，如 1.2.3 --minor--> 1.3.0
function bumpVersion(version, type) {
  assertSemver(version)
  const [major, minor, patch] = version.split('.').map(Number)
  switch (type) {
    case 'major':
      return `${major + 1}.0.0`
    case 'minor':
      return `${major}.${minor + 1}.0`
    case 'patch':
      return `${major}.${minor}.${patch + 1}`
    default:
      throw new Error(`未知的版本递增类型: ${type}（支持 major/minor/patch）`)
  }
}

// 将新版本号写回 package.json
// 使用正则仅替换 version 字段值，最大限度保留文件原有格式与字段顺序
function writePackageVersion(pkgPath, newVersion) {
  assertSemver(newVersion, '目标版本号')
  const raw = fs.readFileSync(pkgPath, 'utf-8')
  // 匹配文件中第一个 "version": "x.y.z" 字段（依赖包的版本写在键名位置，不会误匹配）
  const fieldRegex = /("version"\s*:\s*")[^"]+(")/
  if (!fieldRegex.test(raw)) {
    throw new Error('package.json 中未找到顶层 version 字段，请人工检查文件结构')
  }
  fs.writeFileSync(pkgPath, raw.replace(fieldRegex, `$1${newVersion}$2`), 'utf-8')
}

module.exports = {
  assertSemver,
  readCurrentVersion,
  bumpVersion,
  writePackageVersion,
}
