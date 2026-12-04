import test from 'node:test'
import assert from 'node:assert/strict'
import { createBridgeConnection } from '../web/bridge-client.mjs'

function connection(capabilityNamespaces = ['ai', 'clipboard']) {
  const calls = []
  const facade = { capabilityNamespaces, getReady: async () => ({ accepted: true }), onClose: () => () => {},
    submit: (method, payload) => { calls.push({ method, payload }); return { response: Promise.resolve({ ok: true,
      result: method === 'context.current' ? { type: 'text', source: 'launcher-input', text: '中文 exact' }
        : method === 'config.get' ? { label: 'hello' } : method === 'ai.complete' ? { text: 'answer' } : method === 'storage.get' ? { saved: true } : method === 'storage.list' ? ['note-a']
          : method === 'system.getDisplays' ? [{ id: 'display-1', label: '主显示器', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1, rotation: 0, primary: true }]
            : method === 'system.captureScreen' ? 'data:image/png;base64,iVBORw0KGgo=' : null }), cancel: () => {} } } }
  return { client: createBridgeConnection(facade), calls }
}
test('system notification SDK sends validated title and body', async () => {
  const { client, calls } = connection(['system']); const api = client.publicClient; await api.ready
  assert.equal(await api.system.notify('标题', '内容'), undefined)
  assert.deepEqual(calls, [{ method: 'system.notify', payload: { title: '标题', body: '内容' } }])
  await assert.rejects(() => api.system.notify(' ', '内容'))
  client.dispose()
})
test('system paste SDK sends validated text, image, files and clipboard', async () => {
  const { client, calls } = connection(['system']); const api = client.publicClient; await api.ready
  assert.equal(await api.system.pasteText('测试文字'), undefined)
  assert.equal(await api.system.pasteImage('data:image/png;base64,iVBORw0KGgo='), undefined)
  assert.equal(await api.system.pasteFiles(['D:\\a.png']), undefined)
  assert.equal(await api.system.pasteClipboard(), undefined)
  assert.deepEqual(calls, [
    { method: 'system.pasteText', payload: { text: '测试文字' } },
    { method: 'system.pasteImage', payload: { dataUrl: 'data:image/png;base64,iVBORw0KGgo=' } },
    { method: 'system.pasteFiles', payload: { paths: ['D:\\a.png'] } },
    { method: 'system.pasteClipboard', payload: null },
  ])
  await assert.rejects(() => api.system.pasteText(''))
  await assert.rejects(() => api.system.pasteText('x\0y'))
  await assert.rejects(() => api.system.pasteImage('not-a-data-url'))
  await assert.rejects(() => api.system.pasteFiles([]))
  client.dispose()
})
test('system screen SDK lists displays and returns a PNG capture', async () => {
  const { client, calls } = connection(['system']); const api = client.publicClient; await api.ready
  assert.deepEqual(await api.system.getDisplays(), [{ id: 'display-1', label: '主显示器', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1, rotation: 0, primary: true }])
  assert.equal(await api.system.captureScreen({ displayId: 'display-1' }), 'data:image/png;base64,iVBORw0KGgo=')
  assert.deepEqual(calls, [
    { method: 'system.getDisplays', payload: null },
    { method: 'system.captureScreen', payload: { displayId: 'display-1' } },
  ])
  await assert.rejects(() => api.system.captureScreen({ displayId: 'bad id' }))
  client.dispose()
})
test('public SDK exposes the five typed families; optional privileged namespaces reflect Host-provided availability', async () => {
  const { client, calls } = connection(); const api = client.publicClient; await api.ready
  assert.deepEqual(Object.keys(api).sort(), ['ai', 'clipboard', 'config', 'context', 'host', 'lifecycle', 'onClose', 'ready', 'results', 'shortcuts', 'storage', 'subInput', 'tasks'])
  assert.equal(api.request, undefined); assert.equal(api.external, undefined)
  const context = await api.context.current(); assert.equal(context.text, '中文 exact'); assert.equal(Object.isFrozen(context), true)
  assert.deepEqual(await api.config.get(), { label: 'hello' })
  assert.equal(await api.config.set('label', 'saved'), undefined)
  assert.deepEqual(await api.storage.get('note'), { saved: true })
  assert.deepEqual(await api.storage.list('note'), ['note-a'])
  assert.equal(await api.storage.set('note', { saved: true }), undefined)
  assert.equal(await api.storage.delete('note'), undefined)
  assert.deepEqual(await api.ai.complete({ prompt: 'hello' }), { text: 'answer' })
  assert.equal(await api.clipboard.writeText('safe'), undefined)
  assert.deepEqual(calls.map(c => c.method), ['context.current', 'config.get', 'config.set', 'storage.get', 'storage.list', 'storage.set', 'storage.delete', 'ai.complete', 'clipboard.write'])
  const denied = connection([]); assert.equal(denied.client.publicClient.ai, undefined); assert.equal(denied.client.publicClient.clipboard, undefined)
  client.dispose(); denied.client.dispose()
})
test('SDK closed schemas reject authority/provider fields, path keys, non-JSON, and byte excess before transport', async () => {
  const { client, calls } = connection(); const api = client.publicClient; await api.ready
  for (const run of [
    () => api.config.set('../other-plugin', 'forged'),
    () => api.config.set('label', { arbitrary: 'JSON' }),
    () => api.config.set('label', NaN),
    () => api.ai.complete({ prompt: 'safe', providerId: 'forged' }),
    () => api.ai.complete({ prompt: 'x'.repeat(32769) }),
    () => api.storage.get('../another-plugin'),
    () => api.storage.set('note', { __proto__: { forged: true } }),
    () => api.storage.set('note', 'x'.repeat(524288)),
    () => api.clipboard.writeText('x'.repeat(65537)),
  ]) await assert.rejects(run)
  assert.equal(calls.length, 0); client.dispose()
})
test('typed capability cancellation before readiness emits no request', async () => {
  const { client, calls } = connection(); const controller = new AbortController(); controller.abort()
  await assert.rejects(() => client.publicClient.ai.complete({ prompt: 'safe' }, { signal: controller.signal }), e => e.code === 'CANCELLED')
  assert.equal(calls.length, 0); client.dispose()
})

