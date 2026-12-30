import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { CAPABILITIES_V3, parseManifestV3 } from '../runtime-v3/manifest-v3.mjs'
import { createBridgeConnection } from '../web/bridge-client.mjs'
import { CAPABILITY_METHODS, SAVE_TEXT_MAX_BYTES, validateCapabilityRequest, validateCapabilityResult } from '../web/capability-methods.mjs'

function encodeManifest(manifest) {
  return new TextEncoder().encode(JSON.stringify(manifest))
}

function baseManifestV3(overrides = {}) {
  return {
    manifestVersion: 3,
    id: 'dev.example.optional-demo',
    name: 'Optional Demo',
    description: 'Demo manifest for optional capabilities and saveText',
    author: { name: 'WebTools' },
    version: '1.0.0',
    api: { apiMajor: 1, minHostVersion: '0.1.0' },
    type: 'plugin',
    requestedCapabilities: ['clipboard.write', 'plugin.navigation', 'system.file.save'],
    runtime: { kind: 'web' },
    compatibility: { platforms: ['win32'], architectures: ['x64'] },
    features: [
      {
        id: 'main',
        title: 'Main',
        entry: { kind: 'web-bundle', document: 'web/index.html' },
        requiredCapabilities: ['clipboard.write'],
        optionalCapabilities: ['plugin.navigation', 'system.file.save'],
      },
    ],
    runtimeFiles: [
      { path: 'web/index.html', role: 'web', mediaType: 'text/html' },
    ],
    dependencies: [],
    package: { format: 'wtplugin', packageVersion: 1 },
    ...overrides,
  }
}

function createMockFacade(handler, capabilityNamespaces = ['files', 'clipboard']) {
  return {
    capabilityNamespaces,
    windowId: 'main',
    getReady: () => Promise.resolve({ accepted: true }),
    onClose: () => () => {},
    submit(method, payload) {
      return {
        response: Promise.resolve().then(() => handler(method, payload)),
        cancel() {},
      }
    },
  }
}

test('D1/D2 SDK: CAPABILITIES_V3 与 Schema v3 包含 system.file.save 及 feature.optionalCapabilities', async () => {
  assert.ok(CAPABILITIES_V3.includes('system.file.save'))
  const schema = JSON.parse(await readFile(new URL('../manifest.schema.v3.json', import.meta.url), 'utf8'))
  assert.ok(schema.$defs.capability.enum.includes('system.file.save'))
  assert.ok(schema.$defs.feature.properties.optionalCapabilities)
  assert.ok(CAPABILITY_METHODS.includes('host.capabilities'))
  assert.ok(CAPABILITY_METHODS.includes('files.saveText'))
  assert.equal(SAVE_TEXT_MAX_BYTES, 8 * 1024 * 1024)
})

