import test from 'node:test'
import assert from 'node:assert/strict'
import { parseManifestV3, ManifestV3ValidationError } from './manifest-v3.mjs'

const base = overrides => ({
  manifestVersion: 3,
  id: 'org.example.runtime',
  name: 'Runtime Example',
  description: 'Runtime fixture',
  author: { name: 'WebTools' },
  version: '1.0.0',
  api: { apiMajor: 1, minHostVersion: '0.1.0' },
  type: 'plugin',
  requestedCapabilities: [],
  runtime: { kind: 'web' },
  compatibility: { platforms: ['win32'], architectures: ['x64'] },
  features: [{ id: 'home', title: 'Home', entry: { kind: 'web-bundle', document: 'web/index.html' }, requiredCapabilities: [] }],
  runtimeFiles: [{ path: 'web/index.html', role: 'web', mediaType: 'text/html' }],
  dependencies: [],
  package: { format: 'wtplugin', packageVersion: 1 },
  ...overrides,
})

const parse = value => parseManifestV3(Buffer.from(JSON.stringify(value)), '0.1.0', { platform: 'win32', architecture: 'x64', nodeAbi: '137' })

test('window blurBehavior defaults to temporary-hide and only accepts the two window policies', () => {
  const withPresentation = presentation => base({ features: [{ ...base().features[0], ...(presentation ? { presentation } : {}) }] })
  assert.equal(parse(withPresentation()).manifest.features[0].presentation.blurBehavior, 'temporary-hide')
  for (const blurBehavior of ['temporary-hide', 'background']) {
    assert.equal(parse(withPresentation({ type: 'window', blurBehavior })).manifest.features[0].presentation.blurBehavior, blurBehavior)
  }
  for (const presentation of [{ type: 'window', blurBehavior: 'close' }, { type: 'window', blurBehavior: null }, { type: 'command', blurBehavior: 'background' }]) {
    assert.throws(() => parse(withPresentation(presentation)), ManifestV3ValidationError)
  }
})

test('Manifest v3 normalizes a standard web plugin and keeps the closed immutable contract', () => {
  const parsed = parse(base())
  assert.equal(parsed.manifest.manifestVersion, 3)
  assert.equal(parsed.manifest.runtime.kind, 'web')
  assert.equal(parsed.manifest.compatibility.platforms[0], 'win32')
  assert.equal(parsed.manifest.features[0].entry.document, 'web/index.html')
  assert.equal(Object.isFrozen(parsed.manifest), true)
  assert.equal(Object.isFrozen(parsed.manifest.runtimeFiles), true)
  assert.equal('network' in parsed.manifest, false)
  assert.equal('executionRequirements' in parsed.manifest.features[0], false)
})

test('Manifest v3 accepts declared Node preload, npm inventory, native addon and helper resources', () => {
  const value = base({
    runtime: { kind: 'node', preload: 'runtime/preload.cjs' },
    compatibility: { platforms: ['win32'], architectures: ['x64'], nodeAbi: '137' },
    runtimeFiles: [
      { path: 'web/index.html', role: 'web', mediaType: 'text/html' },
      { path: 'runtime/preload.cjs', role: 'node-preload', mediaType: 'text/javascript' },
      { path: 'node_modules/@scope/pkg/package.json', role: 'dependency', mediaType: 'application/json', dependency: '@scope/pkg' },
      { path: 'node_modules/@scope/pkg/index.cjs', role: 'dependency', mediaType: 'text/javascript', dependency: '@scope/pkg' },
      { path: 'node_modules/@scope/pkg/build/Release/addon.node', role: 'native-addon', mediaType: 'application/octet-stream', dependency: '@scope/pkg' },
      { path: 'bin/helper.exe', role: 'helper', mediaType: 'application/octet-stream' },
      { path: 'bin/support.dll', role: 'library', mediaType: 'application/octet-stream' },
    ],
    dependencies: [{ name: '@scope/pkg', version: '2.3.4', files: ['node_modules/@scope/pkg/package.json', 'node_modules/@scope/pkg/index.cjs', 'node_modules/@scope/pkg/build/Release/addon.node'] }],
  })
  const parsed = parse(value)
  assert.equal(parsed.manifest.runtime.preload, 'runtime/preload.cjs')
  assert.ok(parsed.manifest.runtimeFiles.some(file => file.role === 'native-addon'))
  assert.ok(parsed.manifest.runtimeFiles.some(file => file.role === 'helper'))
  assert.equal(parsed.manifest.dependencies[0].name, '@scope/pkg')
})