test('declared window capability exposes managed business windows and typed messaging', async () => {
  const calls = []
  const events = new Map()
  const facade = { capabilityNamespaces: ['windows'], windowId: 'main', getReady: async () => ({ accepted: true }), onClose: () => () => {},
    onEvent: (name, listener) => { events.set(name, listener); return () => events.delete(name) },
    submit: (method, payload) => { calls.push({ method, payload }); return { response: Promise.resolve({ ok: true, result: method === 'window.create' ? { id: 'child-1' } : null }), cancel() {} } } }
  const { publicClient: api, dispose } = createBridgeConnection(facade)
  await api.ready
  assert.equal(api.windows.currentId, 'main')
  const child = await api.windows.create({ title: 'Preview', width: 640, height: 480 })
  const floating = await api.windows.create({
    chrome: 'frameless',
    width: 360,
    minWidth: 320,
    maxWidth: 600,
    focusable: false,
    alwaysOnTop: true,
    detached: true,
    showInactive: true,
    dock: 'right',
  })
  assert.equal(floating.id, 'child-1')
  await api.windows.show(child.id)
  await api.windows.setBounds(child.id, { x: 20, y: 30, width: 640, height: 480 })
  await api.windows.setAlwaysOnTop(child.id, true)
  await api.windows.postMessage(child.id, { type: 'ping' })
  const messages = []; const closed = []
  api.windows.onMessage(message => messages.push(message))
  api.windows.onClosed(id => closed.push(id))
  events.get('window.message')({ from: 'child-1', data: { type: 'pong' } })
  events.get('window.closed')({ id: 'child-1' })
  assert.deepEqual(messages, [{ from: 'child-1', data: { type: 'pong' } }])
  assert.deepEqual(closed, ['child-1'])
  assert.deepEqual(calls, [
    { method: 'window.create', payload: { title: 'Preview', width: 640, height: 480 } },
    {
      method: 'window.create',
      payload: {
        chrome: 'frameless',
        width: 360,
        minWidth: 320,
        maxWidth: 600,
        focusable: false,
        alwaysOnTop: true,
        detached: true,
        showInactive: true,
        dock: 'right',
      },
    },
    { method: 'window.show', payload: { id: 'child-1' } },
    { method: 'window.setBounds', payload: { id: 'child-1', x: 20, y: 30, width: 640, height: 480 } },
    { method: 'window.setAlwaysOnTop', payload: { id: 'child-1', enabled: true } },
    { method: 'window.postMessage', payload: { targetId: 'child-1', data: { type: 'ping' } } },
  ])
  dispose()
})

