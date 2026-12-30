import { ERROR_CODES, validateRequestInput } from './protocol.mjs'
import { validateCapabilityRequest, validateCapabilityResult } from './capability-methods.mjs'

function safeError(code) {
  const error = new Error(code === 'CANCELLED' ? 'WebTools call cancelled' : 'WebTools bridge unavailable')
  error.name = 'WebToolsError'
  error.code = ERROR_CODES.includes(code) ? code : 'INTERNAL_ERROR'
  error.retryable = false
  return error
}

function encodeBytes(value) {
  let bytes
  if (value instanceof Uint8Array) bytes = value
  else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value)
  else throw new TypeError('Expected Uint8Array or ArrayBuffer')
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  return btoa(binary)
}

function decodeBytes(value) {
  if (value === null) return null
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let offset = 0; offset < binary.length; offset += 0x8000) {
    const end = Math.min(offset + 0x8000, binary.length)
    for (let index = offset; index < end; index++) bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

// Internal transport seam, deliberately absent from package exports/public client.
export function createBridgeConnection(facade) {
  const available = facade && typeof facade.getReady === 'function' && typeof facade.submit === 'function' && typeof facade.onClose === 'function'
  const listeners = new Set()
  const eventListeners = new Map()
  const pending = new Set()
  const lifecycleState = new Map()
  let lifecycleSubscription
  let prepareShowSubscription
  let initialized
  let prepareShowEventsAvailable = false
  // 剪贴板订阅三端不变量（SDK 侧）：
  // I1. 只要本客户端存在监听者且同步成功，clipboardSubscribed === true 与宿主订阅态一致；
  // I2. 监听者清空后必须向宿主退订并置 clipboardSubscribed = false；
  // I3. subscribe/unsubscribe RPC 失败时必须回滚保持调用前的 clipboardSubscribed，且清除调度锁以便后续重试不被短路。
  let clipboardSubscribed = false
  let clipboardSyncScheduled = false
  let clipboardSyncChain = Promise.resolve()
  function syncClipboardSubscription() {
    if (clipboardSyncScheduled) return
    clipboardSyncScheduled = true
    // 通过微任务合并同一事件循环内的注册与退订，避免同步 onChange + off 触发无意义 RPC
    clipboardSyncChain = clipboardSyncChain.then(async () => {
      clipboardSyncScheduled = false
      const desired = !closed && (eventListeners.get('clipboard.changed')?.size ?? 0) > 0
      if (desired === clipboardSubscribed) return
      await ready
      const target = !closed && (eventListeners.get('clipboard.changed')?.size ?? 0) > 0
      if (target === clipboardSubscribed) return
      const previous = clipboardSubscribed
      try {
        await capability(target ? 'clipboard.subscribe' : 'clipboard.unsubscribe', null)
        clipboardSubscribed = target
      } catch {
        // I3：同步失败必须回滚至调用前状态，不短路后续重试
        clipboardSubscribed = previous
        clipboardSyncScheduled = false
        return
      }
      // 若同步在途期间本地监听状态再次变化，立即排程下一轮对齐以守住 I1/I2
      const after = !closed && (eventListeners.get('clipboard.changed')?.size ?? 0) > 0
      if (after !== clipboardSubscribed) syncClipboardSubscription()
    }).catch(() => { clipboardSyncScheduled = false })
  }
  function enableLifecycle() {
    lifecycleSubscription ??= capability('lifecycle.subscribe', null).then(() => undefined)
    lifecycleSubscription.catch(() => {})
    return lifecycleSubscription
  }
  function enablePrepareShow() {
    if (!prepareShowEventsAvailable || closed) return
    prepareShowSubscription ??= capability('lifecycle.prepareSubscribe', null).then(() => undefined)
    prepareShowSubscription.catch(() => { prepareShowSubscription = undefined })
  }
  let closed = false
  let unsubscribe = () => {}
  let unsubscribeHostEvents = () => {}
  let taskEventsAvailable = false
  let nextStreamId = 0
  const streamListeners = new Map()
  function dispose() {
    if (closed) return
    closed = true
    unsubscribe()
    unsubscribeHostEvents()
    for (const cancel of [...pending]) cancel('RUNTIME_CLOSED')
    for (const listener of [...listeners]) { try { listener() } catch { /* Keep SDK cleanup independent of Plugin callback errors. */ } }
    listeners.clear()
    eventListeners.clear()
    lifecycleState.clear()
  }
  if (available) unsubscribe = facade.onClose(dispose)
  if (available && typeof facade.onEvent === 'function') {
    const removeInput = facade.onEvent('subInput.change', payload => {
      if (payload && typeof payload === 'object' && typeof payload.value === 'string' && Number.isSafeInteger(payload.revision)) dispatchEvent('subInput.change', payload.value, payload.revision)
    })
    const removeSelection = facade.onEvent('search.result-selected', payload => {
      if (payload && typeof payload === 'object' && typeof payload.id === 'string' && typeof payload.query === 'string' && Number.isSafeInteger(payload.revision) && payload.item && typeof payload.item === 'object') {
        dispatchEvent('search.result-selected', Object.freeze({ id: payload.id, query: payload.query, revision: payload.revision, item: Object.freeze({ ...payload.item }) }))
      }
    })
    let removeTasks = () => {}
    try { removeTasks = facade.onEvent('tasks.trigger', payload => {
      const listener = [...(eventListeners.get('tasks.trigger') ?? [])][0]
      Promise.resolve().then(() => { if (!listener) throw new Error('No task callback registered'); return listener(Object.freeze({ ...payload })) })
        .then(() => capability('tasks.complete', { executionId: payload.executionId, error: null }),
          error => capability('tasks.complete', { executionId: payload.executionId, error: String(error?.message ?? error).slice(0, 1024) }))
        .catch(() => {})
    }); taskEventsAvailable = true } catch { /* Pre-P5 preload allowlists reject this optional event. */ }
    let removeContext = () => {}
    try { removeContext = facade.onEvent('context.changed', () => dispatchEvent('context.changed')) } catch { /* Older hosts do not expose this event. */ }
    let removeLifecycle = () => {}
    try { removeLifecycle = facade.onEvent('lifecycle.changed', payload => {
      if (!payload || !['enter', 'show', 'hide'].includes(payload.phase)) return
      const event = Object.freeze({ ...payload })
      lifecycleState.set(event.phase === 'enter' ? 'enter' : 'visibility', event)
      dispatchEvent(`lifecycle.${event.phase}`, event)
    }) } catch { /* Older hosts have no lifecycle event stream. */ }
    let removePrepareShow = () => {}
    try {
      removePrepareShow = facade.onEvent('lifecycle.prepareShow', payload => {
        if (!payload || typeof payload !== 'object' || typeof payload.prepareId !== 'string' || !payload.prepareId) return
        const event = Object.freeze({
          featureId: payload.featureId,
          generation: payload.generation,
          entryCount: payload.entryCount,
        })
        const currentListeners = [...(eventListeners.get('lifecycle.prepareShow') ?? [])]
        Promise.allSettled(currentListeners.map(listener => Promise.resolve().then(() => listener(event))))
          .finally(() => {
            if (closed) return
            capability('lifecycle.prepareComplete', { prepareId: payload.prepareId }).catch(() => {})
          })
      })
      prepareShowEventsAvailable = true
    } catch { /* Older hosts/preloads do not expose lifecycle.prepareShow. */ }
    let removeWindowMessage = () => {}
    let removeWindowClosed = () => {}
    let removeClipboardChanged = () => {}
    let removeAIStream = () => {}
    if (facade.capabilityNamespaces?.includes('windows')) {
      removeWindowMessage = facade.onEvent('window.message', payload => dispatchEvent('window.message', payload))
      removeWindowClosed = facade.onEvent('window.closed', payload => dispatchEvent('window.closed', payload.id))
    }
    if (facade.capabilityNamespaces?.includes('clipboard')) {
      try {
        removeClipboardChanged = facade.onEvent('clipboard.changed', payload => {
          if (payload && typeof payload === 'object') {
            dispatchEvent('clipboard.changed', Object.freeze({ ...payload, ...(Array.isArray(payload.paths) ? { paths: Object.freeze([...payload.paths]) } : {}) }))
          }
        })
      } catch { /* Older hosts do not expose clipboard change events. */ }
    }
    if (facade.capabilityNamespaces?.includes('ai')) {
      try {
        removeAIStream = facade.onEvent('ai.stream', payload => {
          if (!payload || typeof payload !== 'object' || typeof payload.streamId !== 'string') return
          const listener = streamListeners.get(payload.streamId)
          if (!listener) return
          const chunk = Object.freeze({
            ...(typeof payload.delta === 'string' ? { delta: payload.delta } : {}),
            ...(typeof payload.done === 'boolean' ? { done: payload.done } : {}),
          })
          try { listener(chunk) } catch {}
        })
      } catch { /* Older hosts do not expose AI stream events. */ }
    }
    unsubscribeHostEvents = () => { removeTasks(); removeInput(); removeSelection(); removeContext(); removeLifecycle(); removePrepareShow(); removeWindowMessage(); removeWindowClosed(); removeClipboardChanged(); removeAIStream() }
  }
  const ready = Promise.resolve().then(async () => {
    if (!available) throw safeError('NOT_AVAILABLE')
    const outcome = await facade.getReady()
    if (outcome?.accepted !== true) throw safeError(outcome?.error?.code ?? 'NOT_AVAILABLE')
    if (closed) throw safeError('RUNTIME_CLOSED')
  }).catch(error => { throw safeError(error?.code ?? 'NOT_AVAILABLE') })
  ready.catch(() => {}) // Connection may be created before the caller awaits ready.
  const namespaces = Array.isArray(facade?.capabilityNamespaces) ? facade.capabilityNamespaces : []
  async function capability(method, payload, options) {
    if (method.startsWith('tasks.') && !taskEventsAvailable) throw safeError('NOT_AVAILABLE')
    try { validateCapabilityRequest(method, payload) } catch (error) { throw safeError(error.code ?? 'INVALID_REQUEST') }
    const result = await request(method, payload, options)
    try { validateCapabilityResult(method, result) } catch { throw safeError('INTERNAL_ERROR') }
    if (method === 'context.activeWindow') {
      if (result === null) return null
      return Object.freeze({ ...result, ...(result.rect && typeof result.rect === 'object' ? { rect: Object.freeze({ ...result.rect }) } : {}) })
    }
    if (method === 'context.current' || method === 'system.getCursorPoint' || method === 'system.getPixelColor' || method === 'system.captureRegion' || method === 'files.getIcon' || method === 'files.saveText') return result === null ? null : Object.freeze({ ...result })
    if (method === 'host.info') return Object.freeze({ ...result, supportedCapabilities: Object.freeze([...result.supportedCapabilities]) })
    if (method === 'host.capabilities') {
      return Object.freeze({
        required: Object.freeze([...result.required]),
        optional: Object.freeze([...result.optional]),
        granted: Object.freeze([...result.granted]),
        supportedMethods: Object.freeze([...result.supportedMethods]),
      })
    }
    return ['system.pasteText', 'system.pasteImage', 'system.pasteFiles', 'system.pasteClipboard', 'system.keyboardTap', 'system.typeText', 'system.mouseMove', 'system.mouseClick', 'system.notify', 'system.releaseCapture', 'clipboard.writeImage', 'clipboard.writeFiles', 'clipboard.subscribe', 'clipboard.unsubscribe', 'files.openPath', 'files.showInFolder', 'files.trash', 'files.startDrag', 'external.open', 'host.hideWindow', 'host.returnToLauncher', 'host.redirect', 'config.set', 'storage.set', 'storage.delete', 'storage.secrets.set', 'storage.secrets.delete', 'storage.files.write', 'storage.files.delete', 'storage.backup.import', 'clipboard.write', 'subInput.show', 'subInput.hide', 'subInput.setText', 'subInput.focus', 'subInput.releaseFocus', 'search.results.update', 'search.results.clear'].includes(method) ? undefined : result
  }
  const publicClient = Object.freeze({ ready,
    tasks: Object.freeze({
      request: (input, options) => capability('tasks.request', input, options),
      list: options => capability('tasks.list', null, options),
      remove: (code, options) => capability('tasks.remove', { code }, options),
      onTrigger(listener) {
        if (!taskEventsAvailable) throw safeError('NOT_AVAILABLE')
        if (eventListeners.get('tasks.trigger')?.size) throw new TypeError('Only one task callback may be registered')
        const off = subscribe('tasks.trigger', listener)
        ready.then(() => capability('tasks.subscribe', null)).catch(() => {})
        return off
      },
    }),
    lifecycle: Object.freeze({
      get ready() { return enableLifecycle() },
      onInitialize(listener) {
        if (typeof listener !== 'function') throw new TypeError('Invalid lifecycle listener')
        let active = true
        ready.then(() => { if (active && !closed) { try { listener() } catch {} } }, () => {})
        return () => { active = false }
      },
      onEnter: listener => subscribeLifecycle('enter', listener),
      markInitialized() {
        // Only the plugin knows when async imports and first-show registration are complete.
        return initialized ??= ready.then(async () => {
          if (closed || !prepareShowEventsAvailable || eventListeners.get('lifecycle.prepareShow')?.size) return
          await capability('lifecycle.prepareSkip', null)
        }).catch(() => {}) // Older preloads keep their normal bounded wait.
      },
      onPrepareShow(listener) {
        if (typeof listener !== 'function') throw new TypeError('Invalid lifecycle listener')
        if (closed) return () => {}
        const subscriptions = eventListeners.get('lifecycle.prepareShow') ?? new Set()
        if (subscriptions.size >= 4) throw safeError('LIMIT_EXCEEDED')
        subscriptions.add(listener)
        eventListeners.set('lifecycle.prepareShow', subscriptions)
        enablePrepareShow()
        return () => {
          subscriptions.delete(listener)
          if (!subscriptions.size) eventListeners.delete('lifecycle.prepareShow')
        }
      },
      onShow: listener => subscribeLifecycle('show', listener),
      onHide: listener => subscribeLifecycle('hide', listener),
      onClose: listener => publicClient.onClose(listener),
    }),
    context: Object.freeze({
      current: options => capability('context.current', null, options),
      activeWindow: options => capability('context.activeWindow', null, options),
      currentFolder: options => capability('context.currentFolder', null, options),
      currentBrowserUrl: options => capability('context.currentBrowserUrl', null, options),
      onChange: listener => subscribe('context.changed', listener),
    }),
    shortcuts: Object.freeze({ current: options => capability('shortcuts.current', null, options) }),
    config: Object.freeze({ get: options => capability('config.get', null, options),
      set: (key, value, options) => capability('config.set', { key, value }, options) }),
    storage: Object.freeze({ list: (prefix = '', options) => capability('storage.list', { prefix }, options), get: (key, options) => capability('storage.get', { key }, options),
      set: (key, value, options) => capability('storage.set', { key, value }, options),
      delete: (key, options) => capability('storage.delete', { key }, options),
      files: Object.freeze({
        list: (prefix = '', options) => capability('storage.files.list', { prefix }, options),
        read: async (path, options) => decodeBytes(await capability('storage.files.read', { path }, options)),
        write: (path, data, options) => capability('storage.files.write', { path, data: encodeBytes(data) }, options),
        delete: (path, options) => capability('storage.files.delete', { path }, options),
      }),
      backup: Object.freeze({
        export: options => capability('storage.backup.export', null, options),
        import: (value, options) => capability('storage.backup.import', { backup: value }, options),
      }),
      secrets: Object.freeze({
        get: (key, options) => capability('storage.secrets.get', { key }, options),
        set: (key, value, options) => capability('storage.secrets.set', { key, value }, options),
        delete: (key, options) => capability('storage.secrets.delete', { key }, options),
        list: options => capability('storage.secrets.list', null, options),
      }),
    }),
    ...(namespaces.includes('ai') ? { ai: Object.freeze({
      complete: (input, options) => capability('ai.complete', input, options),
      models: async options => Object.freeze((await capability('ai.models', null, options)).map(item => Object.freeze({ ...item }))),
      async stream(params, onChunk, options) {
        if (typeof onChunk !== 'function') throw new TypeError('Invalid AI stream listener')
        const streamId = `s-${++nextStreamId}`
        streamListeners.set(streamId, onChunk)
        try {
          const payload = {
            prompt: params?.prompt,
            streamId,
            ...(params?.model !== undefined ? { model: params.model } : {}),
          }
          const result = await capability('ai.stream', payload, options)
          return Object.freeze({ ...result })
        } finally {
          streamListeners.delete(streamId)
        }
      },
    }) } : {}),
    ...(namespaces.includes('clipboard') ? { clipboard: Object.freeze({
      readText: options => capability('clipboard.readText', null, options),
      writeText: (text, options) => capability('clipboard.write', { text }, options),
      readImage: options => capability('clipboard.readImage', null, options),
      writeImage: (dataUrl, options) => capability('clipboard.writeImage', { dataUrl }, options),
      readFiles: options => capability('clipboard.readFiles', null, options),
      writeFiles: (paths, options) => capability('clipboard.writeFiles', { paths }, options),
      history: (input = {}, options) => capability('clipboard.history', input, options),
      readHistoryImage: (seq, input = {}, options) => capability('clipboard.readHistoryImage', { seq, ...(input?.thumbnail !== undefined ? { thumbnail: input.thumbnail } : {}) }, options),
      onChange(listener) {
        const off = subscribe('clipboard.changed', listener)
        if (!closed && (eventListeners.get('clipboard.changed')?.size ?? 0) > 0) {
          syncClipboardSubscription()
        }
        return () => {
          off()
          if (!closed && (eventListeners.get('clipboard.changed')?.size ?? 0) === 0) {
            syncClipboardSubscription()
          }
        }
      },
    }) } : {}),
    ...(namespaces.includes('system') ? { system: Object.freeze({ media: Object.freeze({ transcode: (input, options) => capability('system.mediaTranscode', input, options) }), browser: Object.freeze({ open: (url, options) => capability('system.browserOpen', { url }, options), step: (input, options) => capability('system.browserStep', input, options), close: (id, options) => capability('system.browserClose', { id }, options) }), image: Object.freeze({ transform: (input, options) => capability('system.imageTransform', { quality: 85, ...input }, options) }), notify: (title, body = '', options) => capability('system.notify', { title, body }, options), pasteText: (text, options) => capability('system.pasteText', options?.mode === undefined ? { text } : { text, mode: options.mode }, options), pasteImage: (dataUrl, options) => capability('system.pasteImage', options?.mode === undefined ? { dataUrl } : { dataUrl, mode: options.mode }, options), pasteFiles: (paths, options) => capability('system.pasteFiles', options?.mode === undefined ? { paths } : { paths, mode: options.mode }, options), pasteClipboard: options => capability('system.pasteClipboard', options?.mode === undefined ? null : { mode: options.mode }, options), keyboardTap: (key, modifiers, options) => capability('system.keyboardTap', modifiers === undefined ? { key } : { key, modifiers }, options), typeText: (text, options) => capability('system.typeText', { text }, options), mouseMove: (x, y, options) => capability('system.mouseMove', { x, y }, options), mouseClick: (input, options) => capability('system.mouseClick', input === undefined ? null : input, options), getCursorPoint: options => capability('system.getCursorPoint', null, options), getPixelColor: (x, y, options) => capability('system.getPixelColor', { x, y }, options), getDisplays: options => capability('system.getDisplays', null, options), captureScreen: (input = {}, options) => capability('system.captureScreen', input, options), captureRegion: (input = {}, options) => capability('system.captureRegion', input, options), releaseCapture: (captureId, options) => capability('system.releaseCapture', { captureId }, options) }) } : {}),
    ...(namespaces.includes('files') ? { files: Object.freeze({
      select: (input = {}, options) => {
        if (input?.mode === 'save') {
          const payload = { mode: 'save' }
          if (input.defaultPath !== undefined) payload.defaultPath = input.defaultPath
          if (input.filters !== undefined) payload.filters = input.filters
          if (input.title !== undefined) payload.title = input.title
          return capability('files.select', payload, options)
        }
        const payload = { kind: input?.kind ?? 'file', multiple: input?.multiple ?? false }
        if (input?.mode !== undefined) payload.mode = input.mode
        if (input?.filters !== undefined) payload.filters = input.filters
        if (input?.title !== undefined) payload.title = input.title
        return capability('files.select', payload, options)
      },
      saveText: (input, options) => capability(
        'files.saveText',
        input?.suggestedName === undefined ? { text: input?.text } : { text: input.text, suggestedName: input.suggestedName },
        options,
      ),
      openPath: (path, options) => capability('files.openPath', { path }, options),
      showInFolder: (path, options) => capability('files.showInFolder', { path }, options),
      trash: (path, options) => capability('files.trash', { path }, options),
      getIcon: (path, options) => capability('files.getIcon', { path }, options),
      getKnownPath: (name, options) => capability('files.getKnownPath', { name }, options),
      startDrag: (input, options) => capability('files.startDrag', input?.icon === undefined ? { files: input?.files } : { files: input.files, icon: input.icon }, options),
    }) } : {}),
    ...(namespaces.includes('external') ? { external: Object.freeze({
      open: (url, options) => capability('external.open', { url }, options),
    }) } : {}),
    host: Object.freeze({
      info: options => capability('host.info', null, options),
      capabilities: options => capability('host.capabilities', null, options),
      hideWindow: options => capability('host.hideWindow', null, options),
      returnToLauncher: options => capability('host.returnToLauncher', null, options),
      redirect: (input, options) => capability('host.redirect', input, options),
    }),
    ...(namespaces.includes('windows') ? { windows: Object.freeze({
      currentId: facade.windowId ?? 'main',
      create: (input = {}, options) => capability('window.create', input, options),
      show: (id, options) => capability('window.show', { id }, options),
      hide: (id, options) => capability('window.hide', { id }, options),
      close: (id, options) => capability('window.close', { id }, options),
      setBounds: (id, bounds, options) => capability('window.setBounds', { id, ...bounds }, options),
      setAlwaysOnTop: (id, enabled, options) => capability('window.setAlwaysOnTop', { id, enabled }, options),
      postMessage: (targetId, data, options) => capability('window.postMessage', { targetId, data }, options),
      onMessage: listener => subscribe('window.message', listener),
      onClosed: listener => subscribe('window.closed', listener),
    }) } : {}),
    subInput: Object.freeze({
      show: ({ placeholder = '搜索' } = {}, options) => capability('subInput.show', { placeholder }, options),
      hide: options => capability('subInput.hide', null, options),
      getText: options => capability('subInput.getText', null, options),
      setText: (text, options) => capability('subInput.setText', { text }, options),
      focus: options => capability('subInput.focus', null, options),
      releaseFocus: options => capability('subInput.releaseFocus', null, options),
      onChange: listener => subscribe('subInput.change', listener),
    }),
    results: Object.freeze({
      update: ({ query, revision, items, loading = false, error }, options) => capability('search.results.update', { query, revision, items, loading, ...(error === undefined ? {} : { error }) }, options),
      clear: (query, revision, options) => capability('search.results.clear', { query, revision }, options),
      onSelect: listener => subscribe('search.result-selected', listener),
    }),
    onClose(listener) {
    if (typeof listener !== 'function') throw new TypeError('Invalid close listener')
    if (closed) { listener(); return () => {} }
    if (listeners.size >= 4) throw safeError('LIMIT_EXCEEDED')
    const subscription = () => listener()
    listeners.add(subscription)
    return () => { listeners.delete(subscription) }
  } })
  function subscribeLifecycle(phase, listener) {
    const off = subscribe(`lifecycle.${phase}`, listener)
    if (!closed) enableLifecycle()
    const latest = lifecycleState.get(phase === 'enter' ? 'enter' : 'visibility')
    if (!closed && latest?.phase === phase) { try { listener(latest) } catch {} }
    return off
  }
  function subscribe(event, listener) {
    if (typeof listener !== 'function') throw new TypeError('Invalid search event listener')
    if (closed) return () => {}
    const subscriptions = eventListeners.get(event) ?? new Set()
    if (subscriptions.size >= 8) throw safeError('LIMIT_EXCEEDED')
    subscriptions.add(listener); eventListeners.set(event, subscriptions)
    return () => { subscriptions.delete(listener); if (!subscriptions.size) eventListeners.delete(event) }
  }
  function dispatchEvent(event, ...args) {
    for (const listener of [...(eventListeners.get(event) ?? [])]) {
      try { listener(...args) } catch { /* A plugin callback cannot break host event delivery. */ }
    }
  }
  function request(method, payload, { signal } = {}) {
    return new Promise((resolve, reject) => {
      let settled = false
      let handle
      function finish(error, value) {
        if (settled) return
        settled = true; pending.delete(cancel); signal?.removeEventListener('abort', aborted)
        if (error) reject(safeError(error)); else resolve(value)
      }
      function cancel(code) { finish(code); if (handle) { try { handle.cancel() } catch {} } }
      const aborted = () => cancel('CANCELLED')
      if (signal?.aborted) { finish('CANCELLED'); return }
      if (closed) { finish('RUNTIME_CLOSED'); return }
      try { validateRequestInput(method, payload) } catch (error) { finish(error.code ?? 'INVALID_REQUEST'); return }
      pending.add(cancel)
      signal?.addEventListener('abort', aborted, { once: true })
      ready.then(() => {
        if (settled) return
        if (closed || signal?.aborted) { cancel(closed ? 'RUNTIME_CLOSED' : 'CANCELLED'); return }
        try {
          handle = facade.submit(method, payload)
          Promise.resolve(handle.response).then(outcome => {
            if (outcome?.ok === true) finish(null, outcome.result)
            else finish(outcome?.error?.code ?? 'INTERNAL_ERROR')
          }, () => finish('INTERNAL_ERROR'))
        } catch { finish('INTERNAL_ERROR') }
      }, error => finish(error.code))
    })
  }
  return Object.freeze({ publicClient, request, dispose })
}
