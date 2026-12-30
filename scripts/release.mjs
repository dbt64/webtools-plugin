#!/usr/bin/env node
/**
 * SDK 发版流水线：版本号 → 工具链同步 → 一致性门禁 → 产物校验 → 发布 → 回读校验
 *
 *   node scripts/release.mjs 1.16.5 --dry-run     # 预演，不改任何文件
 *   node scripts/release.mjs 1.16.5              # 改版本 + 同步 + 校验 + 打出 tgz 预览
 *   node scripts/release.mjs 1.16.5 --publish    # 上面全做，并真正推送到 npm
 *
 * 唯一版本源：declarative-v1/package.json。其余版本文件由 toolchain:sync 派生，禁止手改。
 */
import { readFile, writeFile } from 'node:fs/promises'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SDK_PKG = path.join(ROOT, 'declarative-v1', 'package.json')
const SDK_DIR = path.join(ROOT, 'declarative-v1')
const OFFICIAL_REGISTRY = 'https://registry.npmjs.org/'

const argv = process.argv.slice(2)
const flags = new Set(argv.filter(a => a.startsWith('--')))
const version = argv.find(a => !a.startsWith('--'))
const DRY = flags.has('--dry-run')
const PUBLISH = flags.has('--publish')
const SKIP_TEST = flags.has('--skip-test')

const c = { r: '\x1b[31m', g: '\x1b[32m', y: '\x1b[33m', b: '\x1b[36m', d: '\x1b[2m', x: '\x1b[0m' }
const step = s => console.log(`\n${c.b}▸ ${s}${c.x}`)
const ok = s => console.log(`  ${c.g}✓${c.x} ${s}`)
const warn = s => console.log(`  ${c.y}!${c.x} ${s}`)
const die = s => { console.error(`  ${c.r}✗ ${s}${c.x}`); process.exit(1) }
const readJson = async p => JSON.parse(await readFile(p, 'utf8'))
const writeJson = (p, v) => writeFile(p, JSON.stringify(v, null, 2) + '\n')
const sh = (cmd, opts = {}) => execSync(cmd, { cwd: ROOT, stdio: 'inherit', ...opts })
const shOut = (cmd, opts = {}) => execSync(cmd, { cwd: ROOT, encoding: 'utf8', ...opts }).trim()

const cmpSemver = (a, b) => {
  const pa = String(a).split(/[.+-]/), pb = String(b).split(/[.+-]/)
  for (let i = 0; i < 3; i++) {
    const d = (Number(pa[i]) || 0) - (Number(pb[i]) || 0)
    if (d) return d
  }
  return 0
}

// ── 0. 参数校验 ────────────────────────────────────────────────
const sdk = await readJson(SDK_PKG)
if (!version) die(`缺少版本号。当前 ${sdk.name}@${sdk.version}，例：node scripts/release.mjs 1.16.5 --dry-run`)
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) die(`版本号不合法（需 semver）：${version}`)
if (cmpSemver(version, sdk.version) <= 0) die(`新版本必须大于当前 ${sdk.version}，收到 ${version}`)

// Validate npm-facing links before touching the version or publishing.
sh('node scripts/check-sdk-readme.mjs')

console.log(`${c.b}${sdk.name}${c.x}  ${sdk.version} ${c.y}→${c.x} ${c.g}${version}${c.x}${DRY ? `  ${c.d}(dry-run，不会落盘)${c.x}` : ''}`)
if (DRY) warn('dry-run 模式：跳过写入，仅做只读校验')

// ── 1. 版本号（唯一源） ────────────────────────────────────────
step('1/6 写入版本号（declarative-v1/package.json 是唯一版本源）')
if (DRY) ok(`将写入 version=${version}`)
else { sdk.version = version; await writeJson(SDK_PKG, sdk); ok(`declarative-v1/package.json → ${version}`) }

// ── 2. 工具链同步 ──────────────────────────────────────────────
step('2/6 同步派生版本（generator + toolchain.json）')
if (DRY) {
  ok('将执行 pnpm run toolchain:sync')
  warn('dry-run 下一致性检查基于旧版本，出现 drift 属预期')
} else {
  sh('pnpm run toolchain:sync')
  ok('create-webtools-plugin/package.json 与 src/toolchain.json 已对齐')
}

// ── 3. 一致性门禁 ──────────────────────────────────────────────
step('3/6 一致性门禁 (toolchain:check)')
if (DRY) {
  try { sh('pnpm run toolchain:check', { stdio: 'pipe' }); ok('当前工具链一致') }
  catch { warn('当前已存在 drift（dry-run 无法修复，真跑时会自动同步）') }
} else {
  sh('pnpm run toolchain:check')
  ok('工具链一致')
}