test('window capability payload validation rejects invalid geometry and forbidden receiver ids', async () => {
  const { client, calls } = connection(['windows'])
  const api = client.publicClient
  await api.ready
  for (const run of [
    () => api.windows.create({ width: -1 }),
    () => api.windows.create({ title: 'x'.repeat(241) }),
    () => api.windows.create({ minWidth: 500, maxWidth: 400 }),
    () => api.windows.create({ minHeight: 500, maxHeight: 400 }),
    () => api.windows.create({ x: 40000 }),
    () => api.windows.create({ focusable: 'false' }),
    () => api.windows.create({ dock: 'left' }),
    () => api.windows.show('__proto__'),
    () => api.windows.setBounds('child', { x: 0, y: 0, width: 0, height: 200 }),
    () => api.windows.postMessage('child', { callback() {} }),
  ]) await assert.rejects(run)
  assert.equal(calls.length, 0)
  client.dispose()
})

test('paste methods support optional wait and fire-and-forget modes and reject invalid modes', async () => {
  const { client, calls } = connection(['system'])
  const api = client.publicClient
  await api.ready
  await api.system.pasteText('hello', { mode: 'fire-and-forget' })
  await api.system.pasteFiles(['D:\\demo.txt'], { mode: 'fire-and-forget' })
  await api.system.pasteClipboard({ mode: 'wait' })
  await api.system.pasteClipboard()
  assert.deepEqual(calls, [
    { method: 'system.pasteText', payload: { text: 'hello', mode: 'fire-and-forget' } },
    { method: 'system.pasteFiles', payload: { paths: ['D:\\demo.txt'], mode: 'fire-and-forget' } },
    { method: 'system.pasteClipboard', payload: { mode: 'wait' } },
    { method: 'system.pasteClipboard', payload: null },
  ])
  await assert.rejects(() => api.system.pasteText('hello', { mode: 'confirm' }))
  await assert.rejects(() => api.system.pasteClipboard({ mode: 'instant' }))
  client.dispose()
})