test('Manifest v3 allows nested versions of the same npm package when they have distinct package roots', () => {
  const value = base({
    runtime: { kind: 'node', preload: 'runtime/preload.cjs' },
    compatibility: { platforms: ['win32'], architectures: ['x64'] },
    runtimeFiles: [
      { path: 'web/index.html', role: 'web', mediaType: 'text/html' },
      { path: 'runtime/preload.cjs', role: 'node-preload', mediaType: 'text/javascript' },
      { path: 'node_modules/pkg/package.json', role: 'dependency', mediaType: 'application/json', dependency: 'pkg' },
      { path: 'node_modules/pkg/index.cjs', role: 'dependency', mediaType: 'text/javascript', dependency: 'pkg' },
      { path: 'node_modules/parent/package.json', role: 'dependency', mediaType: 'application/json', dependency: 'parent' },
      { path: 'node_modules/parent/node_modules/pkg/package.json', role: 'dependency', mediaType: 'application/json', dependency: 'pkg' },
      { path: 'node_modules/parent/node_modules/pkg/index.cjs', role: 'dependency', mediaType: 'text/javascript', dependency: 'pkg' },
    ],
    dependencies: [
      { name: 'pkg', version: '1.0.0', files: ['node_modules/pkg/package.json', 'node_modules/pkg/index.cjs'] },
      { name: 'parent', version: '1.0.0', files: ['node_modules/parent/package.json'] },
      { name: 'pkg', version: '2.0.0', files: ['node_modules/parent/node_modules/pkg/package.json', 'node_modules/parent/node_modules/pkg/index.cjs'] },
    ],
  })
  assert.equal(parse(value).manifest.dependencies.filter(item => item.name === 'pkg').length, 2)
})

test('Manifest v3 rejects unknown legacy web restriction fields and malformed closed fields', () => {
  for (const value of [
    base({ network: { mode: 'none', domains: [] } }),
    base({ runtime: { kind: 'web', preload: 'runtime/preload.cjs' } }),
    base({ runtime: { kind: 'node', preload: '../preload.cjs' } }),
    base({ runtimeFiles: [...base().runtimeFiles, { path: 'web/index.html', role: 'web', mediaType: 'text/html' }] }),
    base({ compatibility: { platforms: ['linux'], architectures: ['x64'] } }),
    base({ package: { format: 'wtplugin', packageVersion: 1, extra: true } }),
    base({ dependencies: [{ name: 'pkg', version: 'latest', files: ['node_modules/pkg/index.js'] }], runtimeFiles: [...base().runtimeFiles, { path: 'node_modules/pkg/index.js', role: 'dependency', mediaType: 'text/javascript', dependency: 'pkg' }] }),
  ]) assert.throws(() => parse(value), ManifestV3ValidationError)
})

test('Manifest v3 reports stable error codes for malformed JSON, limits and invalid paths', () => {
  assert.throws(() => parseManifestV3(Buffer.from('{"manifestVersion":3,"manifestVersion":3}'), '0.1.0'), error => error.code === 'INVALID_MANIFEST')
  assert.throws(() => parseManifestV3(Buffer.alloc(257 * 1024), '0.1.0'), error => error.code === 'PACKAGE_LIMIT_EXCEEDED')
  const invalid = base({ runtimeFiles: [{ path: 'web/../../outside.html', role: 'web', mediaType: 'text/html' }] })
  assert.throws(() => parse(invalid), error => error.code === 'INVALID_PATH')
})

test('Manifest v3 supports declarative floating window presentation options and rejects invalid bounds', () => {
  const valid = base({
    features: [{
      id: 'quick-pad',
      title: 'Quick Pad',
      entry: { kind: 'web-bundle', document: 'web/index.html' },
      presentation: {
        type: 'window',
        windowStyle: 'floating',
        chrome: 'frameless',
        focusable: false,
        alwaysOnTop: true,
        dock: 'right',
        blurBehavior: 'background',
        defaultWidth: 360,
        minWidth: 300,
        maxWidth: 600,
        minHeight: 240,
        maxHeight: 900,
      },
    }],
  })
  const parsed = parse(valid).manifest.features[0].presentation
  assert.equal(parsed.windowStyle, 'floating')
  assert.equal(parsed.chrome, 'frameless')
  assert.equal(parsed.focusable, false)
  assert.equal(parsed.alwaysOnTop, true)
  assert.equal(parsed.dock, 'right')
  assert.equal(parsed.maxWidth, 600)

  for (const presentation of [
    { type: 'window', windowStyle: 'popup' },
    { type: 'window', chrome: 'native' },
    { type: 'window', dock: 'left' },
    { type: 'window', focusable: 'no' },
    { type: 'window', minWidth: 500, maxWidth: 400 },
    { type: 'window', minHeight: 500, maxHeight: 400 },
  ]) {
    assert.throws(() => parse(base({
      features: [{
        id: 'bad-pad',
        title: 'Bad Pad',
        entry: { kind: 'web-bundle', document: 'web/index.html' },
        presentation,
      }],
    })), ManifestV3ValidationError)
  }
})

