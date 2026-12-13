import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createDeterministicZipV3 as zip } from '../runtime-v3/zip-writer-v3.mjs'
import { LIMITS_V3, ManifestV3ValidationError } from '../runtime-v3/manifest-v3.mjs'
import { readIncomingManifestVersion, readManifestVersionV3, validatePackageV3, validatePackageV3ForRuntime } from '../runtime-v3/package-v3.mjs'

const html = 'index.html'
const manifest = {
  manifestVersion: 3, id: 'org.example.zip', name: 'ZIP', description: '', author: { name: 'Tests' }, version: '1.0.0',
  api: { apiMajor: 1, minHostVersion: '0.1.0' }, type: 'plugin', requestedCapabilities: [],
  runtime: { kind: 'web' }, compatibility: { platforms: ['win32'], architectures: ['x64'] },
  features: [{ id: 'home', title: 'Home', entry: { kind: 'web-bundle', document: html }, requiredCapabilities: [] }],
  runtimeFiles: [{ path: html, role: 'web', mediaType: 'text/html' }], dependencies: [],
  package: { format: 'wtplugin', packageVersion: 1 },
}
const entry = { name: 'manifest.json', data: JSON.stringify(manifest) }
function fixture(data = '<p/>') { return zip([entry, { name: html, data }]) }
function offsets(b) {
  const end = b.length - 22
  const cd = b.readUInt32LE(end + 16)
  return { end, cd, local: b.readUInt32LE(cd + 42) }
}
async function rejects(bytes, code = 'UNSAFE_ARCHIVE') {
  for (const validate of [validatePackageV3, validatePackageV3ForRuntime]) {
    await assert.rejects(validate(bytes, '0.1.0'), e => e instanceof ManifestV3ValidationError && e.code === code, code)
  }
}

test('Stored and Deflate preserve runtime bytes, expanded size and whole-archive hash', async () => {
  for (const [data, method] of [['<p/>', 0], ['<p>test</p>'.repeat(80), 8], ['', 0]]) {
    const bytes = fixture(data)
    assert.equal(bytes.readUInt16LE(offsets(bytes).cd + 10), method)
    const result = await validatePackageV3ForRuntime(bytes, '0.1.0')
    assert.equal(result.hash, createHash('sha256').update(bytes).digest('hex'))
    assert.equal(result.expandedSize, Buffer.byteLength(entry.data) + data.length)
    bytes.fill(0)
    assert.deepEqual(result.resources[0].bytes, Buffer.from(data))
  }
})

test('version probes retain v1/v2/v3 discovery with legacy ZIP comments', async () => {
  for (const manifestVersion of [1, 2, 3]) {
    const b = zip([{ name: entry.name, data: JSON.stringify({ manifestVersion }) }])
    b.writeUInt16LE(1, b.length - 2)
    const commented = Buffer.concat([b, Buffer.from('x')])
    assert.equal(await readManifestVersionV3(commented), manifestVersion)
    assert.equal(await readIncomingManifestVersion(commented), manifestVersion)
    await rejects(commented)
  }
})

test('EOCD and central directory reject truncation, trailing bytes, impossible counts and ZIP64', async () => {
  const b = fixture()
  const { end, cd } = offsets(b)
  await rejects(b.subarray(0, -1))
  await rejects(Buffer.concat([b, Buffer.of(0)]))
  for (const [offset, value] of [[end, 0], [end + 4, 1], [end + 6, 1], [end + 20, 1], [end + 12, 1],
    [end + 16, 0xffff], [cd, 0], [cd + 28, 0xffff], [cd + 30, 4], [cd + 32, 1], [cd + 34, 1]]) {
    const copy = Buffer.from(b)
    copy.writeUInt16LE(value, offset)
    await rejects(copy)
  }
  for (const count of [0, 1, 3, 0xffff, LIMITS_V3.entries + 1]) {
    const copy = Buffer.from(b)
    copy.writeUInt16LE(count, end + 8); copy.writeUInt16LE(count, end + 10)
    await rejects(copy, count === LIMITS_V3.entries + 1 ? 'PACKAGE_LIMIT_EXCEEDED' : 'UNSAFE_ARCHIVE')
  }
  for (const [offset, value] of [[end - 20, 0x07064b50], [cd + 42, cd], [cd + 42, 0xffffffff], [end + 12, 0xffffffff]]) {
    const copy = Buffer.from(b); copy.writeUInt32LE(value, offset)
    await rejects(copy)
  }
})