test('clipboard history, image read, onChange ref-counted subscribe, and context.activeWindow work end-to-end', async () => {
  const calls = []
  const events = new Map()
  const facade = {
    capabilityNamespaces: ['clipboard'],
    getReady: async () => ({ accepted: true }),
    onClose: () => () => {},
    onEvent: (event, listener) => { events.set(event, listener); return () => events.delete(event) },
    submit: (method, payload) => {
      calls.push({ method, payload })
      const result = method === 'clipboard.history'
        ? {
            entries: [{ seq: 2, kind: 'text', capturedAt: 1700000000000, sourceApp: 'Code.exe', text: 'hello' }],
            hasMore: false,
            latestSeq: 2,
          }
        : method === 'clipboard.readHistoryImage'
          ? 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='
          : method === 'context.activeWindow'
            ? {
                processName: 'Code.exe',
                className: 'Chrome_WidgetWin_1',
                title: 'index.ts',
                pid: 4242,
                rect: { x: 10, y: 20, width: 1280, height: 800 },
              }
            : null
      return { response: Promise.resolve({ ok: true, result }), cancel: () => {} }
    },
  }
  const client = createBridgeConnection(facade)
  const api = client.publicClient
  await api.ready

  const page = await api.clipboard.history({ limit: 10, types: ['text'] })
  assert.equal(page.latestSeq, 2)
  assert.equal(page.entries[0].text, 'hello')
  const img = await api.clipboard.readHistoryImage(2, { thumbnail: true })
  assert.match(img, /^data:image\/png;base64,/)
  const active = await api.context.activeWindow()
  assert.equal(active.processName, 'Code.exe')
  assert.equal(Object.isFrozen(active), true)

  const received = []
  const off1 = api.clipboard.onChange(entry => received.push(['a', entry.seq]))
  const off2 = api.clipboard.onChange(entry => received.push(['b', entry.seq]))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.filter(c => c.method === 'clipboard.subscribe').length, 1)

  events.get('clipboard.changed')({ seq: 3, kind: 'text', capturedAt: 1700000000100, text: 'live' })
  assert.deepEqual(received, [['a', 3], ['b', 3]])

  off1()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.filter(c => c.method === 'clipboard.unsubscribe').length, 0)
  off2()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.filter(c => c.method === 'clipboard.unsubscribe').length, 1)

  // 同步注册后立即退订不应发送无意义的 subscribe / unsubscribe 往返
  const beforeSyncRace = calls.length
  const offImmediate = api.clipboard.onChange(() => {})
  offImmediate()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.length, beforeSyncRace)
  client.dispose()
})

test('Phase 2 native input simulation, pixel color, file drag, and host control APIs validate payloads and results', async () => {
  const calls = []
  const facade = {
    capabilityNamespaces: ['system', 'files'],
    getReady: async () => ({ accepted: true }),
    onClose: () => () => {},
    onEvent: () => () => {},
    submit: (method, payload) => {
      calls.push({ method, payload })
      const result = method === 'system.getCursorPoint'
        ? { x: 320, y: 240 }
        : method === 'system.getPixelColor'
          ? { hex: '#1A2B3C', r: 26, g: 43, b: 60, x: 320, y: 240 }
          : method === 'host.info'
            ? { appName: 'WebTools', appVersion: '0.1.0', protocolMajor: 1, platform: 'win32', arch: 'x64', supportedCapabilities: ['system.input.simulate', 'system.file.drag', 'plugin.navigation'], isDarkColors: true }
            : null
      return { response: Promise.resolve({ ok: true, result }), cancel: () => {} }
    },
  }
  const client = createBridgeConnection(facade)
  const api = client.publicClient
  await api.ready

  await api.system.keyboardTap('c', ['ctrl'])
  await api.system.typeText('Hello 世界\n')
  await api.system.mouseMove(320, 240)
  await api.system.mouseClick({ button: 'left' })
  await api.system.mouseClick({ button: 'right', double: true })
  await api.system.mouseClick()
  const pt = await api.system.getCursorPoint()
  assert.deepEqual(pt, { x: 320, y: 240 })
  assert.equal(Object.isFrozen(pt), true)
  const px = await api.system.getPixelColor(320, 240)
  assert.deepEqual(px, { hex: '#1A2B3C', r: 26, g: 43, b: 60, x: 320, y: 240 })
  assert.equal(Object.isFrozen(px), true)
  await api.files.startDrag({ files: ['D:\\demo.png'] })
  await api.files.startDrag({ files: ['D:\\demo.png'], icon: 'DATA:image/png;base64,AAAA' })
  const info = await api.host.info()
  assert.equal(info.appName, 'WebTools')
  assert.equal(info.isDarkColors, true)
  assert.equal(Object.isFrozen(info.supportedCapabilities), true)
  await api.host.hideWindow()
  await api.host.returnToLauncher()
  await api.host.redirect({ pluginId: 'dev.webtools.ocr', featureId: 'scan-image', context: { type: 'files', paths: ['D:\\demo.png'] } })
  // 长度在 65–128 之间的合法 Manifest v3 pluginId 必须放行
  await api.host.redirect({ pluginId: `org.example.${'a'.repeat(68)}`, featureId: 'scan-image' })

  // 危险快捷键、超长文本、越界坐标与非法拖出路径均在客户端契约层拦截
  const callsBeforeBad = calls.length
  for (const run of [
    () => api.system.keyboardTap('delete', ['ctrl', 'alt']),
    () => api.system.keyboardTap('l', ['meta']),
    () => api.system.keyboardTap('r', ['meta']),
    () => api.system.mouseClick('left'),
    () => api.system.keyboardTap('x', ['meta']),
    () => api.system.keyboardTap('f4', ['alt']),
    () => api.system.keyboardTap('f13'),
    () => api.system.typeText('a'.repeat(4097)),
    () => api.system.typeText('bad\u0000text'),
    () => api.system.mouseMove(40000, 0),
    () => api.system.getPixelColor(0, -40000),
    () => api.files.startDrag({ files: [] }),
    () => api.files.startDrag({ files: ['relative.txt'] }),
    () => api.files.startDrag({ files: ['\\\\server\\share\\x'] }),
    () => api.files.startDrag({ files: ['C:\\a:b'] }),
    () => api.files.startDrag({ files: ['C:\\a\\..\\b'] }),
    () => api.files.startDrag({ files: ['C:\\demo.png'], icon: 'C:\\x.png' }),
    () => api.host.redirect({ pluginId: '../evil', featureId: 'x' }),
    () => api.host.redirect({ pluginId: 'dev_bad', featureId: 'scan-image' }),
    () => api.host.redirect({ pluginId: 'ab', featureId: 'scan-image' }),
    () => api.host.redirect({ pluginId: 'a'.repeat(129), featureId: 'scan-image' }),
    () => api.host.redirect({ pluginId: 'prototype', featureId: 'scan-image' }),
  ]) {
    await assert.rejects(run)
  }
  assert.equal(calls.length, callsBeforeBad)
  client.dispose()
})