// ── 4. 测试 ────────────────────────────────────────────────────
step('4/6 测试套件')
if (DRY) ok('将执行 pnpm test')
else if (SKIP_TEST) warn('已跳过测试 (--skip-test)')
else {
  try { sh('pnpm test'); ok('测试通过') }
  catch { die('测试失败，已中止发布（未推送任何内容）') }
}

// ── 5. 产物校验 ────────────────────────────────────────────────
step('5/6 打包预检 (npm pack --dry-run)')
const packOut = shOut('npm pack --dry-run --json --registry ' + OFFICIAL_REGISTRY, { cwd: SDK_DIR })
// npm <12 返回 [ {...} ]，npm 12+ 返回 { "<pkgname>": {...} }，两种都吃
const pickPack = raw => {
  const start = Math.min(...[raw.indexOf('['), raw.indexOf('{')].filter(i => i >= 0))
  const v = JSON.parse(raw.slice(start))
  if (Array.isArray(v)) return v[0]
  if (v.files) return v
  const first = Object.values(v)[0]
  return Array.isArray(first) ? first[0] : first
}
const pack = pickPack(packOut)
const kb = (pack.size / 1024).toFixed(1)
const name = pack.filename
ok(`${name}  ${pack.entryCount} files  ${kb} KB  (unpacked ${(pack.unpackedSize / 1024).toFixed(1)} KB)`)

const mustHave = ['index.mjs', 'node.mjs', 'node.cjs', 'node.d.mts', 'types.d.ts',
  'runtime-target.json', 'manifest.schema.json', 'manifest.schema.v3.json', 'README.md', 'package.json']
const shipped = new Set(pack.files.map(f => f.path))
const missing = mustHave.filter(f => !shipped.has(f))
if (missing.length) die(`产物缺少必需文件：${missing.join(', ')}`)
ok('exports 声明的入口文件全部在包内')

const leaked = pack.files.map(f => f.path).filter(p => /(^|\/)(tests?|node_modules|\.git|\.env|\.npmrc)(\/|$)/.test(p))
if (leaked.length) warn(`产物包含不该发布的内容：${leaked.slice(0, 8).join(', ')}${leaked.length > 8 ? ' …' : ''}`)
else ok('无 tests / .npmrc / node_modules 泄漏')

const rt = await readJson(path.join(SDK_DIR, 'runtime-target.json'))
console.log(`  ${c.d}runtime-target.json: platform=${rt.platform} arch=${rt.architecture} electron=${rt.electronVersion} abi=${rt.nodeAbi}${c.x}`)

// ── 6. 发布 ────────────────────────────────────────────────────
step('6/6 发布')
if (!PUBLISH) {
  console.log(`  ${c.d}未加 --publish，到此为止。产物已校验，仓库未被推送。${c.x}`)
  console.log(`  发布命令：node scripts/release.mjs ${version} --publish`)
} else if (DRY) {
  warn('dry-run 下不执行真实发布')
} else {
  // 关键：显式指定官方 registry，避免全局 registry 被改成镜像后 publish 静默失败
  const npmV = Number(shOut('npm -v').split('.')[0])
  const publishCmd = npmV >= 12
    ? `npx --yes npm@11 publish --registry ${OFFICIAL_REGISTRY} --access public`
    : `npm publish --registry ${OFFICIAL_REGISTRY} --access public`
  if (npmV >= 12) warn(`本机 npm ${npmV}.x 存在 publish 解析缺陷，改用 npm@11 发包`)
  console.log(`  ${c.d}${publishCmd}${c.x}`)
  sh(publishCmd, { cwd: SDK_DIR })

  const remote = shOut(`npm view ${sdk.name}@${version} version --registry ${OFFICIAL_REGISTRY}`)
  if (remote !== version) die(`发布后回读失败：远端返回 ${remote}`)
  ok(`registry 已可见 ${sdk.name}@${version}`)
  ok(`latest 指向：${shOut(`npm view ${sdk.name} dist-tags.latest --registry ${OFFICIAL_REGISTRY}`)}`)
}

// ── 收尾 ───────────────────────────────────────────────────────
step('收尾')
console.log(`  ${c.d}建议提交（版本号变更需与代码同 commit）：${c.x}`)
console.log(`    git add -A && git commit -m "chore(release): ${sdk.name}@${version}"`)
console.log(`    git tag v${version} && git push origin ${version.startsWith('1') ? 'main' : 'main'} --tags`)
console.log(`  ${c.d}注：npmmirror 等镜像有 5min~2h 同步延迟，刚发的版本别立刻用镜像装。${c.x}`)