test('Local header must match central name, flags, version, method, CRC, sizes and zero extra length', async () => {
  for (const offset of [0, 4, 6, 8, 14, 18, 22, 26, 28, 30]) {
    const b = fixture()
    b[offset] ^= 1
    await rejects(b)
  }
  for (const [local, central, value] of [[4, 6, 45], [6, 8, 1], [6, 8, 8], [6, 8, 0x40], [8, 10, 9]]) {
    const b = fixture()
    b.writeUInt16LE(value, local); b.writeUInt16LE(value, offsets(b).cd + central)
    await rejects(b)
  }
  for (const attrs of [0xa1ff0000, 0x40000000, 0x89a40000, 0x400, 0x10, 0x48]) {
    const b = fixture(); b.writeUInt32LE(attrs, offsets(b).cd + 38)
    await rejects(b)
  }
})

test('CRC mismatch and malformed Deflate reject even with matching local and central fields', async () => {
  for (const data of ['abc', 'abc'.repeat(100)]) {
    const b = fixture(data)
    b.writeUInt32LE(1, 14); b.writeUInt32LE(1, offsets(b).cd + 16)
    await rejects(b)
  }
  const b = fixture('abc'.repeat(100))
  b[30 + html.length] = 0xff
  await rejects(b)
  for (const declared of [299, 301]) {
    const wrongSize = fixture('abc'.repeat(100))
    wrongSize.writeUInt32LE(declared, 22)
    wrongSize.writeUInt32LE(declared, offsets(wrongSize).cd + 24)
    await rejects(wrongSize)
  }
})

test('ZIP64 extra data, overlapping local data and unsafe path components are rejected', async () => {
  const b = fixture()
  const { cd } = offsets(b)
  const split = cd + 46 + html.length
  const extra = Buffer.concat([b.subarray(0, split), Buffer.of(1, 0, 0, 0), b.subarray(split)])
  extra.writeUInt16LE(4, cd + 30)
  extra.writeUInt32LE(b.readUInt32LE(b.length - 10) + 4, extra.length - 10)
  await rejects(extra)
  for (const field of [18, 22]) b.writeUInt32LE(5, field)
  for (const field of [20, 24]) b.writeUInt32LE(5, cd + field)
  await rejects(b)
  await rejects(zip([entry, { name: '../index.html', data: '' }]))
})

test('invalid manifests, unsupported versions and missing resources retain their error codes', async () => {
  await rejects(zip([{ name: entry.name, data: '{' }]), 'INVALID_MANIFEST')
  await rejects(zip([{ name: entry.name, data: '{"manifestVersion":2}' }]), 'UNSUPPORTED_MANIFEST_VERSION')
  await rejects(zip([entry]), 'INVENTORY_MISMATCH')
})

test('inflation is capped even when both headers understate output and pass declared ratio checks', async () => {
  const b = zip([{ name: entry.name, data: Buffer.alloc(LIMITS_V3.manifest + 4096) }])
  await rejects(b, 'PACKAGE_LIMIT_EXCEEDED')
  b.writeUInt32LE(128, 22); b.writeUInt32LE(128, offsets(b).cd + 24)
  await rejects(b, 'PACKAGE_LIMIT_EXCEEDED')
  await rejects(fixture(Buffer.alloc(100_000)), 'PACKAGE_LIMIT_EXCEEDED')
})

test('names reject invalid UTF-8, non-ASCII without EFS, normalization and case-folded parent collisions', async () => {
  for (const flags of [0, 0x800]) {
    const b = fixture()
    const { cd } = offsets(b)
    b.writeUInt16LE(flags, 6); b.writeUInt16LE(flags, cd + 8)
    b[30] = b[cd + 46] = 0xff
    await rejects(b)
  }
  for (const name of ['e\u0301', 'a/', 'index.html/x', 'INDEX.HTML/x']) {
    await rejects(zip([entry, { name: html, data: '' }, { name, data: '' }]), 'INVALID_PATH')
  }
  for (const name of ['index.html', 'INDEX.HTML']) {
    const b = zip([entry, { name: html, data: '' }, { name: 'other.html', data: '' }])
    for (let i = b.indexOf('other.html'); i !== -1; i = b.indexOf('other.html', i + 1)) b.write(name, i)
    await rejects(b, 'INVALID_PATH')
  }
})