test('external.open namespace validates http/https only and rejects javascript/file protocols (#1)', async () => {
  const calls = []
  const facade = {
    capabilityNamespaces: ['external'],
    getReady: async () => ({ accepted: true }),
    onClose: () => () => {},
    submit: (method, payload) => {
      calls.push({ method, payload })
      return { response: Promise.resolve({ ok: true, result: null }), cancel() {} }
    },
  }
  const client = createBridgeConnection(facade)
  const api = client.publicClient
  try {
    await api.ready
    assert.equal(await api.external.open('https://example.com'), undefined)
    assert.deepEqual(calls, [{ method: 'external.open', payload: { url: 'https://example.com' } }])

    const beforeBad = calls.length
    for (const badUrl of [
      'javascript:alert(1)',
      'file:///C:/Windows/win.ini',
      'data:text/html,<h1>hi</h1>',
      'https://user:pass@example.com',
    ]) {
      await assert.rejects(() => api.external.open(badUrl), error => error.code === 'INVALID_REQUEST')
    }
    assert.equal(calls.length, beforeBad)
  } finally {
    client.dispose()
  }
})

test('files.select supports open/save modes and files.showInFolder shares safe local path validation (#2, #3a)', async () => {
  const calls = []
  let nextSelectResult = ['D:\\picked.txt']
  const facade = {
    capabilityNamespaces: ['files'],
    getReady: async () => ({ accepted: true }),
    onClose: () => () => {},
    submit: (method, payload) => {
      calls.push({ method, payload })
      if (method === 'files.select') {
        return { response: Promise.resolve({ ok: true, result: nextSelectResult }), cancel() {} }
      }
      return { response: Promise.resolve({ ok: true, result: null }), cancel() {} }
    },
  }
  const client = createBridgeConnection(facade)
  const api = client.publicClient
  try {
    await api.ready
    assert.deepEqual(
      await api.files.select({ mode: 'open', kind: 'file', multiple: true, title: 'Select', filters: [{ name: 'Text', extensions: ['txt'] }] }),
      ['D:\\picked.txt'],
    )
    nextSelectResult = 'D:\\saved.json'
    assert.equal(
      await api.files.select({ mode: 'save', defaultPath: 'output.json', title: 'Save JSON', filters: [{ name: 'JSON', extensions: ['json'] }] }),
      'D:\\saved.json',
    )
    nextSelectResult = null
    assert.equal(await api.files.select({ mode: 'save' }), null)

    assert.equal(await api.files.showInFolder('D:\\demo\\item.txt'), undefined)

    const beforeBad = calls.length
    for (const badCall of [
      () => api.files.select({ mode: 'invalid' }),
      () => api.files.select({ mode: 'save', defaultPath: '..\\escape.txt' }),
      () => api.files.select({ mode: 'save', filters: [{ name: 'Bad', extensions: ['../exe'] }] }),
      () => api.files.showInFolder('\\\\server\\share\\a.txt'),
      () => api.files.showInFolder('C:\\a.txt:ads'),
      () => api.files.showInFolder('C:\\dir\\..\\secret.txt'),
      () => api.files.openPath('\\\\server\\share\\a.txt'),
    ]) {
      await assert.rejects(badCall, error => error.code === 'INVALID_REQUEST')
    }
    assert.equal(calls.length, beforeBad)
  } finally {
    client.dispose()
  }
})

