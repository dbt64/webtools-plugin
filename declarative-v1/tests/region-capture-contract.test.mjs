import assert from 'node:assert/strict'
import test from 'node:test'
import { createBridgeConnection } from '../web/bridge-client.mjs'
import { CAPABILITY_METHODS, validateCapabilityRequest, validateCapabilityResult } from '../web/capability-methods.mjs'

const VALID_UUID = '12345678-1234-4123-8123-123456789abc'
const VALID_PNG_PATH = 'C:\\Users\\demo\\AppData\\Roaming\\Nook\\temp\\captures\\region-12345678-1234-4123-8123-123456789abc.png'

function createMockFacade(handler) {
  return {
    capabilityNamespaces: ['system', 'clipboard', 'external'],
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

test('SDK 1.20.0: system.captureRegion 与 system.releaseCapture 已注册在 CAPABILITY_METHODS 闭集中', () => {
  assert.ok(CAPABILITY_METHODS.includes('system.captureRegion'))
  assert.ok(CAPABILITY_METHODS.includes('system.releaseCapture'))
})

test('SDK 1.20.0: validateCapabilityRequest 严格校验 system.captureRegion 请求参数与未知字段', () => {
  assert.deepEqual(validateCapabilityRequest('system.captureRegion', {}), { method: 'system.captureRegion', payload: {} })
  assert.deepEqual(validateCapabilityRequest('system.captureRegion', { hidePluginWindow: true }), {
    method: 'system.captureRegion',
    payload: { hidePluginWindow: true },
  })
  assert.deepEqual(validateCapabilityRequest('system.captureRegion', { hidePluginWindow: false }), {
    method: 'system.captureRegion',
    payload: { hidePluginWindow: false },
  })

  // 拒绝错误参数类型、未知字段、伪造路径/坐标/HWND/PID
  for (const bad of [
    null,
    'bad',
    [],
    { hidePluginWindow: 'true' },
    { hidePluginWindow: 1 },
    { hwnd: 12345 },
    { pid: 1234 },
    { outputPath: 'C:\\evil.png' },
    { rect: { x: 0, y: 0, width: 100, height: 100 } },
    { hidePluginWindow: true, extra: true },
  ]) {
    assert.throws(() => validateCapabilityRequest('system.captureRegion', bad), err => err.code === 'INVALID_REQUEST')
  }
})

test('SDK 1.20.0: validateCapabilityRequest 严格校验 system.releaseCapture 仅接受合法 UUID captureId', () => {
  assert.deepEqual(validateCapabilityRequest('system.releaseCapture', { captureId: VALID_UUID }), {
    method: 'system.releaseCapture',
    payload: { captureId: VALID_UUID },
  })
  for (const bad of [
    null,
    {},
    { captureId: '' },
    { captureId: 'not-a-uuid' },
    { captureId: 'C:\\temp\\region.png' },
    { captureId: '../secret.txt' },
    { captureId: VALID_UUID, path: 'C:\\temp\\a.png' },
  ]) {
    assert.throws(() => validateCapabilityRequest('system.releaseCapture', bad), err => err.code === 'INVALID_REQUEST')
  }
})

test('SDK 1.20.0: validateCapabilityResult 严格校验 system.captureRegion 成功/取消结果与边界约束', () => {
  assert.doesNotThrow(() => validateCapabilityResult('system.captureRegion', { status: 'cancelled' }))
  assert.doesNotThrow(() => validateCapabilityResult('system.captureRegion', {
    status: 'captured',
    captureId: VALID_UUID,
    filePath: VALID_PNG_PATH,
    width: 1920,
    height: 1080,
  }))
  assert.doesNotThrow(() => validateCapabilityResult('system.releaseCapture', null))

  // 拒绝非法结果：取消带伪造字段、缺字段、额外字段、非法 UUID、非本地/非 PNG 路径、非法尺寸、超像素上限
  for (const bad of [
    null,
    {},
    { status: 'unknown' },
    { status: 'cancelled', filePath: VALID_PNG_PATH },
    { status: 'cancelled', captureId: VALID_UUID },
    { status: 'captured', captureId: VALID_UUID, filePath: VALID_PNG_PATH, width: 100 },
    { status: 'captured', captureId: VALID_UUID, filePath: VALID_PNG_PATH, width: 100, height: 100, release: () => {} },
    { status: 'captured', captureId: 'bad-id', filePath: VALID_PNG_PATH, width: 100, height: 100 },
    { status: 'captured', captureId: VALID_UUID, filePath: '\\\\server\\share\\a.png', width: 100, height: 100 },
    { status: 'captured', captureId: VALID_UUID, filePath: 'C:\\temp\\not-png.jpg', width: 100, height: 100 },
    { status: 'captured', captureId: VALID_UUID, filePath: 'C:\\temp\\..\\escape.png', width: 100, height: 100 },
    { status: 'captured', captureId: VALID_UUID, filePath: VALID_PNG_PATH, width: 0, height: 100 },
    { status: 'captured', captureId: VALID_UUID, filePath: VALID_PNG_PATH, width: -10, height: 100 },
    { status: 'captured', captureId: VALID_UUID, filePath: VALID_PNG_PATH, width: 16385, height: 100 },
    { status: 'captured', captureId: VALID_UUID, filePath: VALID_PNG_PATH, width: 10000, height: 10000 },
    { status: 'captured', captureId: VALID_UUID, filePath: VALID_PNG_PATH, width: 100.5, height: 100 },
  ]) {
    assert.throws(() => validateCapabilityResult('system.captureRegion', bad), err => err.code === 'INVALID_REQUEST')
  }
  assert.throws(() => validateCapabilityResult('system.releaseCapture', true), err => err.code === 'INVALID_REQUEST')
})

test('SDK 1.20.0: Web Bridge Client 正确转发 captureRegion / releaseCapture 并冻结结果且兼容旧宿主报错', async () => {
  const seen = []
  const conn = createBridgeConnection(createMockFacade((method, payload) => {
    seen.push([method, payload])
    if (method === 'system.captureRegion') {
      if (payload.hidePluginWindow === false) return { ok: true, result: { status: 'cancelled' } }
      return {
        ok: true,
        result: {
          status: 'captured',
          captureId: VALID_UUID,
          filePath: VALID_PNG_PATH,
          width: 640,
          height: 480,
        },
      }
    }
    if (method === 'system.releaseCapture') return { ok: true, result: null }
    return { ok: false, error: { code: 'NOT_AVAILABLE', retryable: false } }
  }))

  const captured = await conn.publicClient.system.captureRegion({ hidePluginWindow: true })
  assert.equal(Object.isFrozen(captured), true)
  assert.equal(captured.status, 'captured')
  assert.equal(captured.captureId, VALID_UUID)
  assert.equal(captured.width, 640)

  const cancelled = await conn.publicClient.system.captureRegion({ hidePluginWindow: false })
  assert.deepEqual(cancelled, { status: 'cancelled' })

  const released = await conn.publicClient.system.releaseCapture(VALID_UUID)
  assert.equal(released, undefined)

  assert.deepEqual(seen, [
    ['system.captureRegion', { hidePluginWindow: true }],
    ['system.captureRegion', { hidePluginWindow: false }],
    ['system.releaseCapture', { captureId: VALID_UUID }],
  ])

  // 旧宿主不支持时返回规范 NOT_AVAILABLE，不静默回退到 captureScreen
  const legacyConn = createBridgeConnection(createMockFacade(() => ({
    ok: false,
    error: { code: 'NOT_AVAILABLE', retryable: false },
  })))
  await assert.rejects(() => legacyConn.publicClient.system.captureRegion(), err => err.code === 'NOT_AVAILABLE')
})
