import { createHash } from 'node:crypto'
import yauzl from 'yauzl'
import { crc32, inflateRawSync } from 'node:zlib'
import { parseStrictJson } from '../runtime/manifest-v1.mjs'
import { ManifestV3ValidationError, LIMITS_V3, parseManifestV3 } from './manifest-v3.mjs'
import { validatePngV1 } from '../runtime/png-v1.mjs'
import { inspectPeArchitecture } from './pe-architecture.mjs'

const MANIFEST_NAME = 'manifest.json'
const DOS_EOCD_SIZE = 22
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50
const utf8 = new TextDecoder('utf-8', { fatal: true })
const NATIVE_SIGNATURES = Object.freeze([
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // ELF
  Buffer.from([0xfe, 0xed, 0xfa, 0xce]), Buffer.from([0xce, 0xfa, 0xed, 0xfe]), // Mach-O 32-bit
  Buffer.from([0xfe, 0xed, 0xfa, 0xcf]), Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), // Mach-O 64-bit
  Buffer.from([0xca, 0xfe, 0xba, 0xbe]), Buffer.from([0xbe, 0xba, 0xfe, 0xca]), // universal Mach-O
  Buffer.from([0xca, 0xfe, 0xba, 0xbf]), Buffer.from([0xbf, 0xba, 0xfe, 0xca]), // universal Mach-O 64-bit
])

function reject(code) { throw new ManifestV3ValidationError(code) }

function snapshot(source) {
  if (!(source instanceof Uint8Array) || source.byteLength === 0) reject('UNSAFE_ARCHIVE')
  if (source.byteLength > LIMITS_V3.archive) reject('PACKAGE_LIMIT_EXCEEDED')
  return Buffer.from(source)
}

function checkEndRecord(bytes) {
  if (bytes.length < DOS_EOCD_SIZE) reject('UNSAFE_ARCHIVE')
  const offset = bytes.length - DOS_EOCD_SIZE
  if (bytes.readUInt32LE(offset) !== 0x06054b50 || bytes.readUInt16LE(offset + 20) !== 0) reject('UNSAFE_ARCHIVE')
  if (offset >= 20 && bytes.readUInt32LE(offset - 20) === ZIP64_LOCATOR_SIGNATURE) reject('UNSAFE_ARCHIVE')
  const disk = bytes.readUInt16LE(offset + 4)
  const centralDisk = bytes.readUInt16LE(offset + 6)
  const diskCount = bytes.readUInt16LE(offset + 8)
  const count = bytes.readUInt16LE(offset + 10)
  const centralSize = bytes.readUInt32LE(offset + 12)
  const centralOffset = bytes.readUInt32LE(offset + 16)
  if (disk !== 0 || centralDisk !== 0 || diskCount !== count || count === 0 || count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff || centralOffset + centralSize !== offset) reject('UNSAFE_ARCHIVE')
  if (count > LIMITS_V3.entries) reject('PACKAGE_LIMIT_EXCEEDED')
  return { count, centralOffset, end: offset }
}

function decodeName(raw, flags) {
  let name
  if (flags & 0x800) {
    try { name = utf8.decode(raw) } catch { reject('UNSAFE_ARCHIVE') }
    if (Buffer.byteLength(name) !== raw.length) reject('INVALID_PATH') // no stripped BOM
  } else {
    if (raw.some(byte => byte > 0x7f)) reject('UNSAFE_ARCHIVE')
    name = raw.toString('ascii')
  }
  if (yauzl.validateFileName(name)) reject('UNSAFE_ARCHIVE')
  if (!name || name.length > LIMITS_V3.pathScalars || name.endsWith('/') || name.includes('\0') || name !== name.normalize('NFC')) reject('INVALID_PATH')
  return name
}

