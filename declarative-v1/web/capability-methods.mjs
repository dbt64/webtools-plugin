// Private closed request/response schemas, not a package export or generic public API.
import { BridgeWireError, measureUtf8, validateRequestInput } from './protocol.mjs'
import { validateInvocationContext } from './invocation-context.mjs'
import { validPluginId } from '../runtime/manifest-v1.mjs'
export const CAPABILITY_METHODS = Object.freeze(['system.mediaTranscode', 'system.browserOpen', 'system.browserStep', 'system.browserClose', 'system.imageTransform', 'tasks.request', 'tasks.list', 'tasks.remove', 'tasks.subscribe', 'tasks.complete', 'system.pasteText', 'system.pasteImage', 'system.pasteFiles', 'system.pasteClipboard', 'system.keyboardTap', 'system.typeText', 'system.mouseMove', 'system.mouseClick', 'system.getCursorPoint', 'system.getPixelColor', 'system.notify', 'system.getDisplays', 'system.captureScreen', 'system.captureRegion', 'system.releaseCapture', 'clipboard.readText', 'clipboard.readImage', 'clipboard.writeImage', 'clipboard.readFiles', 'clipboard.writeFiles', 'clipboard.history', 'clipboard.readHistoryImage', 'clipboard.subscribe', 'clipboard.unsubscribe', 'files.select', 'files.saveText', 'files.openPath', 'files.showInFolder', 'files.trash', 'files.getIcon', 'files.getKnownPath', 'files.startDrag', 'host.info', 'host.capabilities', 'host.hideWindow', 'host.returnToLauncher', 'host.redirect', 'lifecycle.subscribe', 'lifecycle.prepareSubscribe', 'lifecycle.prepareSkip', 'lifecycle.prepareComplete', 'context.current', 'context.activeWindow', 'context.currentFolder', 'context.currentBrowserUrl', 'shortcuts.current', 'config.get', 'config.set', 'storage.get', 'storage.set', 'storage.delete', 'storage.list', 'storage.secrets.get', 'storage.secrets.set', 'storage.secrets.delete', 'storage.secrets.list', 'storage.files.list', 'storage.files.read', 'storage.files.write', 'storage.files.delete', 'storage.backup.export', 'storage.backup.import', 'ai.complete', 'ai.stream', 'ai.models', 'clipboard.write', 'external.open', 'subInput.show', 'subInput.hide', 'subInput.getText', 'subInput.setText', 'subInput.focus', 'subInput.releaseFocus', 'search.results.update', 'search.results.clear', 'window.create', 'window.show', 'window.hide', 'window.close', 'window.setBounds', 'window.setAlwaysOnTop', 'window.postMessage'])
export const SAVE_TEXT_MAX_BYTES = 8 * 1024 * 1024
export const SAVE_TEXT_FAILURE_CODES = Object.freeze([
  'DISK_FULL',
  'ACCESS_DENIED',
  'INVALID_TARGET',
  'TARGET_CONFLICT',
  'WRITE_FAILED',
  'REPLACE_FAILED',
  'ABORTED',
])
const CAPTURE_ID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const CAPTURE_MAX_SIDE = 16_384
const CAPTURE_MAX_PIXELS = 67_108_864
const KNOWN_SYSTEM_PATH_NAMES = new Set(['desktop', 'downloads', 'documents', 'pictures', 'music', 'videos', 'temp'])
const KEYBOARD_MODIFIERS = new Set(['ctrl', 'shift', 'alt', 'meta'])
const KEYBOARD_SPECIAL_KEYS = new Set(['enter', 'tab', 'escape', 'space', 'backspace', 'delete', 'insert', 'home', 'end', 'pageup', 'pagedown', 'up', 'down', 'left', 'right'])
function isAllowedTapKey(value) {
  if (typeof value !== 'string' || !value.length || value.length > 16) return false
  const k = value.toLowerCase()
  return /^[a-z0-9]$/.test(k) || /^f(?:[1-9]|1[0-2])$/.test(k) || KEYBOARD_SPECIAL_KEYS.has(k)
}
/** 拒绝受保护/危险系统快捷键：Ctrl+Alt+Del、Win+L、Win+R、Win+X、Alt+F4。 */
function isForbiddenKeyCombo(keyName, modifiers) {
  const k = keyName.toLowerCase()
  const mods = new Set((modifiers ?? []).map(m => m.toLowerCase()))
  if (k === 'delete' && mods.has('ctrl') && mods.has('alt')) return true
  if (mods.has('meta') && (k === 'l' || k === 'r' || k === 'x')) return true
  if (k === 'f4' && mods.has('alt')) return true
  return false
}
const invalid = () => { throw new BridgeWireError('INVALID_REQUEST') }
function exact(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) invalid()
}
function text(value, bytes) {
  if (typeof value !== 'string') invalid()
  if (measureUtf8(value, bytes) > bytes) throw new BridgeWireError('LIMIT_EXCEEDED')
}
function key(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(value) || ['__proto__', 'prototype', 'constructor'].includes(value)) invalid()
}
/** 加密存储键名校验：3–64 字符，仅允许 [a-z0-9._-]，禁止控制字符与原型污染保留字。 */
function secretKey(value) {
  if (typeof value !== 'string' || !/^[a-z0-9._-]{3,64}$/.test(value) || ['__proto__', 'prototype', 'constructor'].includes(value)) invalid()
}
/** 本地盘符绝对路径安全校验（files.openPath / files.showInFolder / files.startDrag 共用）：拒绝 UNC、设备路径、ADS 与 .. 穿越。 */
export function validateSafeLocalFilePath(filePath, maxBytes = 4096) {
  text(filePath, maxBytes)
  if (!/^[a-z]:[\\/]/iu.test(filePath)
    || /[\u0000-\u001f\u007f]/u.test(filePath)
    || filePath.slice(2).includes(':')
    || filePath.slice(3).split(/[\\/]+/).includes('..')) invalid()
}
/** 受控 TXT 建议文件名校验：仅允许纯文件名（禁止路径分隔符、冒号、控制字符、非法字符与保留名），并强制 .txt 扩展名。 */
export function validateSuggestedTextFilename(name) {
  text(name, 128)
  if (!name || name.length > 128 || name.trim() !== name
    || /[\\/:\u0000-\u001f\u007f<>"|?*]/u.test(name)
    || !/\.txt$/iu.test(name)) invalid()
  const stem = name.slice(0, -4)
  if (!stem || stem === '.' || stem === '..' || /[. ]$/u.test(stem)
    || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(stem)) invalid()
}
function validateFileDialogFilters(filters) {
  if (!Array.isArray(filters) || filters.length > 16) invalid()
  for (const filter of filters) {
    exact(filter, ['name', 'extensions'])
    text(filter.name, 80)
    if (!filter.name.trim() || /[\u0000-\u001f\u007f]/u.test(filter.name)) invalid()
    if (!Array.isArray(filter.extensions) || !filter.extensions.length || filter.extensions.length > 16) invalid()
    for (const ext of filter.extensions) {
      if (typeof ext !== 'string' || !(ext === '*' || /^[a-z0-9]{1,16}$/iu.test(ext))) invalid()
    }
  }
}
function jsonValue(value, maxBytes = 524288) {
  if (measureUtf8(JSON.stringify(value), maxBytes) > maxBytes) throw new BridgeWireError('LIMIT_EXCEEDED')
}
function relativePath(value, allowEmpty = false, allowTrailingSlash = false) {
  if (typeof value !== 'string' || (!allowEmpty && !value) || measureUtf8(value, 512) > 512
    || value.startsWith('/') || value.endsWith('/') && !allowTrailingSlash || /[\\:\x00-\x1f\x7f<>"|?*]/u.test(value)) invalid()
  const normalized = allowTrailingSlash && value.endsWith('/') ? value.slice(0, -1) : value
  if (normalized) {
    const parts = normalized.split('/')
    if (parts.length > 12 || parts.some(part => !part || part === '.' || part === '..' || part.length > 180 || /[. ]$/u.test(part)
      || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part))) invalid()
  }
}
function base64(value, maxBytes = 4 * 1024 * 1024) {
  const maxEncoded = Math.ceil(maxBytes / 3) * 4
  text(value, maxEncoded)
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) invalid()
}
function backup(value) {
  exact(value, ['format', 'version', 'pluginId', 'exportedAt', 'data', 'files'])
  if (value.format !== 'webtools-plugin-storage' || value.version !== 1 || typeof value.pluginId !== 'string'
    || !/^[a-z0-9][a-z0-9._-]{0,63}$/u.test(value.pluginId) || typeof value.exportedAt !== 'string'
    || !Number.isFinite(Date.parse(value.exportedAt)) || !value.data || typeof value.data !== 'object'
    || Array.isArray(value.data) || !Array.isArray(value.files) || value.files.length > 256) invalid()
  jsonValue(value.data)
  let encodedBytes = 0
  const seen = new Set()
  for (const item of value.files) {
    exact(item, ['path', 'data']); relativePath(item.path); base64(item.data)
    if (seen.has(item.path)) invalid()
    seen.add(item.path)
    encodedBytes += item.data.length
    if (encodedBytes > Math.ceil((8 * 1024 * 1024) / 3) * 4 + 2048) throw new BridgeWireError('LIMIT_EXCEEDED')
  }
  jsonValue(value, 15 * 1024 * 1024)
}
export function validateCapabilityRequest(method, payload) {
  if (!CAPABILITY_METHODS.includes(method)) throw new BridgeWireError('NOT_AVAILABLE')
  validateRequestInput(method, payload)
  if (method === 'system.mediaTranscode') { exact(payload, ['inputPath', 'format']); text(payload.inputPath, 32768); if (!/^(?:[a-z]:[\\/]|\\\\)/iu.test(payload.inputPath) || /[\u0000-\u001f]/u.test(payload.inputPath) || !['wav', 'mp3', 'mp4', 'webm'].includes(payload.format)) invalid() }
  else if (method === 'system.browserOpen') {
    exact(payload, ['url']); text(payload.url, 8192)
    let url; try { url = new URL(payload.url) } catch { invalid() }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) invalid()
  } else if (method === 'system.browserClose') { exact(payload, ['id']); text(payload.id, 80) }
  else if (method === 'system.browserStep') {
    if (!payload || !['navigate', 'input', 'click', 'text', 'screenshot'].includes(payload.action)) invalid()
    exact(payload, ['id', 'action', ...(['input', 'click', 'text'].includes(payload.action) ? ['selector'] : []), ...(['navigate', 'input'].includes(payload.action) ? ['value'] : [])])
    text(payload.id, 80)
    if (payload.selector !== undefined) { text(payload.selector, 1024); if (!payload.selector.trim()) invalid() }
    if (payload.value !== undefined) text(payload.value, 65536)
    if (payload.action === 'navigate') validateCapabilityRequest('system.browserOpen', { url: payload.value })
  } else if (method === 'system.imageTransform') {
    exact(payload, ['dataUrl', 'width', 'format', 'quality', ...(Object.hasOwn(payload, 'height') ? ['height'] : [])])
    text(payload.dataUrl, 12000000)
    if (!/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/iu.test(payload.dataUrl)) invalid()
    for (const n of [payload.width, payload.height ?? 1]) if (!Number.isSafeInteger(n) || n < 1 || n > 4096) invalid()
    if (!['png', 'jpeg'].includes(payload.format) || !Number.isInteger(payload.quality) || payload.quality < 1 || payload.quality > 100) invalid()
  } else if (method === 'tasks.request') {
    exact(payload, ['code', 'description', 'schedule']); key(payload.code); text(payload.description, 1024)
    if (!payload.description.trim()) invalid()
    const schedule = payload.schedule
    if (schedule?.kind === 'once') { exact(schedule, ['kind', 'atMs']); if (!Number.isSafeInteger(schedule.atMs) || schedule.atMs < 1) invalid() }
    else if (schedule?.kind === 'cron') {
      if (Object.keys(schedule).some(k => !['kind', 'expression', 'startMs', 'endMs'].includes(k))) invalid()
      text(schedule.expression, 120); if (schedule.expression.trim().split(/\s+/).length !== 5 || !/^[a-z0-9*,/\s-]+$/i.test(schedule.expression)) invalid()
      for (const k of ['startMs', 'endMs']) if (schedule[k] !== undefined && (!Number.isSafeInteger(schedule[k]) || schedule[k] < 1)) invalid()
      if (schedule.startMs && schedule.endMs && schedule.startMs >= schedule.endMs) invalid()
    } else invalid()
  } else if (method === 'tasks.list' || method === 'tasks.subscribe') { if (payload !== null) invalid() }
  else if (method === 'tasks.remove') { exact(payload, ['code']); key(payload.code) }
  else if (method === 'tasks.complete') { exact(payload, ['executionId', 'error']); text(payload.executionId, 128); if (payload.error !== null) text(payload.error, 1024) }
  else if (method === 'system.pasteText') {
    exact(payload, ['text', ...(Object.hasOwn(payload ?? {}, 'mode') ? ['mode'] : [])])
    text(payload.text, 65536)
    if (!payload.text || payload.text.includes('\0')) invalid()
    if (payload.mode !== undefined && !['wait', 'fire-and-forget'].includes(payload.mode)) invalid()
  }
  else if (method === 'system.pasteImage') {
    exact(payload, ['dataUrl', ...(Object.hasOwn(payload ?? {}, 'mode') ? ['mode'] : [])])
    text(payload.dataUrl, 15000000)
    if (!/^data:image\/png;base64,[a-z0-9+/]+={0,2}$/iu.test(payload.dataUrl)) invalid()
    if (payload.mode !== undefined && !['wait', 'fire-and-forget'].includes(payload.mode)) invalid()
  }
  else if (method === 'system.pasteFiles') {
    exact(payload, ['paths', ...(Object.hasOwn(payload ?? {}, 'mode') ? ['mode'] : [])])
    if (!Array.isArray(payload.paths) || !payload.paths.length || payload.paths.length > 256) invalid()
    for (const path of payload.paths) { text(path, 32768); if (!/^(?:[a-z]:[\\/]|\\\\)/iu.test(path) || /[\u0000-\u001f]/u.test(path)) invalid() }
    if (payload.mode !== undefined && !['wait', 'fire-and-forget'].includes(payload.mode)) invalid()
  }
  else if (method === 'system.pasteClipboard') {
    if (payload !== null) {
      exact(payload, [...(Object.hasOwn(payload ?? {}, 'mode') ? ['mode'] : [])])
      if (payload.mode !== undefined && !['wait', 'fire-and-forget'].includes(payload.mode)) invalid()
    }
  }
  else if (method === 'system.keyboardTap') {
    exact(payload, ['key', ...(Object.hasOwn(payload ?? {}, 'modifiers') ? ['modifiers'] : [])])
    if (!isAllowedTapKey(payload.key)) invalid()
    if (payload.modifiers !== undefined) {
      if (!Array.isArray(payload.modifiers) || payload.modifiers.length > 4) invalid()
      const seen = new Set()
      for (const m of payload.modifiers) {
        if (typeof m !== 'string' || !KEYBOARD_MODIFIERS.has(m.toLowerCase()) || seen.has(m.toLowerCase())) invalid()
        seen.add(m.toLowerCase())
      }
    }
    if (isForbiddenKeyCombo(payload.key, payload.modifiers)) invalid()
  }
  else if (method === 'system.typeText') {
    exact(payload, ['text'])
    if (typeof payload.text !== 'string' || !payload.text || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(payload.text)) invalid()
    let chars = 0
    for (const _ch of payload.text) { if (++chars > 4096) throw new BridgeWireError('LIMIT_EXCEEDED') }
    text(payload.text, 16384)
  }
  else if (method === 'system.mouseMove' || method === 'system.getPixelColor') {
    exact(payload, ['x', 'y'])
    if (!Number.isSafeInteger(payload.x) || !Number.isSafeInteger(payload.y)
      || payload.x < -32768 || payload.x > 32768 || payload.y < -32768 || payload.y > 32768) invalid()
  }
  else if (method === 'system.mouseClick') {
    if (payload !== null) {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)
        || Object.keys(payload).some(name => !['button', 'double'].includes(name))) invalid()
      if (payload.button !== undefined && !['left', 'right', 'middle'].includes(payload.button)) invalid()
      if (payload.double !== undefined && typeof payload.double !== 'boolean') invalid()
    }
  }
  else if (method === 'system.notify') { exact(payload, ['title', 'body']); text(payload.title, 240); text(payload.body, 4096); if (!payload.title.trim()) invalid() }
  else if (method === 'system.captureScreen') {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).some(name => name !== 'displayId')) invalid()
    if (Object.hasOwn(payload, 'displayId')) { text(payload.displayId, 128); if (!payload.displayId.trim() || /[\s\u0000-\u001f\u007f]/u.test(payload.displayId)) invalid() }
  }
  else if (method === 'system.captureRegion') {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).some(name => name !== 'hidePluginWindow')) invalid()
    if (Object.hasOwn(payload, 'hidePluginWindow') && typeof payload.hidePluginWindow !== 'boolean') invalid()
  }
  else if (method === 'system.releaseCapture') {
    exact(payload, ['captureId'])
    if (typeof payload.captureId !== 'string' || !CAPTURE_ID_RE.test(payload.captureId)) invalid()
  }
  else if (method === 'files.select') {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) invalid()
    const mode = payload.mode ?? 'open'
    if (mode !== 'open' && mode !== 'save') invalid()
    if (mode === 'save') {
      if (Object.keys(payload).some(name => !['mode', 'defaultPath', 'filters', 'title'].includes(name))) invalid()
      if (payload.defaultPath !== undefined) {
        text(payload.defaultPath, 4096)
        if (!payload.defaultPath.trim()
          || /[\u0000-\u001f\u007f]/u.test(payload.defaultPath)
          || payload.defaultPath.split(/[\\/]+/).includes('..')) invalid()
      }
      if (payload.title !== undefined) {
        text(payload.title, 160)
        if (/[\u0000-\u001f\u007f]/u.test(payload.title)) invalid()
      }
      if (payload.filters !== undefined) validateFileDialogFilters(payload.filters)
    } else {
      if (Object.keys(payload).some(name => !['mode', 'kind', 'multiple', 'filters', 'title'].includes(name))) invalid()
      if (!['file', 'directory'].includes(payload.kind) || typeof payload.multiple !== 'boolean') invalid()
      if (payload.title !== undefined) {
        text(payload.title, 160)
        if (/[\u0000-\u001f\u007f]/u.test(payload.title)) invalid()
      }
      if (payload.filters !== undefined) validateFileDialogFilters(payload.filters)
    }
  }
  else if (method === 'files.saveText') {
    exact(payload, ['text', ...(Object.hasOwn(payload ?? {}, 'suggestedName') ? ['suggestedName'] : [])])
    text(payload.text, SAVE_TEXT_MAX_BYTES)
    if (payload.suggestedName !== undefined) validateSuggestedTextFilename(payload.suggestedName)
  }
  else if (method === 'files.openPath' || method === 'files.showInFolder') {
    exact(payload, ['path'])
    validateSafeLocalFilePath(payload.path, 32768)
  }
  else if (method === 'files.trash') {
    exact(payload, ['path'])
    validateSafeLocalFilePath(payload.path, 4096)
    // 禁止将整个盘符根目录（如 C:\）移入回收站
    if (/^[a-z]:[\\/]*$/i.test(payload.path)) invalid()
  }
  else if (method === 'files.saveText') {
    if (!result || typeof result !== 'object' || Array.isArray(result)) invalid()
    if (result.status === 'saved') {
      exact(result, ['status', 'bytesWritten'])
      if (!Number.isSafeInteger(result.bytesWritten) || result.bytesWritten < 0 || result.bytesWritten > SAVE_TEXT_MAX_BYTES) invalid()
    } else if (result.status === 'cancelled') {
      exact(result, ['status'])
    } else if (result.status === 'failed') {
      exact(result, ['status', 'code'])
      if (typeof result.code !== 'string' || !SAVE_TEXT_FAILURE_CODES.includes(result.code)) invalid()
    } else {
      invalid()
    }
  }
  else if (method === 'files.getIcon') {
    exact(payload, ['path'])
    validateSafeLocalFilePath(payload.path, 4096)
  }
  else if (method === 'files.getKnownPath') {
    exact(payload, ['name'])
    if (typeof payload.name !== 'string' || !KNOWN_SYSTEM_PATH_NAMES.has(payload.name)) invalid()
  }
  else if (method === 'files.startDrag') {
    exact(payload, ['files', ...(Object.hasOwn(payload ?? {}, 'icon') ? ['icon'] : [])])
    if (!Array.isArray(payload.files) || !payload.files.length || payload.files.length > 64) invalid()
    for (const path of payload.files) validateSafeLocalFilePath(path, 4096)
    if (payload.icon !== undefined) {
      text(payload.icon, 524288)
      const isDataUrl = /^data:image\/png;base64,[a-z0-9+/]+={0,2}$/iu.test(payload.icon)
      if (!isDataUrl) invalid()
    }
  }
  else if (method === 'host.redirect') {
    exact(payload, ['pluginId', 'featureId', ...(Object.hasOwn(payload ?? {}, 'context') ? ['context'] : [])])
    if (!validPluginId(payload.pluginId)) invalid()
    if (typeof payload.featureId !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(payload.featureId) || payload.featureId.length > 64) invalid()
    if (payload.context !== undefined) {
      const ctx = payload.context
      if (!ctx || typeof ctx !== 'object' || Array.isArray(ctx)) invalid()
      if (ctx.type === 'text') {
        exact(ctx, ['type', 'text']); text(ctx.text, 32768)
        if (!ctx.text.trim()) invalid()
      } else if (ctx.type === 'files' || ctx.type === 'directories') {
        exact(ctx, ['type', 'paths'])
        if (!Array.isArray(ctx.paths) || !ctx.paths.length || ctx.paths.length > 64) invalid()
        for (const p of ctx.paths) { text(p, 32768); if (!/^(?:[a-z]:[\\/]|\\\\)/iu.test(p) || /[\u0000-\u001f\u007f]/u.test(p)) invalid() }
      } else invalid()
    }
  }
  else if (['clipboard.readText', 'clipboard.readImage', 'clipboard.readFiles', 'clipboard.subscribe', 'clipboard.unsubscribe'].includes(method) || method === 'system.getDisplays' || method === 'system.getCursorPoint' || method === 'host.info' || method === 'host.capabilities' || method === 'host.hideWindow' || method === 'host.returnToLauncher' || method === 'lifecycle.subscribe' || method === 'lifecycle.prepareSubscribe' || method === 'lifecycle.prepareSkip' || method === 'context.current' || method === 'context.activeWindow' || method === 'context.currentFolder' || method === 'context.currentBrowserUrl' || method === 'shortcuts.current' || method === 'config.get' || method === 'ai.models' || ['subInput.hide', 'subInput.getText', 'subInput.focus', 'subInput.releaseFocus'].includes(method)) { if (payload !== null) invalid() }
  else if (method === 'lifecycle.prepareComplete') {
    exact(payload, ['prepareId'])
    text(payload.prepareId, 128)
    if (!payload.prepareId.length) invalid()
  }
  else if (method === 'clipboard.history') {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)
      || Object.keys(payload).some(name => !['sinceSeq', 'limit', 'types'].includes(name))) invalid()
    if (payload.sinceSeq !== undefined && (!Number.isSafeInteger(payload.sinceSeq) || payload.sinceSeq < 0)) invalid()
    if (payload.limit !== undefined && (!Number.isSafeInteger(payload.limit) || payload.limit < 1 || payload.limit > 50)) invalid()
    if (payload.types !== undefined) {
      if (!Array.isArray(payload.types) || payload.types.length < 1 || payload.types.length > 3
        || payload.types.some(t => !['text', 'image', 'files'].includes(t))
        || new Set(payload.types).size !== payload.types.length) invalid()
    }
  }
  else if (method === 'clipboard.readHistoryImage') {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)
      || !Object.hasOwn(payload, 'seq')
      || Object.keys(payload).some(name => !['seq', 'thumbnail'].includes(name))) invalid()
    if (!Number.isSafeInteger(payload.seq) || payload.seq < 1) invalid()
    if (payload.thumbnail !== undefined && typeof payload.thumbnail !== 'boolean') invalid()
  }
  else if (method === 'clipboard.writeImage') { exact(payload, ['dataUrl']); text(payload.dataUrl, 15000000); if (!/^data:image\/png;base64,[a-z0-9+/]+={0,2}$/iu.test(payload.dataUrl)) invalid() }
  else if (method === 'clipboard.writeFiles') { exact(payload, ['paths']); if (!Array.isArray(payload.paths) || !payload.paths.length || payload.paths.length > 256) invalid(); for (const path of payload.paths) { text(path, 32768); if (!/^(?:[a-z]:[\\/]|\\\\)/iu.test(path) || /[\u0000-\u001f]/u.test(path)) invalid() } }
  else if (method === 'config.set') { exact(payload, ['key', 'value']); key(payload.key); if (!['string', 'boolean', 'number'].includes(typeof payload.value) || typeof payload.value === 'number' && !Number.isFinite(payload.value)) invalid() }
  else if (method === 'storage.list') { exact(payload, ['prefix']); if (typeof payload.prefix !== 'string' || !/^[a-zA-Z0-9_-]{0,64}$/.test(payload.prefix)) invalid() }
  else if (method === 'storage.secrets.list') { if (payload !== null) invalid() }
  else if (method === 'storage.secrets.get' || method === 'storage.secrets.delete') { exact(payload, ['key']); secretKey(payload.key) }
  else if (method === 'storage.secrets.set') { exact(payload, ['key', 'value']); secretKey(payload.key); text(payload.value, 4096) }
  else if (method === 'storage.files.list') { exact(payload, ['prefix']); relativePath(payload.prefix, true, true) }
  else if (method === 'storage.files.read' || method === 'storage.files.delete') { exact(payload, ['path']); relativePath(payload.path) }
  else if (method === 'storage.files.write') { exact(payload, ['path', 'data']); relativePath(payload.path); base64(payload.data) }
  else if (method === 'storage.backup.export') { if (payload !== null) invalid() }
  else if (method === 'storage.backup.import') { exact(payload, ['backup']); backup(payload.backup) }
  else if (['storage.get', 'storage.set', 'storage.delete'].includes(method)) {
    exact(payload, method === 'storage.set' ? ['key', 'value'] : ['key']); key(payload.key)
    if (method === 'storage.set') jsonValue(payload.value)
  } else if (method === 'external.open') {
    exact(payload, ['url']); text(payload.url, 32768)
    if (!/^https?:\/\//iu.test(payload.url) || /[\s\u0000-\u001f\u007f-\u009f\\]/u.test(payload.url)) invalid()
    let url
    try { url = new URL(payload.url) } catch { invalid() }
    if (!url.hostname || url.username || url.password) invalid()
  } else if (method === 'ai.complete') { exact(payload, ['prompt']); text(payload.prompt, 32768); if (!payload.prompt.trim()) invalid() }
  else if (method === 'ai.stream') {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) invalid()
    const keys = Object.keys(payload)
    if (!Object.hasOwn(payload, 'prompt') || !Object.hasOwn(payload, 'streamId') || keys.some(k => !['prompt', 'streamId', 'model'].includes(k))) invalid()
    text(payload.prompt, 32768); if (!payload.prompt.trim()) invalid()
    if (typeof payload.streamId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(payload.streamId)) invalid()
    if (payload.model !== undefined) { text(payload.model, 120); if (!payload.model.trim()) invalid() }
  }
  else if (method === 'subInput.show') { exact(payload, ['placeholder']); text(payload.placeholder, 160) }
  else if (method === 'subInput.setText') { exact(payload, ['text']); text(payload.text, 1024) }
  else if (method === 'search.results.update') {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)
      || Object.keys(payload).some(name => !['query', 'revision', 'items', 'loading', 'error'].includes(name))
      || !['query', 'revision', 'items', 'loading'].every(name => Object.hasOwn(payload, name))) invalid()
    text(payload.query, 1024)
    if (!Number.isSafeInteger(payload.revision) || payload.revision < 1) invalid()
    if (!Array.isArray(payload.items) || payload.items.length > 30 || typeof payload.loading !== 'boolean') invalid()
    if (payload.error !== undefined) text(payload.error, 240)
    const ids = new Set()
    for (const item of payload.items) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) invalid()
      const keys = Object.keys(item)
      if (keys.some(name => !['id', 'title', 'description', 'icon'].includes(name)) || !['id', 'title'].every(name => Object.hasOwn(item, name))) invalid()
      text(item.id, 128); text(item.title, 240)
      if (ids.has(item.id)) invalid()
      ids.add(item.id)
      if (item.description !== undefined) text(item.description, 512)
      if (item.icon !== undefined) {
        text(item.icon, 65536)
        if (!/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/iu.test(item.icon)) invalid()
      }
    }
  } else if (method === 'search.results.clear') { exact(payload, ['query', 'revision']); text(payload.query, 1024); if (!Number.isSafeInteger(payload.revision) || payload.revision < 1) invalid() }
  else if (method === 'window.create') {
    const allowedKeys = ['title', 'width', 'height', 'x', 'y', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'document', 'chrome', 'focusable', 'alwaysOnTop', 'resizable', 'detached', 'showInactive', 'dock']
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)
      || Object.keys(payload).some(name => !allowedKeys.includes(name))) invalid()
    if (payload.title !== undefined) text(payload.title, 240)
    if (payload.document !== undefined) { text(payload.document, 512); if (!payload.document || payload.document.startsWith('/') || payload.document.includes('\\') || payload.document.split('/').some(part => !part || part === '.' || part === '..')) invalid() }
    if (payload.chrome !== undefined && !['host', 'frameless', 'native'].includes(payload.chrome)) invalid()
    for (const name of ['x', 'y']) if (payload[name] !== undefined && (!Number.isInteger(payload[name]) || payload[name] < -32768 || payload[name] > 32768)) invalid()
    for (const name of ['width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight']) if (payload[name] !== undefined && (!Number.isInteger(payload[name]) || payload[name] < 1 || payload[name] > 32768)) invalid()
    if (payload.minWidth !== undefined && payload.maxWidth !== undefined && payload.minWidth > payload.maxWidth) invalid()
    if (payload.minHeight !== undefined && payload.maxHeight !== undefined && payload.minHeight > payload.maxHeight) invalid()
    for (const name of ['focusable', 'alwaysOnTop', 'resizable', 'detached', 'showInactive']) if (payload[name] !== undefined && typeof payload[name] !== 'boolean') invalid()
    if (payload.dock !== undefined && payload.dock !== 'right') invalid()
  } else if (method === 'window.show' || method === 'window.hide' || method === 'window.close') { exact(payload, ['id']); key(payload.id) }
  else if (method === 'window.setBounds') {
    exact(payload, ['id', 'x', 'y', 'width', 'height']); key(payload.id)
    for (const name of ['x', 'y']) if (!Number.isInteger(payload[name]) || payload[name] < -32768 || payload[name] > 32768) invalid()
    for (const name of ['width', 'height']) if (!Number.isInteger(payload[name]) || payload[name] < 1 || payload[name] > 32768) invalid()
  } else if (method === 'window.setAlwaysOnTop') { exact(payload, ['id', 'enabled']); key(payload.id); if (typeof payload.enabled !== 'boolean') invalid() }
  else if (method === 'window.postMessage') { exact(payload, ['targetId', 'data']); key(payload.targetId); jsonValue(payload.data) }
  else { exact(payload, ['text']); text(payload.text, 65536) }
  return { method, payload }
}
export function validateCapabilityResult(method, result) {
  validateRequestInput(method, result)
  if (method === 'system.mediaTranscode') { if (result !== null) { exact(result, ['path']); text(result.path, 32768) } }
  else if (method === 'system.browserOpen') { exact(result, ['id']); text(result.id, 80) }
  else if (method === 'system.browserStep') { if (result !== null) text(result, 15000000) }
  else if (method === 'system.imageTransform') {
    exact(result, ['dataUrl', 'width', 'height', 'bytes']); text(result.dataUrl, 15000000)
    if (!/^data:image\/(png|jpeg);base64,[a-z0-9+/]+={0,2}$/iu.test(result.dataUrl)) invalid()
    for (const n of [result.width, result.height, result.bytes]) if (!Number.isSafeInteger(n) || n < 1) invalid()
  } else if (method === 'tasks.request') { if (!result || typeof result !== 'object' || typeof result.code !== 'string') invalid(); jsonValue(result) }
  else if (method === 'tasks.list') { if (!Array.isArray(result)) invalid(); jsonValue(result) }
  else if (method === 'tasks.remove') { if (typeof result !== 'boolean') invalid() }
  else if (method === 'system.getDisplays') {
    if (!Array.isArray(result) || !result.length || result.length > 32) invalid()
    const ids = new Set()
    for (const display of result) {
      exact(display, ['id', 'label', 'bounds', 'workArea', 'scaleFactor', 'rotation', 'primary'])
      text(display.id, 128); text(display.label, 256)
      if (!display.id || ids.has(display.id)) invalid()
      ids.add(display.id)
      for (const rect of [display.bounds, display.workArea]) {
        exact(rect, ['x', 'y', 'width', 'height'])
        if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0) invalid()
      }
      if (!Number.isFinite(display.scaleFactor) || display.scaleFactor <= 0 || display.scaleFactor > 8
        || ![0, 90, 180, 270].includes(display.rotation) || typeof display.primary !== 'boolean') invalid()
    }
  } else if (method === 'system.captureScreen') { text(result, 15000000); if (!/^data:image\/png;base64,[a-z0-9+/]+={0,2}$/iu.test(result)) invalid() }
  else if (method === 'system.captureRegion') {
    if (!result || typeof result !== 'object' || Array.isArray(result)) invalid()
    if (result.status === 'cancelled') {
      exact(result, ['status'])
    } else if (result.status === 'captured') {
      exact(result, ['status', 'captureId', 'filePath', 'width', 'height'])
      if (typeof result.captureId !== 'string' || !CAPTURE_ID_RE.test(result.captureId)) invalid()
      validateSafeLocalFilePath(result.filePath, 4096)
      if (!/\.png$/iu.test(result.filePath)) invalid()
      if (!Number.isSafeInteger(result.width) || !Number.isSafeInteger(result.height)
        || result.width < 1 || result.height < 1
        || result.width > CAPTURE_MAX_SIDE || result.height > CAPTURE_MAX_SIDE
        || result.width * result.height > CAPTURE_MAX_PIXELS) invalid()
    } else {
      invalid()
    }
  }
  else if (method === 'system.releaseCapture') {
    if (result !== null) invalid()
  }
  else if (method === 'system.getCursorPoint') {
    exact(result, ['x', 'y'])
    if (!Number.isSafeInteger(result.x) || !Number.isSafeInteger(result.y)
      || result.x < -32768 || result.x > 32768 || result.y < -32768 || result.y > 32768) invalid()
  }
  else if (method === 'system.getPixelColor') {
    exact(result, ['hex', 'r', 'g', 'b', 'x', 'y'])
    if (typeof result.hex !== 'string' || !/^#[0-9A-F]{6}$/.test(result.hex)) invalid()
    for (const c of [result.r, result.g, result.b]) if (!Number.isSafeInteger(c) || c < 0 || c > 255) invalid()
    if (!Number.isSafeInteger(result.x) || !Number.isSafeInteger(result.y)
      || result.x < -32768 || result.x > 32768 || result.y < -32768 || result.y > 32768) invalid()
  }
  else if (method === 'host.info') {
    exact(result, ['appName', 'appVersion', 'protocolMajor', 'platform', 'arch', 'supportedCapabilities', 'isDarkColors'])
    text(result.appName, 128); text(result.appVersion, 64); text(result.platform, 32); text(result.arch, 32)
    if (!Number.isSafeInteger(result.protocolMajor) || result.protocolMajor < 1) invalid()
    if (typeof result.isDarkColors !== 'boolean') invalid()
    if (!Array.isArray(result.supportedCapabilities) || result.supportedCapabilities.length > 64) invalid()
    for (const cap of result.supportedCapabilities) text(cap, 64)
  }
  else if (method === 'host.capabilities') {
    exact(result, ['required', 'optional', 'granted', 'supportedMethods'])
    for (const field of ['required', 'optional', 'granted', 'supportedMethods']) {
      if (!Array.isArray(result[field]) || result[field].length > 64) invalid()
      for (const item of result[field]) {
        text(item, 64)
        if (!item) invalid()
      }
    }
  }
  else if (method === 'clipboard.readText') text(result, 524288)
  else if (method === 'clipboard.readImage') { if (result !== null) { text(result, 15000000); if (!/^data:image\/png;base64,[a-z0-9+/]+={0,2}$/iu.test(result)) invalid() } }
  else if (method === 'clipboard.readFiles') { if (!Array.isArray(result)) invalid(); for (const path of result) text(path, 32768) }
  else if (method === 'clipboard.history') {
    exact(result, ['entries', 'hasMore', 'latestSeq'])
    if (!Array.isArray(result.entries) || result.entries.length > 50
      || typeof result.hasMore !== 'boolean'
      || !Number.isSafeInteger(result.latestSeq) || result.latestSeq < 0) invalid()
    for (const item of result.entries) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) invalid()
      const allowed = ['seq', 'kind', 'capturedAt', 'sourceApp', 'text', 'paths', 'width', 'height']
      if (!['seq', 'kind', 'capturedAt'].every(k => Object.hasOwn(item, k))
        || Object.keys(item).some(k => !allowed.includes(k))) invalid()
      if (!Number.isSafeInteger(item.seq) || item.seq < 1
        || !['text', 'image', 'files'].includes(item.kind)
        || !Number.isSafeInteger(item.capturedAt) || item.capturedAt < 0) invalid()
      if (item.sourceApp !== undefined) text(item.sourceApp, 256)
      if (item.text !== undefined) text(item.text, 800_000)
      if (item.paths !== undefined) {
        if (!Array.isArray(item.paths) || item.paths.length > 256) invalid()
        for (const p of item.paths) text(p, 32768)
      }
      if (item.width !== undefined && (!Number.isSafeInteger(item.width) || item.width < 0 || item.width > 65536)) invalid()
      if (item.height !== undefined && (!Number.isSafeInteger(item.height) || item.height < 0 || item.height > 65536)) invalid()
    }
  }
  else if (method === 'clipboard.readHistoryImage') {
    if (result !== null) {
      text(result, 15000000)
      if (!/^data:image\/png;base64,[a-z0-9+/]+={0,2}$/iu.test(result)) invalid()
    }
  }
  else if (method === 'files.select') {
    if (result === null) return
    if (typeof result === 'string') { text(result, 32768); return }
    if (!Array.isArray(result)) invalid()
    for (const path of result) text(path, 32768)
  }
  else if (method === 'files.saveText') {
    if (!result || typeof result !== 'object' || Array.isArray(result)) invalid()
    if (result.status === 'saved') {
      exact(result, ['status', 'bytesWritten'])
      if (!Number.isSafeInteger(result.bytesWritten) || result.bytesWritten < 0 || result.bytesWritten > SAVE_TEXT_MAX_BYTES) invalid()
    } else if (result.status === 'cancelled') {
      exact(result, ['status'])
    } else if (result.status === 'failed') {
      exact(result, ['status', 'code'])
      if (typeof result.code !== 'string' || !SAVE_TEXT_FAILURE_CODES.includes(result.code)) invalid()
    } else {
      invalid()
    }
  }
  else if (method === 'files.getIcon') {
    if (result !== null) {
      exact(result, ['dataUrl'])
      text(result.dataUrl, 65536)
      if (!/^data:image\/png;base64,[a-z0-9+/]+={0,2}$/iu.test(result.dataUrl)) invalid()
    }
  }
  else if (method === 'files.getKnownPath') {
    text(result, 32768)
    if (!result.trim()) invalid()
  }
  else if (method === 'context.currentFolder' || method === 'context.currentBrowserUrl') {
    if (result !== null) {
      text(result, 2048)
      if (!result.trim()) invalid()
    }
  }
  else if (method === 'context.current') {
    validateInvocationContext(result)
  } else if (method === 'context.activeWindow') {
    if (result !== null) {
      exact(result, ['processName', 'className', 'title', 'pid', 'rect'])
      text(result.processName, 256); text(result.className, 256); text(result.title, 1024)
      if (!Number.isSafeInteger(result.pid) || result.pid < 0) invalid()
      exact(result.rect, ['x', 'y', 'width', 'height'])
      if (![result.rect.x, result.rect.y, result.rect.width, result.rect.height].every(Number.isSafeInteger)
        || result.rect.width < 0 || result.rect.height < 0) invalid()
    }
  } else if (method === 'shortcuts.current') {
    if (result !== null) text(result, 80)
  } else if (method === 'config.get') {
    if (!result || typeof result !== 'object' || Array.isArray(result) || Object.keys(result).length > 64) invalid()
    for (const [name, value] of Object.entries(result)) { key(name); if (!['string', 'boolean', 'number'].includes(typeof value)) invalid() }
    jsonValue(result)
  } else if (method === 'ai.complete') { exact(result, ['text']); text(result.text, 32768) }
  else if (method === 'ai.stream') { exact(result, ['text']); text(result.text, 65536) }
  else if (method === 'ai.models') {
    if (!Array.isArray(result) || result.length > 32) invalid()
    for (const item of result) {
      exact(item, ['id', 'providerId', 'providerName', 'configured'])
      text(item.id, 120); text(item.providerId, 64); text(item.providerName, 128)
      if (typeof item.configured !== 'boolean') invalid()
    }
  }
  else if (method === 'subInput.getText') text(result, 1024)
  else if (method.startsWith('subInput.') || method.startsWith('search.') || method.startsWith('window.') && method !== 'window.create') { if (result !== null) invalid() }
  else if (method === 'window.create') { exact(result, ['id']); key(result.id) }
  else if (method === 'storage.get') jsonValue(result)
  else if (method === 'storage.list') { if (!Array.isArray(result) || result.some(item => { try { key(item); return false } catch { return true } })) invalid() }
  else if (method === 'storage.secrets.get') { if (result !== null) text(result, 4096) }
  else if (method === 'storage.secrets.list') { if (!Array.isArray(result) || result.some(item => { try { secretKey(item); return false } catch { return true } })) invalid() }
  else if (method === 'storage.files.list') {
    if (!Array.isArray(result) || result.length > 256) invalid()
    const seen = new Set()
    for (const item of result) {
      exact(item, ['path', 'size']); relativePath(item.path)
      if (!Number.isSafeInteger(item.size) || item.size < 0 || item.size > 4 * 1024 * 1024 || seen.has(item.path)) invalid()
      seen.add(item.path)
    }
  } else if (method === 'storage.files.read') { if (result !== null) base64(result) }
  else if (method === 'storage.backup.export') backup(result)
  else if (result !== null) invalid()
}