test('files.trash, files.getIcon, and storage.secrets validate payloads and results (#3b, #4, #5)', async () => {
  const { readFile } = await import('node:fs/promises')
  const { CAPABILITIES_V3 } = await import('../runtime-v3/manifest-v3.mjs')
  const schemaV3 = JSON.parse(await readFile(new URL('../manifest.schema.v3.json', import.meta.url), 'utf8'))
  assert.equal(CAPABILITIES_V3.length, 26)
  assert.deepEqual([...CAPABILITIES_V3].sort(), [...schemaV3.$defs.capability.enum].sort())

  const calls = []
  let nextIcon = { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==' }
  const secrets = new Map()
  const facade = {
    capabilityNamespaces: ['files'],
    getReady: async () => ({ accepted: true }),
    onClose: () => () => {},
    submit: (method, payload) => {
      calls.push({ method, payload })
      if (method === 'files.getIcon') return { response: Promise.resolve({ ok: true, result: nextIcon }), cancel() {} }
      if (method === 'storage.secrets.set') { secrets.set(payload.key, payload.value); return { response: Promise.resolve({ ok: true, result: null }), cancel() {} } }
      if (method === 'storage.secrets.get') return { response: Promise.resolve({ ok: true, result: secrets.get(payload.key) ?? null }), cancel() {} }
      if (method === 'storage.secrets.delete') { secrets.delete(payload.key); return { response: Promise.resolve({ ok: true, result: null }), cancel() {} } }
      if (method === 'storage.secrets.list') return { response: Promise.resolve({ ok: true, result: [...secrets.keys()].sort() }), cancel() {} }
      return { response: Promise.resolve({ ok: true, result: null }), cancel() {} }
    },
  }
  const client = createBridgeConnection(facade)
  const api = client.publicClient
  try {
    await api.ready
    assert.equal(await api.files.trash('D:\\demo\\old.txt'), undefined)
    const icon = await api.files.getIcon('D:\\demo\\app.exe')
    assert.equal(icon?.dataUrl, nextIcon.dataUrl)
    assert.equal(Object.isFrozen(icon), true)
    nextIcon = null
    assert.equal(await api.files.getIcon('D:\\demo\\missing.exe'), null)

    await api.storage.secrets.set('api.token_1-a', 'secret-value')
    assert.equal(await api.storage.secrets.get('api.token_1-a'), 'secret-value')
    assert.deepEqual(await api.storage.secrets.list(), ['api.token_1-a'])
    await api.storage.secrets.delete('api.token_1-a')
    assert.equal(await api.storage.secrets.get('api.token_1-a'), null)

    const beforeBad = calls.length
    for (const badCall of [
      () => api.files.trash('C:\\'),
      () => api.files.trash('\\\\server\\share\\a.txt'),
      () => api.files.trash('C:\\a.txt:ads'),
      () => api.files.trash('C:\\dir\\..\\secret.txt'),
      () => api.files.getIcon('\\\\server\\share\\a.exe'),
      () => api.storage.secrets.set('ab', 'too-short-key'),
      () => api.storage.secrets.set('UPPER_KEY', 'uppercase-not-allowed'),
      () => api.storage.secrets.set('bad\nkey', 'control-char'),
      () => api.storage.secrets.set('__proto__', 'forbidden'),
      () => api.storage.secrets.set('valid.key', 12345),
    ]) {
      await assert.rejects(badCall, error => error.code === 'INVALID_REQUEST')
    }
    await assert.rejects(() => api.storage.secrets.set('valid.key', 'a'.repeat(4097)), error => error.code === 'LIMIT_EXCEEDED')
    assert.equal(calls.length, beforeBad)
  } finally {
    client.dispose()
  }
})

test('host.info.isDarkColors, files.getKnownPath, ai.stream/models, and context folder/url validate payloads and events (#6, #7, #8)', async () => {
  const calls = []
  const events = new Map()
  const facade = {
    capabilityNamespaces: ['ai', 'files'],
    getReady: async () => ({ accepted: true }),
    onClose: () => () => {},
    onEvent: (event, listener) => { events.set(event, listener); return () => events.delete(event) },
    submit: (method, payload) => {
      calls.push({ method, payload })
      if (method === 'files.getKnownPath') {
        return { response: Promise.resolve({ ok: true, result: `C:\\Users\\demo\\${payload.name}` }), cancel() {} }
      }
      if (method === 'ai.models') {
        return { response: Promise.resolve({ ok: true, result: [{ id: 'gpt-4o-mini', providerId: 'openai', providerName: 'OpenAI', configured: true }] }), cancel() {} }
      }
      if (method === 'ai.stream') {
        const send = events.get('ai.stream')
        queueMicrotask(() => {
          send?.({ streamId: payload.streamId, delta: 'Hello ' })
          send?.({ streamId: payload.streamId, delta: 'world' })
          send?.({ streamId: payload.streamId, done: true })
        })
        return { response: Promise.resolve({ ok: true, result: { text: 'Hello world' } }), cancel() {} }
      }
      if (method === 'context.currentFolder') return { response: Promise.resolve({ ok: true, result: 'D:\\Projects\\WebTools' }), cancel() {} }
      if (method === 'context.currentBrowserUrl') return { response: Promise.resolve({ ok: true, result: 'https://example.com/docs' }), cancel() {} }
      return { response: Promise.resolve({ ok: true, result: null }), cancel() {} }
    },
  }
  const client = createBridgeConnection(facade)
  const api = client.publicClient
  try {
    await api.ready
    for (const name of ['desktop', 'downloads', 'documents', 'pictures', 'music', 'videos', 'temp']) {
      assert.equal(await api.files.getKnownPath(name), `C:\\Users\\demo\\${name}`)
    }
    const models = await api.ai.models()
    assert.equal(models[0].id, 'gpt-4o-mini')
    const chunks = []
    const res = await api.ai.stream({ prompt: 'hi' }, chunk => chunks.push(chunk))
    assert.equal(res.text, 'Hello world')
    assert.deepEqual(chunks, [{ delta: 'Hello ' }, { delta: 'world' }, { done: true }])
    assert.equal(await api.context.currentFolder(), 'D:\\Projects\\WebTools')
    assert.equal(await api.context.currentBrowserUrl(), 'https://example.com/docs')

    const beforeBad = calls.length
    for (const badCall of [
      () => api.files.getKnownPath('userData'),
      () => api.files.getKnownPath('appData'),
      () => api.files.getKnownPath('exe'),
      () => api.files.getKnownPath('home'),
      () => api.ai.stream({ prompt: '' }, () => {}),
    ]) {
      await assert.rejects(badCall, error => error.code === 'INVALID_REQUEST')
    }
    assert.equal(calls.length, beforeBad)
  } finally {
    client.dispose()
  }
})