// The strict runtime profile uses single-disk ZIP32 only. All offsets and sizes
// below are unsigned 16/32-bit fields; their sums are exact JS integers.
function readDirectory(bytes) {
  const { count, centralOffset, end } = checkEndRecord(bytes)
  const entries = new Map()
  const folded = new Set()
  let cursor = centralOffset
  let remaining = LIMITS_V3.expanded
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) reject('UNSAFE_ARCHIVE')
    const version = bytes.readUInt16LE(cursor + 6)
    const flags = bytes.readUInt16LE(cursor + 8)
    const method = bytes.readUInt16LE(cursor + 10)
    const checksum = bytes.readUInt32LE(cursor + 16)
    const compressed = bytes.readUInt32LE(cursor + 20)
    const size = bytes.readUInt32LE(cursor + 24)
    const length = bytes.readUInt16LE(cursor + 28)
    const attrs = bytes.readUInt32LE(cursor + 38)
    const local = bytes.readUInt32LE(cursor + 42)
    const next = cursor + 46 + length
    // Extra fields (including ZIP64), file comments and nonzero disk numbers are forbidden.
    if (next > end || bytes.readUInt16LE(cursor + 30) || bytes.readUInt16LE(cursor + 32) || bytes.readUInt16LE(cursor + 34)) reject('UNSAFE_ARCHIVE')
    const allowedFlags = 0x800 | (method === 8 ? 6 : 0)
    if (version > 20 || (flags & ~allowedFlags) || (method !== 0 && method !== 8)) reject('UNSAFE_ARCHIVE')
    const mode = (attrs >>> 16) & 0xf000
    // Regular files only, without Unix special permissions or DOS device,
    // directory, volume-label or reparse-point bits.
    if ((mode !== 0 && mode !== 0x8000) || ((attrs >>> 16) & 0o7000) || (attrs & 0x458)) reject('UNSAFE_ARCHIVE')
    if (size === 0xffffffff || compressed === 0xffffffff || (method === 0 && compressed !== size)) reject('UNSAFE_ARCHIVE')
    const ratioLimit = Math.max(1, compressed) * LIMITS_V3.ratio
    if (size > remaining || size > ratioLimit) reject('PACKAGE_LIMIT_EXCEEDED')
    const raw = bytes.subarray(cursor + 46, next)
    const name = decodeName(raw, flags)
    const key = name.toLowerCase()
    if (entries.has(name) || folded.has(key)) reject(entries.has(name) && name === MANIFEST_NAME ? 'UNSAFE_ARCHIVE' : 'INVALID_PATH')
    folded.add(key)

    const start = local + 30 + length
    if (start + compressed > centralOffset || bytes.readUInt32LE(local) !== 0x04034b50
      || bytes.readUInt16LE(local + 4) !== version || bytes.readUInt16LE(local + 6) !== flags
      || bytes.readUInt16LE(local + 8) !== method || bytes.readUInt32LE(local + 14) !== checksum
      || bytes.readUInt32LE(local + 18) !== compressed || bytes.readUInt32LE(local + 22) !== size
      || bytes.readUInt16LE(local + 26) !== length || bytes.readUInt16LE(local + 28) !== 0
      || !bytes.subarray(local + 30, start).equals(raw)) reject('UNSAFE_ARCHIVE')
    entries.set(name, { local, start, end: start + compressed, method, checksum, size, ratioLimit })
    remaining -= size
    cursor = next
  }
  if (cursor !== end || !entries.has(MANIFEST_NAME)) reject('UNSAFE_ARCHIVE')
  let previousEnd = 0
  for (const entry of [...entries.values()].sort((a, b) => a.local - b.local)) {
    if (entry.local < previousEnd) reject('UNSAFE_ARCHIVE')
    previousEnd = entry.end
  }
  for (const name of folded) {
    for (let i = name.indexOf('/'); i >= 0; i = name.indexOf('/', i + 1)) {
      if (folded.has(name.slice(0, i))) reject('INVALID_PATH')
    }
  }
  return entries
}

function unpack(bytes, entry, cap) {
  const maximum = Math.min(cap, entry.ratioLimit)
  if (entry.size > maximum) reject('PACKAGE_LIMIT_EXCEEDED')
  const compressed = bytes.subarray(entry.start, entry.end)
  let content
  if (entry.method === 0) {
    content = Buffer.from(compressed)
  } else {
    // zlib requires a positive bound. A zero budget can only accept an empty stream.
    let result
    try {
      result = inflateRawSync(compressed, { maxOutputLength: Math.max(1, maximum), info: true })
    } catch (error) {
      reject(error.code === 'ERR_BUFFER_TOO_LARGE' ? 'PACKAGE_LIMIT_EXCEEDED' : 'UNSAFE_ARCHIVE')
    }
    if (result.engine.bytesWritten !== compressed.length) reject('UNSAFE_ARCHIVE')
    content = result.buffer
  }
  if (content.length > maximum) reject('PACKAGE_LIMIT_EXCEEDED')
  if (content.length !== entry.size || crc32(content) !== entry.checksum) reject('UNSAFE_ARCHIVE')
  return content
}

function manifestVersion(bytes) {
  let parsed
  try { parsed = parseStrictJson(utf8.decode(bytes), LIMITS_V3.depth) } catch { reject('INVALID_MANIFEST') }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Number.isInteger(parsed.manifestVersion)) reject('INVALID_MANIFEST')
  if (![1, 2, 3].includes(parsed.manifestVersion)) reject('UNSUPPORTED_MANIFEST_VERSION')
  return parsed.manifestVersion
}

