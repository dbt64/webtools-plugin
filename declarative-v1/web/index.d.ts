export type WebToolsErrorCode = 'INVALID_REQUEST' | 'UNAUTHORIZED' | 'PERMISSION_DENIED' | 'STALE_RUNTIME' | 'CONTEXT_EXPIRED' | 'NOT_AVAILABLE' | 'LIMIT_EXCEEDED' | 'TIMEOUT' | 'CANCELLED' | 'USER_CANCELLED' | 'RUNTIME_CLOSED' | 'INTERNAL_ERROR' | 'CONFIGURATION_NOT_DECLARED' | 'CONFIGURATION_KEY_NOT_FOUND' | 'CONFIG_INCOMPATIBLE'
export interface WebToolsError extends Error { readonly code: WebToolsErrorCode; readonly retryable: false }
export type PluginJson = null | boolean | number | string | PluginJson[] | { [key: string]: PluginJson }
export interface PluginStoredFile { readonly path: string; readonly size: number }
export interface PluginStorageBackup {
  readonly format: 'webtools-plugin-storage'
  readonly version: 1
  readonly pluginId: string
  readonly exportedAt: string
  readonly data: Readonly<Record<string, PluginJson>>
  readonly files: readonly { readonly path: string; readonly data: string }[]
}
export interface TextContext { readonly type: 'text'; readonly source: 'launcher-input' | 'clipboard' | 'selected-text'; readonly text: string }
export type InvocationContext = import('./invocation-context.mjs').InvocationContext
export type WindowContextInfo = import('./capability-methods.mjs').WindowContextInfo
export type ClipboardHistoryEntry = Readonly<import('./protocol.mjs').ClipboardHistoryEntry>
export type ClipboardHistoryQuery = import('./capability-methods.mjs').ClipboardHistoryQuery
export type ClipboardHistoryPage = import('./capability-methods.mjs').ClipboardHistoryPage
export type PluginWindowCreateOptions = import('./capability-methods.mjs').PluginWindowCreateOptions
export type PasteCallMode = import('./capability-methods.mjs').PasteCallMode
export type KeyboardModifier = import('./capability-methods.mjs').KeyboardModifier
export type MouseButton = import('./capability-methods.mjs').MouseButton
export type CursorPoint = import('./capability-methods.mjs').CursorPoint
export type PixelColorInfo = import('./capability-methods.mjs').PixelColorInfo
export type HostInfo = import('./capability-methods.mjs').HostInfo
export type HostCapabilitiesInfo = import('./capability-methods.mjs').HostCapabilitiesInfo
export type SaveTextInput = import('./capability-methods.mjs').SaveTextInput
export type SaveTextFailureCode = import('./capability-methods.mjs').SaveTextFailureCode
export type SaveTextSavedResult = import('./capability-methods.mjs').SaveTextSavedResult
export type SaveTextCancelledResult = import('./capability-methods.mjs').SaveTextCancelledResult
export type SaveTextFailedResult = import('./capability-methods.mjs').SaveTextFailedResult
export type SaveTextResult = import('./capability-methods.mjs').SaveTextResult
export type KnownSystemPathName = import('./capability-methods.mjs').KnownSystemPathName
export type AIModelInfo = import('./capability-methods.mjs').AIModelInfo
export type AIStreamChunk = import('./capability-methods.mjs').AIStreamChunk
export type FileDialogFilter = import('./capability-methods.mjs').FileDialogFilter
export type RedirectContextInput = import('./capability-methods.mjs').RedirectContextInput
export type HostRedirectInput = import('./capability-methods.mjs').HostRedirectInput
export type CaptureRegionOptions = import('./capability-methods.mjs').CaptureRegionOptions
export type CaptureRegionCapturedResult = import('./capability-methods.mjs').CaptureRegionCapturedResult
export type CaptureRegionCancelledResult = import('./capability-methods.mjs').CaptureRegionCancelledResult
export type CaptureRegionResult = import('./capability-methods.mjs').CaptureRegionResult
export interface WebToolsCallOptions { readonly signal?: AbortSignal }
export interface WebToolsPasteOptions extends WebToolsCallOptions { readonly mode?: PasteCallMode }
export interface PluginSearchResult { readonly id: string; readonly title: string; readonly description?: string; readonly icon?: string }
export interface PluginSearchSelection { readonly id: string; readonly query: string; readonly revision: number; readonly item: Required<PluginSearchResult> }
export interface ScreenDisplayInfo { readonly id: string; readonly label: string; readonly bounds: Readonly<{ x: number; y: number; width: number; height: number }>; readonly workArea: Readonly<{ x: number; y: number; width: number; height: number }>; readonly scaleFactor: number; readonly rotation: 0 | 90 | 180 | 270; readonly primary: boolean }
export type PluginLifecycleEvent = Readonly<import('./protocol.mjs').PluginLifecycleEvent>
export type PluginPrepareShowEvent = Readonly<Omit<PluginLifecycleEvent, 'phase'>>
export type TaskSchedule = import('./capability-methods.mjs').TaskSchedule
export type TaskRequest = import('./capability-methods.mjs').TaskRequest
export type TaskTrigger = Readonly<import('./protocol.mjs').ScheduledTrigger>
export interface ScheduledTask extends TaskRequest {
  readonly pluginId: string; readonly featureId: string; readonly nextRunMs: number | null; readonly createdAtMs: number
  readonly enabled: boolean; readonly running: boolean; readonly successes: number; readonly failures: number
  readonly lastRunMs: number | null; readonly lastError: string | null
}
export interface WebToolsConnection {
  readonly tasks: {
    request(input: TaskRequest, options?: WebToolsCallOptions): Promise<ScheduledTask>
    list(options?: WebToolsCallOptions): Promise<readonly ScheduledTask[]>
    remove(code: string, options?: WebToolsCallOptions): Promise<boolean>
    onTrigger(listener: (event: TaskTrigger) => void | Promise<void>): () => void
  }
  readonly lifecycle: {
    readonly ready: Promise<void>
    onInitialize(listener: () => void): () => void
    onEnter(listener: (event: PluginLifecycleEvent) => void): () => void
    /** Call after asynchronous startup and all first-show listeners have been registered. */
    markInitialized(): Promise<void>
    onPrepareShow(listener: (event: PluginPrepareShowEvent) => void | Promise<void>): () => void
    onShow(listener: (event: PluginLifecycleEvent) => void): () => void
    onHide(listener: (event: PluginLifecycleEvent) => void): () => void
    onClose(listener: () => void): () => void
  }
  readonly ready: Promise<void>
  readonly context: {
    current(options?: WebToolsCallOptions): Promise<InvocationContext | null>
    activeWindow(options?: WebToolsCallOptions): Promise<WindowContextInfo | null>
    currentFolder(options?: WebToolsCallOptions): Promise<string | null>
    currentBrowserUrl(options?: WebToolsCallOptions): Promise<string | null>
    onChange(listener: () => void): () => void
  }
  readonly shortcuts: { current(options?: WebToolsCallOptions): Promise<string | null> }
  readonly config: {
    get(options?: WebToolsCallOptions): Promise<Readonly<Record<string, string | boolean | number>>>
    set(key: string, value: string | boolean | number, options?: WebToolsCallOptions): Promise<void>
  }
  readonly storage: {
    list(prefix?: string, options?: WebToolsCallOptions): Promise<readonly string[]>
    get(key: string, options?: WebToolsCallOptions): Promise<PluginJson>
    set(key: string, value: PluginJson, options?: WebToolsCallOptions): Promise<void>
    delete(key: string, options?: WebToolsCallOptions): Promise<void>
    readonly files: {
      list(prefix?: string, options?: WebToolsCallOptions): Promise<readonly PluginStoredFile[]>
      read(path: string, options?: WebToolsCallOptions): Promise<Uint8Array | null>
      write(path: string, data: Uint8Array | ArrayBuffer, options?: WebToolsCallOptions): Promise<void>
      delete(path: string, options?: WebToolsCallOptions): Promise<void>
    }
    readonly backup: {
      export(options?: WebToolsCallOptions): Promise<PluginStorageBackup>
      import(backup: PluginStorageBackup, options?: WebToolsCallOptions): Promise<void>
    }
    readonly secrets: {
      get(key: string, options?: WebToolsCallOptions): Promise<string | null>
      set(key: string, value: string, options?: WebToolsCallOptions): Promise<void>
      delete(key: string, options?: WebToolsCallOptions): Promise<void>
      list(options?: WebToolsCallOptions): Promise<readonly string[]>
    }
  }
  readonly ai?: {
    complete(input: { prompt: string }, options?: WebToolsCallOptions): Promise<{ readonly text: string }>
    stream(params: { prompt: string; model?: string }, onChunk: (chunk: AIStreamChunk) => void, options?: WebToolsCallOptions): Promise<{ readonly text: string }>
    models(options?: WebToolsCallOptions): Promise<readonly AIModelInfo[]>
  }
  readonly system?: {
    readonly media: { transcode(input: import('./capability-methods.mjs').MediaTranscode, options?: WebToolsCallOptions): Promise<{ path: string } | null> }
    readonly browser: { open(url: string, options?: WebToolsCallOptions): Promise<{ id: string }>; step(input: import('./capability-methods.mjs').BrowserStep, options?: WebToolsCallOptions): Promise<string | null>; close(id: string, options?: WebToolsCallOptions): Promise<void> }
    readonly image: { transform(input: Omit<import('./capability-methods.mjs').ImageTransform, 'quality'> & { quality?: number }, options?: WebToolsCallOptions): Promise<{ dataUrl: string; width: number; height: number; bytes: number }> }; notify(title: string, body?: string, options?: WebToolsCallOptions): Promise<void>; pasteText(text: string, options?: WebToolsPasteOptions): Promise<void>; pasteImage(dataUrl: string, options?: WebToolsPasteOptions): Promise<void>; pasteFiles(paths: string[], options?: WebToolsPasteOptions): Promise<void>; pasteClipboard(options?: WebToolsPasteOptions): Promise<void>; keyboardTap(key: string, modifiers?: KeyboardModifier[], options?: WebToolsCallOptions): Promise<void>; typeText(text: string, options?: WebToolsCallOptions): Promise<void>; mouseMove(x: number, y: number, options?: WebToolsCallOptions): Promise<void>; mouseClick(input?: { button?: MouseButton; double?: boolean }, options?: WebToolsCallOptions): Promise<void>; getCursorPoint(options?: WebToolsCallOptions): Promise<CursorPoint>; getPixelColor(x: number, y: number, options?: WebToolsCallOptions): Promise<PixelColorInfo>; getDisplays(options?: WebToolsCallOptions): Promise<readonly ScreenDisplayInfo[]>; captureScreen(input?: { displayId?: string }, options?: WebToolsCallOptions): Promise<string>; captureRegion(input?: CaptureRegionOptions, options?: WebToolsCallOptions): Promise<CaptureRegionResult>; releaseCapture(captureId: string, options?: WebToolsCallOptions): Promise<void> }
  readonly clipboard?: {
    readText(options?: WebToolsCallOptions): Promise<string>
    writeText(text: string, options?: WebToolsCallOptions): Promise<void>
    readImage(options?: WebToolsCallOptions): Promise<string | null>
    writeImage(dataUrl: string, options?: WebToolsCallOptions): Promise<void>
    readFiles(options?: WebToolsCallOptions): Promise<string[]>
    writeFiles(paths: string[], options?: WebToolsCallOptions): Promise<void>
    history(input?: ClipboardHistoryQuery, options?: WebToolsCallOptions): Promise<ClipboardHistoryPage>
    readHistoryImage(seq: number, input?: { thumbnail?: boolean }, options?: WebToolsCallOptions): Promise<string | null>
    onChange(listener: (entry: ClipboardHistoryEntry) => void): () => void
  }
  readonly files?: {
    select(input: { mode: 'save'; defaultPath?: string; filters?: readonly FileDialogFilter[]; title?: string }, options?: WebToolsCallOptions): Promise<string | null>
    select(input?: { mode?: 'open'; kind?: 'file' | 'directory'; multiple?: boolean; filters?: readonly FileDialogFilter[]; title?: string }, options?: WebToolsCallOptions): Promise<string[]>
    saveText(input: SaveTextInput, options?: WebToolsCallOptions): Promise<SaveTextResult>
    openPath(path: string, options?: WebToolsCallOptions): Promise<void>
    showInFolder(path: string, options?: WebToolsCallOptions): Promise<void>
    trash(path: string, options?: WebToolsCallOptions): Promise<void>
    getIcon(path: string, options?: WebToolsCallOptions): Promise<{ readonly dataUrl: string } | null>
    getKnownPath(name: KnownSystemPathName, options?: WebToolsCallOptions): Promise<string>
    startDrag(input: { files: string[]; icon?: string }, options?: WebToolsCallOptions): Promise<void>
  }
  readonly external?: {
    open(url: string, options?: WebToolsCallOptions): Promise<void>
  }
  readonly host: {
    info(options?: WebToolsCallOptions): Promise<HostInfo>
    capabilities(options?: WebToolsCallOptions): Promise<HostCapabilitiesInfo>
    hideWindow(options?: WebToolsCallOptions): Promise<void>
    returnToLauncher(options?: WebToolsCallOptions): Promise<void>
    redirect(input: HostRedirectInput, options?: WebToolsCallOptions): Promise<void>
  }
  readonly windows?: {
    readonly currentId: string
    create(input?: PluginWindowCreateOptions, options?: WebToolsCallOptions): Promise<{ id: string }>
    show(id: string, options?: WebToolsCallOptions): Promise<void>
    hide(id: string, options?: WebToolsCallOptions): Promise<void>
    close(id: string, options?: WebToolsCallOptions): Promise<void>
    setBounds(id: string, bounds: { x: number; y: number; width: number; height: number }, options?: WebToolsCallOptions): Promise<void>
    setAlwaysOnTop(id: string, enabled: boolean, options?: WebToolsCallOptions): Promise<void>
    postMessage(targetId: string, data: PluginJson, options?: WebToolsCallOptions): Promise<void>
    onMessage(listener: (event: { from: string; data: PluginJson }) => void): () => void
    onClosed(listener: (id: string) => void): () => void
  }
  readonly subInput: {
    show(options?: { placeholder?: string }, callOptions?: WebToolsCallOptions): Promise<void>
    hide(options?: WebToolsCallOptions): Promise<void>
    getText(options?: WebToolsCallOptions): Promise<string>
    setText(text: string, options?: WebToolsCallOptions): Promise<void>
    focus(options?: WebToolsCallOptions): Promise<void>
    releaseFocus(options?: WebToolsCallOptions): Promise<void>
    onChange(listener: (value: string, revision: number) => void): () => void
  }
  readonly results: {
    update(input: { query: string; revision: number; items: readonly PluginSearchResult[]; loading?: boolean; error?: string }, options?: WebToolsCallOptions): Promise<void>
    clear(query: string, revision: number, options?: WebToolsCallOptions): Promise<void>
    onSelect(listener: (selection: PluginSearchSelection) => void): () => void
  }
  /** Plugin-local cleanup notification; returns a local unsubscribe function. */
  onClose(listener: () => void): () => void
}
export function connectWebTools(): WebToolsConnection