test('Manifest v3 supports clipboard.history.read, 32-capability ceiling, and windowFilter validation', () => {
  const { manifest } = parse(base({
    requestedCapabilities: ['clipboard.history.read'],
    features: [{
      id: 'editor-tool',
      title: 'Editor Tool',
      entry: { kind: 'web-bundle', document: 'web/index.html' },
      requiredCapabilities: ['clipboard.history.read'],
      windowFilter: {
        processNames: ['Code.exe', 'notepad.exe'],
        classNames: ['Chrome_WidgetWin_1'],
      },
    }],
  }))
  assert.deepEqual(manifest.requestedCapabilities, ['clipboard.history.read'])
  assert.deepEqual(manifest.features[0].windowFilter, {
    processNames: ['Code.exe', 'notepad.exe'],
    classNames: ['Chrome_WidgetWin_1'],
  })

  for (const windowFilter of [
    {},
    { processNames: [] },
    { processNames: ['a.exe', 'A.EXE'] },
    { processNames: ['bad\n.exe'] },
    { processNames: ['bad\t.exe'] },
    { classNames: ['Bad\rClass'] },
    { unknownKey: ['x'] },
  ]) {
    assert.throws(() => parse(base({
      features: [{
        id: 'bad-filter',
        title: 'Bad Filter',
        entry: { kind: 'web-bundle', document: 'web/index.html' },
        windowFilter,
      }],
    })), ManifestV3ValidationError)
  }

  // windowStyle === 'floating' 未显式声明 blurBehavior 时默认 background；standard 仍默认 temporary-hide
  const { manifest: floatingDefault } = parse(base({
    features: [
      {
        id: 'float-hud',
        title: 'Float HUD',
        entry: { kind: 'web-bundle', document: 'web/index.html' },
        presentation: { type: 'window', windowStyle: 'floating' },
      },
      {
        id: 'std-win',
        title: 'Standard Window',
        entry: { kind: 'web-bundle', document: 'web/index.html' },
        presentation: { type: 'window', windowStyle: 'standard' },
      },
    ],
  }))
  assert.equal(floatingDefault.features[0].presentation.blurBehavior, 'background')
  assert.equal(floatingDefault.features[1].presentation.blurBehavior, 'temporary-hide')
})

test('Manifest v3 accepts Phase 2 single-purpose capabilities: system.input.simulate, system.file.drag, plugin.navigation', () => {
  const caps = ['system.input.simulate', 'system.file.drag', 'plugin.navigation', 'system.screen.capture', 'plugin.window.manage']
  const { manifest } = parse(base({
    requestedCapabilities: caps,
    features: [{
      id: 'desktop-ops',
      title: 'Desktop Ops',
      entry: { kind: 'web-bundle', document: 'web/index.html' },
      requiredCapabilities: caps,
    }],
  }))
  assert.deepEqual(manifest.requestedCapabilities, caps)
})

test('Manifest v3 rejects v1-only manager.page with INVALID_CAPABILITY and exports 23-item CAPABILITIES_V3', async () => {
  const { CAPABILITIES_V3 } = await import('./manifest-v3.mjs')
  assert.equal(CAPABILITIES_V3.length, 23)
  assert.equal(CAPABILITIES_V3.includes('manager.page'), false)
  assert.throws(
    () => parse(base({ requestedCapabilities: ['manager.page'] })),
    error => error instanceof ManifestV3ValidationError && error.code === 'INVALID_CAPABILITY',
  )
  assert.throws(
    () => parse(base({
      requestedCapabilities: [],
      features: [{
        id: 'legacy-page',
        title: 'Legacy Page',
        entry: { kind: 'web-bundle', document: 'web/index.html' },
        requiredCapabilities: ['manager.page'],
      }],
    })),
    error => error instanceof ManifestV3ValidationError && error.code === 'INVALID_CAPABILITY',
  )
})