// Version discovery must also accept legacy v1/v2 ZIP layouts. Only this path
// uses yauzl. The strict runtime validator never opens an asynchronous stream.
async function readLegacyManifest(zip, entry) {
  let header
  try { header = await zip.readLocalFileHeaderPromise(entry) } catch { reject('UNSAFE_ARCHIVE') }
  if (!header.fileName.equals(entry.fileNameRaw) || header.compressionMethod !== entry.compressionMethod || header.generalPurposeBitFlag !== entry.generalPurposeBitFlag) reject('UNSAFE_ARCHIVE')
  let stream
  try { stream = await zip.openReadStreamPromise(entry) } catch { reject('UNSAFE_ARCHIVE') }
  const chunks = []
  let length = 0
  let crc = 0
  try {
    for await (const value of stream) {
      const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value)
      length += chunk.length
      if (length > LIMITS_V3.manifest) { stream.destroy(); reject('PACKAGE_LIMIT_EXCEEDED') }
      chunks.push(chunk)
      crc = crc32(chunk, crc)
    }
  } catch (error) {
    if (error instanceof ManifestV3ValidationError) throw error
    reject('UNSAFE_ARCHIVE')
  }
  if (length !== entry.uncompressedSize || crc !== entry.crc32) reject('UNSAFE_ARCHIVE')
  if (length > Math.max(1, entry.compressedSize) * LIMITS_V3.ratio) reject('PACKAGE_LIMIT_EXCEEDED')
  return Buffer.concat(chunks, length)
}

async function probeManifestVersion(source) {
  const bytes = snapshot(source)
  let zip
  try {
    zip = await yauzl.fromBufferPromise(bytes, { lazyEntries: true, strictFileNames: true, validateEntrySizes: true })
    if (!Number.isSafeInteger(zip.entryCount) || zip.entryCount < 1 || zip.entryCount > LIMITS_V3.entries) reject(zip.entryCount > LIMITS_V3.entries ? 'PACKAGE_LIMIT_EXCEEDED' : 'UNSAFE_ARCHIVE')
    let found
    let count = 0
    for await (const entry of zip.eachEntry()) {
      count++
      if (entry.fileName === MANIFEST_NAME) {
        if (found || entry.uncompressedSize > LIMITS_V3.manifest) reject(found ? 'UNSAFE_ARCHIVE' : 'PACKAGE_LIMIT_EXCEEDED')
        found = await readLegacyManifest(zip, entry)
      }
    }
    if (count !== zip.entryCount || !found) reject('UNSAFE_ARCHIVE')
    return manifestVersion(found)
  } catch (error) {
    if (error instanceof ManifestV3ValidationError) throw error
    reject('UNSAFE_ARCHIVE')
  } finally {
    zip?.close()
  }
}

function fileLimit(path, item, iconPaths, dependencyFiles) {
  if (dependencyFiles.has(path)) return LIMITS_V3.manifest
  if (iconPaths.has(path)) return 2 * 1024 * 1024
  if (item.role === 'web' && item.mediaType === 'text/html') return 16 * 1024 * 1024
  if (item.role === 'node-preload' || item.role === 'node-command') return LIMITS_V3.nodePreload
  return 512 * 1024 * 1024
}

function startsWithObviousHtmlDocument(data) {
  let prefix = data.toString('latin1', 0, Math.min(data.length, 512))
  if (prefix.startsWith('\u00ef\u00bb\u00bf')) prefix = prefix.slice(3)
  prefix = prefix.replace(/^[\t\n\r ]+/, '').toLowerCase()
  return /^(?:<!doctype\s+html\b|<html(?=[\s/>])|<script(?=[\s/>])|<head(?=[\s/>])|<body(?=[\s/>]))/.test(prefix)
}