test('D1 SDK: parseManifestV3 正确解析并校验 feature.optionalCapabilities 与旧包向后兼容', () => {
  const { manifest } = parseManifestV3(encodeManifest(baseManifestV3()), '0.1.0', { platform: 'win32', architecture: 'x64' })
  assert.deepEqual(manifest.features[0].requiredCapabilities, ['clipboard.write'])
  assert.deepEqual(manifest.features[0].optionalCapabilities, ['plugin.navigation', 'system.file.save'])

  // 旧包缺 optionalCapabilities 字段时自动归一化为空数组
  const legacy = baseManifestV3()
  delete legacy.features[0].optionalCapabilities
  const parsedLegacy = parseManifestV3(encodeManifest(legacy), '0.1.0', { platform: 'win32', architecture: 'x64' }).manifest
  assert.deepEqual(parsedLegacy.features[0].optionalCapabilities, [])

  // 拒绝未知能力名
  assert.throws(
    () => parseManifestV3(encodeManifest(baseManifestV3({
      features: [{
        id: 'main',
        title: 'Main',
        entry: { kind: 'web-bundle', document: 'web/index.html' },
        requiredCapabilities: ['clipboard.write'],
        optionalCapabilities: ['system.file.arbitraryWrite'],
      }],
    })), '0.1.0'),
    err => err.code === 'INVALID_CAPABILITY',
  )

  // 拒绝重复项
  assert.throws(
    () => parseManifestV3(encodeManifest(baseManifestV3({
      features: [{
        id: 'main',
        title: 'Main',
        entry: { kind: 'web-bundle', document: 'web/index.html' },
        requiredCapabilities: ['clipboard.write'],
        optionalCapabilities: ['plugin.navigation', 'plugin.navigation'],
      }],
    })), '0.1.0'),
    err => err.code === 'INVALID_CAPABILITY',
  )

  // 拒绝与 requiredCapabilities 重叠
  assert.throws(
    () => parseManifestV3(encodeManifest(baseManifestV3({
      features: [{
        id: 'main',
        title: 'Main',
        entry: { kind: 'web-bundle', document: 'web/index.html' },
        requiredCapabilities: ['clipboard.write'],
        optionalCapabilities: ['clipboard.write'],
      }],
    })), '0.1.0'),
    err => err.code === 'INVALID_CAPABILITY',
  )

  // 拒绝顶层 requestedCapabilities 未申请的能力
  assert.throws(
    () => parseManifestV3(encodeManifest(baseManifestV3({
      requestedCapabilities: ['clipboard.write'],
      features: [{
        id: 'main',
        title: 'Main',
        entry: { kind: 'web-bundle', document: 'web/index.html' },
        requiredCapabilities: ['clipboard.write'],
        optionalCapabilities: ['plugin.navigation'],
      }],
    })), '0.1.0'),
    err => err.code === 'INVALID_CAPABILITY',
  )
})

test('D2 SDK: files.saveText 严格校验文本、载荷边界与 TXT 建议文件名', () => {
  const sample = '\uFEFF  示例 OCR 😀\r\n第二行\n末尾空格  '
  assert.deepEqual(
    validateCapabilityRequest('files.saveText', { text: sample, suggestedName: 'ocr-result.txt' }),
    { method: 'files.saveText', payload: { text: sample, suggestedName: 'ocr-result.txt' } },
  )
  assert.deepEqual(
    validateCapabilityRequest('files.saveText', { text: 'hello' }),
    { method: 'files.saveText', payload: { text: 'hello' } },
  )

  // 8 MiB UTF-8 边界：精确通过与 +1 字节超限
  const exact8MiB = 'a'.repeat(SAVE_TEXT_MAX_BYTES)
  assert.doesNotThrow(() => validateCapabilityRequest('files.saveText', { text: exact8MiB, suggestedName: 'big.txt' }))
  assert.throws(
    () => validateCapabilityRequest('files.saveText', { text: exact8MiB + 'a', suggestedName: 'big.txt' }),
    err => err.code === 'LIMIT_EXCEEDED',
  )

  // JSON 转义膨胀导致桥封套超 16 MiB 时报 LIMIT_EXCEEDED
  const escapedTooLarge = '\u0001'.repeat(3 * 1024 * 1024)
  assert.throws(
    () => validateCapabilityRequest('files.saveText', { text: escapedTooLarge, suggestedName: 'ctrl.txt' }),
    err => err.code === 'LIMIT_EXCEEDED',
  )

  // 拒绝路径分隔符、绝对路径、控制字符、设备保留名、非 .txt 扩展名及未知字段
  for (const bad of [
    null,
    {},
    { text: 123 },
    { text: 'ok', path: 'C:\\evil.txt' },
    { text: 'ok', suggestedName: '' },
    { text: 'ok', suggestedName: '   ' },
    { text: 'ok', suggestedName: '.txt' },
    { text: 'ok', suggestedName: 'a/b.txt' },
    { text: 'ok', suggestedName: 'a\\b.txt' },
    { text: 'ok', suggestedName: 'C:\\a.txt' },
    { text: 'ok', suggestedName: 'a:b.txt' },
    { text: 'ok', suggestedName: '..\\a.txt' },
    { text: 'ok', suggestedName: 'con.txt' },
    { text: 'ok', suggestedName: 'NUL.TXT' },
    { text: 'ok', suggestedName: 'com1.txt' },
    { text: 'ok', suggestedName: 'lpt9.txt' },
    { text: 'ok', suggestedName: 'bad\u0007.txt' },
    { text: 'ok', suggestedName: 'bad?.txt' },
    { text: 'ok', suggestedName: 'script.exe' },
    { text: 'ok', suggestedName: 'note.md' },
    { text: 'ok', suggestedName: 'note.txt ' },
    { text: 'ok', suggestedName: 'note..txt' },
  ]) {
    assert.throws(() => validateCapabilityRequest('files.saveText', bad), err => err.code === 'INVALID_REQUEST')
  }
})

