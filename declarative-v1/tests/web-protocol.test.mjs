import test from 'node:test'
import assert from 'node:assert/strict'

const protocol = await import('../web/protocol.mjs').catch(error => {
  if (error.code === 'ERR_MODULE_NOT_FOUND') return null
  throw error
})

test('Bridge wire validates and produces independently specified canonical request bytes', () => {
  assert.ok(protocol, 'browser-neutral Bridge wire implementation is missing')
  assert.equal(protocol.encodeMessage({ payload: null, method: 'bridge.ping', requestId: '1', protocolMajor: 1, type: 'request' }, 'client'),
    '{"type":"request","protocolMajor":1,"requestId":"1","method":"bridge.ping","payload":null}')
  const raw = '{"type":"request","protocolMajor":1,"requestId":"2","method":"bridge.ping","payload":{"a":0,"z":[true,"中文"]}}'
  assert.equal(protocol.encodeMessage({ type: 'request', protocolMajor: 1, requestId: '2', method: 'bridge.ping', payload: { z: [true, '中文'], a: -0 } }, 'client'), raw)
  assert.deepEqual(protocol.parseMessage(raw, 'client').payload, { a: 0, z: [true, '中文'] })
})

test('Bridge wire accepts the published subInput methods', () => {
  for (const method of ['subInput.show', 'subInput.hide', 'subInput.getText', 'subInput.setText', 'subInput.releaseFocus']) {
    const payload = method === 'subInput.show' ? { placeholder: '搜索示例剪贴板' } : method === 'subInput.setText' ? { text: '示例' } : null
    protocol.validateRequestInput(method, payload)
    const raw = protocol.encodeMessage({ type: 'request', protocolMajor: 1, requestId: '1', method, payload }, 'client')
    assert.equal(protocol.parseMessage(raw, 'client').method, method)
  }
})

test('context change notification survives the host wire format', () => {
  const message = { type: 'event', protocolMajor: 1, event: 'context.changed', payload: null }
  assert.deepEqual(protocol.parseMessage(protocol.encodeMessage(message, 'host'), 'host'), message)
})

test('lifecycle.prepareShow event survives the host wire format and rejects invalid payloads', () => {
  const valid = {
    type: 'event',
    protocolMajor: 1,
    event: 'lifecycle.prepareShow',
    payload: { prepareId: 'prep-1', featureId: 'clipboard', generation: 2, entryCount: 3 },
  }
  assert.deepEqual(protocol.parseMessage(protocol.encodeMessage(valid, 'host'), 'host'), valid)
  for (const badPayload of [
    { prepareId: '', featureId: 'clipboard', generation: 1, entryCount: 1 },
    { prepareId: 'p', featureId: 'clipboard', generation: 0, entryCount: 1 },
    { prepareId: 'p', featureId: 'clipboard', generation: 1, entryCount: 0 },
    { prepareId: 'p', featureId: 'clipboard', generation: 1, entryCount: 1, extra: true },
  ]) {
    assert.throws(
      () => protocol.encodeMessage({ type: 'event', protocolMajor: 1, event: 'lifecycle.prepareShow', payload: badPayload }, 'host'),
      error => error.code === 'INVALID_REQUEST',
    )
  }
})

test('Bridge wire rejects noncanonical, malformed and non-JSON values without invoking accessors', () => {
  assert.ok(protocol)
  for (const raw of ['{"type":"cancel","protocolMajor":1,"requestId":"1","extra":true}',
    '{"type":"cancel","protocolMajor":1,"requestId":"1","requestId":"2"}',
    '{ "type":"hello","protocolMajor":1}', '{"type":"request","protocolMajor":1,"requestId":"1","method":"bad-method","payload":null}']) {
    assert.throws(() => protocol.parseMessage(raw, 'client'), error => error.code === 'INVALID_REQUEST')
  }
  let invoked = false
  const accessor = Object.defineProperty({}, 'hidden', { enumerable: true, get() { invoked = true; return 1 } })
  for (const payload of [accessor, new Date(), new Map(), [undefined], [, 1], '\ud800', { constructor: 1 }, Infinity]) {
    assert.throws(() => protocol.encodeMessage({ type: 'request', protocolMajor: 1, requestId: '1', method: 'bridge.ping', payload }, 'client'))
  }
  assert.equal(invoked, false)
})

test('raw UTF-8 gate rejects large bodies before parsing and bounds scalar/depth validation', () => {
  assert.ok(protocol)
  assert.equal(protocol.measureUtf8('中😀'), 7)
  assert.throws(() => protocol.decodeRaw('x'.repeat(protocol.ENVELOPE_BYTES + 1)), error => error.code === 'LIMIT_EXCEEDED')
  assert.throws(() => protocol.parseMessage('{"type":"cancel","protocolMajor":1,"requestId":"9007199254740992"}', 'client'))
  let payload = null
  for (let n = 0; n < 17; n++) payload = [payload]
  assert.throws(() => protocol.encodeMessage({ type: 'request', protocolMajor: 1, requestId: '1', method: 'bridge.ping', payload }, 'client'))
})

test('request and response exact UTF-8 envelope bounds pass while +1 is rejected before JSON.parse', () => {
  const parse = JSON.parse
  let parses = 0
  for (const [prefix, suffix, direction] of [
    ['{"type":"request","protocolMajor":1,"requestId":"1","method":"bridge.ping","payload":"', '"}', 'client'],
    ['{"type":"response","protocolMajor":1,"requestId":"1","ok":true,"result":"', '"}', 'host'],
  ]) {
    const raw = prefix + 'x'.repeat(protocol.ENVELOPE_BYTES - prefix.length - suffix.length) + suffix
    assert.equal(protocol.measureUtf8(raw), protocol.ENVELOPE_BYTES)
    assert.equal(protocol.encodeMessage(protocol.parseMessage(raw, direction), direction), raw)
    const tooLarge = prefix + 'x'.repeat(protocol.ENVELOPE_BYTES + 1 - prefix.length - suffix.length) + suffix
    try {
      JSON.parse = (...args) => { parses++; return parse(...args) }
      assert.throws(() => protocol.decodeRaw(tooLarge), error => error.code === 'LIMIT_EXCEEDED')
      assert.equal(parses, 0)
    } finally { JSON.parse = parse }
  }
  assert.equal(protocol.parseMessage('{"type":"cancel","protocolMajor":1,"requestId":"9007199254740991"}', 'client').requestId, '9007199254740991')
})