function validateMagic(path, data, manifest, iconPaths, item) {
  if (item.role === 'web' && item.mediaType !== 'text/html' && startsWithObviousHtmlDocument(data)) reject('UNSUPPORTED_FILE_TYPE')
  const nativeFile = ['native-addon', 'helper', 'library'].includes(item.role) || ['node', 'exe', 'dll'].includes(path.slice(path.lastIndexOf('.') + 1).toLowerCase())
  if (!nativeFile && NATIVE_SIGNATURES.some(signature => data.length >= signature.length && data.subarray(0, signature.length).equals(signature))) reject('UNSUPPORTED_FILE_TYPE')
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  const mustBePe = ['node', 'exe', 'dll'].includes(ext)
  if (mustBePe) {
    const pe = inspectPeArchitecture(data)
    if (!pe) reject('UNSUPPORTED_FILE_TYPE')
    const expected = manifest.compatibility.architectures.map(architecture => ({ x64: 0x8664, arm64: 0xaa64, ia32: 0x14c })[architecture])
    const anyCpuResource = ['dll', 'exe'].includes(ext) && pe.anyCpuManaged
    if (!expected.includes(pe.machine) && !anyCpuResource) reject('INCOMPATIBLE_PLUGIN')
  }
  if (item.mediaType === 'application/wasm' && (data.length < 8 || !data.subarray(0, 8).equals(Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])))) reject('UNSUPPORTED_FILE_TYPE')
  if (item.mediaType === 'image/png') {
    if (data.length < 8 || !data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) reject('UNSUPPORTED_FILE_TYPE')
    if (iconPaths.has(path)) {
      try { validatePngV1(data) } catch { reject('UNSUPPORTED_FILE_TYPE') }
    }
  }
  if (item.mediaType === 'image/jpeg' && (data.length < 3 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff)) reject('UNSUPPORTED_FILE_TYPE')
  if (item.mediaType === 'image/webp' && (data.length < 12 || data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WEBP')) reject('UNSUPPORTED_FILE_TYPE')
  if (item.mediaType === 'font/woff2' && (data.length < 4 || data.toString('ascii', 0, 4) !== 'wOF2')) reject('UNSUPPORTED_FILE_TYPE')
}

function validateArchive(bytes, entries, manifest, manifestSize, iconPaths, collectResources) {
  const inventory = new Map(manifest.runtimeFiles.map(item => [item.path, item]))
  const dependencyFiles = new Set()
  const dependencyManifests = new Map()
  for (const dependency of manifest.dependencies) {
    for (const path of dependency.files) if (path.endsWith('/package.json')) dependencyFiles.add(path)
    const packagePath = dependency.files.find(path => (path === `node_modules/${dependency.name}/package.json` || path.endsWith(`/node_modules/${dependency.name}/package.json`))
      && inventory.get(path)?.role === 'dependency' && inventory.get(path).mediaType === 'application/json')
    if (!packagePath || dependencyManifests.has(packagePath)) reject('INVENTORY_MISMATCH')
    dependencyManifests.set(packagePath, dependency)
  }
  let expanded = manifestSize
  const resources = []
  for (const [name, entry] of entries) {
    if (name === MANIFEST_NAME) continue
    const item = inventory.get(name)
    if (!item) reject('INVENTORY_MISMATCH')
    const cap = Math.min(fileLimit(name, item, iconPaths, dependencyFiles), LIMITS_V3.expanded - expanded)
    const content = unpack(bytes, entry, cap)
    expanded += content.length
    validateMagic(name, content, manifest, iconPaths, item)
    const dependency = dependencyManifests.get(name)
    if (dependency) {
      let metadata
      try { metadata = parseStrictJson(new TextDecoder('utf-8', { fatal: true }).decode(content), 16) }
      catch { reject('INVENTORY_MISMATCH') }
      if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)
        || metadata.name !== dependency.name || metadata.version !== dependency.version) reject('INVENTORY_MISMATCH')
    }
    if (collectResources) resources.push({ canonicalPath: name, mimeType: item.mediaType, size: content.length, bytes: content })
  }
  if (entries.size !== inventory.size + 1) reject('INVENTORY_MISMATCH')
  return { expandedSize: expanded, resources }
}

async function validatePackageV3Core(source, hostVersion, hostCompatibility, collectResources) {
  const archive = snapshot(source)
  const entries = readDirectory(archive)
  const bytes = unpack(archive, entries.get(MANIFEST_NAME), LIMITS_V3.manifest)
  if (manifestVersion(bytes) !== 3) reject('UNSUPPORTED_MANIFEST_VERSION')
  const normalized = parseManifestV3(bytes, hostVersion, hostCompatibility)
  const iconPaths = new Set(normalized.manifest.features.filter(feature => feature.icon?.kind === 'asset').map(feature => feature.icon.path))
  const archiveResult = validateArchive(archive, entries, normalized.manifest, bytes.length, iconPaths, collectResources)
  const result = {
    manifest: normalized.manifest,
    hash: createHash('sha256').update(archive).digest('hex'),
    size: archive.byteLength,
    runtimeSupport: 'runtime-v3',
  }
  return collectResources
    ? Object.freeze({ ...result, expandedSize: archiveResult.expandedSize, resources: Object.freeze(archiveResult.resources.map(resource => Object.freeze(resource))) })
    : Object.freeze(result)
}

export async function readManifestVersionV3(source) {
  return probeManifestVersion(source)
}

export async function readIncomingManifestVersion(source) {
  return probeManifestVersion(source)
}

export async function validatePackageV3(source, hostVersion, hostCompatibility) {
  return validatePackageV3Core(source, hostVersion, hostCompatibility, false)
}

/** Host-internal result. Not re-exported from the public SDK package entry. */
export async function validatePackageV3ForRuntime(source, hostVersion, hostCompatibility) {
  return validatePackageV3Core(source, hostVersion, hostCompatibility, true)
}