test('D1/D2 SDK: files.saveText 与 host.capabilities 响应校验及 Web Bridge Client 集成', async () => {
  assert.doesNotThrow(() => validateCapabilityResult('files.saveText', { status: 'saved', bytesWritten: 42 }))
  assert.doesNotThrow(() => validateCapabilityResult('files.saveText', { status: 'cancelled' }))
  assert.doesNotThrow(() => validateCapabilityResult('files.saveText', { status: 'failed', code: 'DISK_FULL' }))

  // 严禁返回路径、未知状态或未知错误码
  for (const bad of [
    null,
    {},
    { status: 'saved', bytesWritten: 10, filePath: 'C:\\secret.txt' },
    { status: 'saved', bytesWritten: -1 },
    { status: 'cancelled', reason: 'user' },
    { status: 'failed', code: 'UNKNOWN_ERROR' },
    { status: 'failed', code: 'WRITE_FAILED', message: 'C:\\secret.txt' },
  ]) {
    assert.throws(() => validateCapabilityResult('files.saveText', bad), err => err.code === 'INVALID_REQUEST')
  }

  const seen = []
  const conn = createBridgeConnection(createMockFacade((method, payload) => {
    seen.push([method, payload])
    if (method === 'host.capabilities') {
      return {
        ok: true,
        result: {
          required: ['clipboard.write'],
          optional: ['plugin.navigation', 'system.file.save'],
          granted: ['clipboard.write', 'system.file.save'],
          supportedMethods: ['files.saveText', 'host.redirect.userGesture', 'manifest.optionalCapabilities'],
        },
      }
    }
    if (method === 'files.saveText') {
      return { ok: true, result: { status: 'saved', bytesWritten: Buffer.byteLength(payload.text, 'utf8') } }
    }
    return { ok: false, error: { code: 'NOT_AVAILABLE', retryable: false } }
  }))

  await conn.publicClient.ready
  const caps = await conn.publicClient.host.capabilities()
  assert.deepEqual(caps.optional, ['plugin.navigation', 'system.file.save'])
  assert.deepEqual(caps.granted, ['clipboard.write', 'system.file.save'])
  assert.ok(Object.isFrozen(caps))
  assert.ok(Object.isFrozen(caps.granted))

  const saved = await conn.publicClient.files.saveText({ text: '\uFEFF😀\r\n', suggestedName: 'ocr.txt' })
  assert.deepEqual(saved, { status: 'saved', bytesWritten: 9 })
  assert.ok(Object.isFrozen(saved))
  assert.equal(seen.length, 2)
  conn.dispose()

  // 旧宿主返回 NOT_AVAILABLE 时不伪装成功
  const oldHostConn = createBridgeConnection(createMockFacade(() => ({
    ok: false,
    error: { code: 'NOT_AVAILABLE', retryable: false },
  })))
  await oldHostConn.publicClient.ready
  await assert.rejects(() => oldHostConn.publicClient.host.capabilities(), err => err.code === 'NOT_AVAILABLE')
  await assert.rejects(() => oldHostConn.publicClient.files.saveText({ text: 'hi', suggestedName: 'a.txt' }), err => err.code === 'NOT_AVAILABLE')
  oldHostConn.dispose()
})
