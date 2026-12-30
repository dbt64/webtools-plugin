export type MediaTranscode = { inputPath: string; format: 'wav' | 'mp3' | 'mp4' | 'webm' }
export type BrowserStep = { id: string; action: 'navigate'; value: string } | { id: string; action: 'input'; value: string; selector: string } | { id: string; action: 'click' | 'text'; selector: string } | { id: string; action: 'screenshot' }
export type ImageTransform = { dataUrl: string; width: number; height?: number; format: 'png' | 'jpeg'; quality: number }
import type { JsonValue } from './protocol.mjs'
export type TaskSchedule = { kind: 'once'; atMs: number } | { kind: 'cron'; expression: string; startMs?: number; endMs?: number }
export type PluginWindowCreateOptions = {
  title?: string
  width?: number
  height?: number
  x?: number
  y?: number
  minWidth?: number
  maxWidth?: number
  minHeight?: number
  maxHeight?: number
  document?: string
  chrome?: 'host' | 'frameless' | 'native'
  focusable?: boolean
  alwaysOnTop?: boolean
  resizable?: boolean
  detached?: boolean
  showInactive?: boolean
  dock?: 'right'
}
export type TaskRequest = { code: string; description: string; schedule: TaskSchedule }
/** 'wait' 等待原生粘贴完成回执（默认，不弹确认框）；'fire-and-forget' 校验原窗有效后立即返回并后台投递。 */
export type PasteCallMode = 'wait' | 'fire-and-forget'
export type ClipboardHistoryQuery = {
  sinceSeq?: number
  limit?: number
  types?: Array<'text' | 'image' | 'files'>
}
export type ClipboardHistoryPage = {
  readonly entries: readonly import('./protocol.mjs').ClipboardHistoryEntry[]
  readonly hasMore: boolean
  readonly latestSeq: number
}
export type WindowContextInfo = {
  readonly processName: string
  readonly className: string
  readonly title: string
  readonly pid: number
  readonly rect: Readonly<{ x: number; y: number; width: number; height: number }>
}
export type KeyboardModifier = 'ctrl' | 'shift' | 'alt' | 'meta'
export type MouseButton = 'left' | 'right' | 'middle'
export type CursorPoint = Readonly<{ x: number; y: number }>
export type PixelColorInfo = Readonly<{ hex: string; r: number; g: number; b: number; x: number; y: number }>
export type HostInfo = Readonly<{
  appName: string
  appVersion: string
  protocolMajor: number
  platform: string
  arch: string
  supportedCapabilities: readonly string[]
  isDarkColors: boolean
}>
export type HostCapabilitiesInfo = Readonly<{
  required: readonly string[]
  optional: readonly string[]
  granted: readonly string[]
  supportedMethods: readonly string[]
}>
export type SaveTextInput = {
  readonly text: string
  readonly suggestedName?: string
}
export type SaveTextFailureCode =
  | 'DISK_FULL'
  | 'ACCESS_DENIED'
  | 'INVALID_TARGET'
  | 'TARGET_CONFLICT'
  | 'WRITE_FAILED'
  | 'REPLACE_FAILED'
  | 'ABORTED'
export type SaveTextSavedResult = Readonly<{
  status: 'saved'
  bytesWritten: number
}>
export type SaveTextCancelledResult = Readonly<{
  status: 'cancelled'
}>
export type SaveTextFailedResult = Readonly<{
  status: 'failed'
  code: SaveTextFailureCode
}>
export type SaveTextResult = SaveTextSavedResult | SaveTextCancelledResult | SaveTextFailedResult
export type KnownSystemPathName = 'desktop' | 'downloads' | 'documents' | 'pictures' | 'music' | 'videos' | 'temp'
export type AIModelInfo = Readonly<{
  id: string
  providerId: string
  providerName: string
  configured: boolean
}>
export type AIStreamChunk = Readonly<{
  delta?: string
  done?: boolean
}>
export type RedirectContextInput =
  | { type: 'text'; text: string }
  | { type: 'files'; paths: string[] }
  | { type: 'directories'; paths: string[] }
export type FileDialogFilter = { name: string; extensions: readonly string[] }
export type FilesSelectPayload =
  | { mode?: 'open'; kind: 'file' | 'directory'; multiple: boolean; filters?: readonly FileDialogFilter[]; title?: string }
  | { mode: 'save'; defaultPath?: string; filters?: readonly FileDialogFilter[]; title?: string }
export type HostRedirectInput = {
  pluginId: string
  featureId: string
  context?: RedirectContextInput
}
export type CaptureRegionOptions = {
  /** Whether the Host should temporarily hide the calling plugin window during region selection. Defaults to true for window callers. */
  readonly hidePluginWindow?: boolean
}
export type CaptureRegionCapturedResult = Readonly<{
  status: 'captured'
  captureId: string
  filePath: string
  width: number
  height: number
}>
export type CaptureRegionCancelledResult = Readonly<{
  status: 'cancelled'
}>
export type CaptureRegionResult = CaptureRegionCapturedResult | CaptureRegionCancelledResult
export type CapabilityRequest =
  | { method: 'system.mediaTranscode'; payload: MediaTranscode }
  | { method: 'system.browserOpen'; payload: { url: string } }
  | { method: 'system.browserStep'; payload: BrowserStep }
  | { method: 'system.browserClose'; payload: { id: string } }
  | { method: 'system.imageTransform'; payload: ImageTransform }
  | { method: 'tasks.request'; payload: TaskRequest }
  | { method: 'tasks.list' | 'tasks.subscribe'; payload: null }
  | { method: 'tasks.remove'; payload: { code: string } }
  | { method: 'tasks.complete'; payload: { executionId: string; error: string | null } }
  | { method: 'system.pasteText'; payload: { text: string; mode?: PasteCallMode } }
  | { method: 'system.pasteImage'; payload: { dataUrl: string; mode?: PasteCallMode } }
  | { method: 'system.pasteFiles'; payload: { paths: string[]; mode?: PasteCallMode } }
  | { method: 'system.pasteClipboard'; payload: null | { mode?: PasteCallMode } }
  | { method: 'system.keyboardTap'; payload: { key: string; modifiers?: KeyboardModifier[] } }
  | { method: 'system.typeText'; payload: { text: string } }
  | { method: 'system.mouseMove'; payload: { x: number; y: number } }
  | { method: 'system.mouseClick'; payload: null | { button?: MouseButton; double?: boolean } }
  | { method: 'system.getCursorPoint'; payload: null }
  | { method: 'system.getPixelColor'; payload: { x: number; y: number } }
  | { method: 'system.notify'; payload: { title: string; body: string } }
  | { method: 'system.getDisplays'; payload: null }
  | { method: 'system.captureScreen'; payload: { displayId?: string } }
  | { method: 'system.captureRegion'; payload: CaptureRegionOptions }
  | { method: 'system.releaseCapture'; payload: { captureId: string } }
  | { method: 'host.info' | 'host.capabilities' | 'host.hideWindow' | 'host.returnToLauncher'; payload: null }
  | { method: 'host.redirect'; payload: HostRedirectInput }
  | { method: 'lifecycle.subscribe'; payload: null }
  | { method: 'lifecycle.prepareSubscribe'; payload: null }
  | { method: 'lifecycle.prepareSkip'; payload: null }
  | { method: 'lifecycle.prepareComplete'; payload: { prepareId: string } }
  | { method: 'context.current' | 'context.activeWindow' | 'context.currentFolder' | 'context.currentBrowserUrl'; payload: null }
  | { method: 'shortcuts.current'; payload: null }
  | { method: 'config.get'; payload: null }
  | { method: 'config.set'; payload: { key: string; value: string | boolean | number } }
  | { method: 'storage.get' | 'storage.delete'; payload: { key: string } }
  | { method: 'storage.list'; payload: { prefix: string } }
  | { method: 'storage.set'; payload: { key: string; value: JsonValue } }
  | { method: 'storage.secrets.get' | 'storage.secrets.delete'; payload: { key: string } }
  | { method: 'storage.secrets.set'; payload: { key: string; value: string } }
  | { method: 'storage.secrets.list'; payload: null }
  | { method: 'storage.files.list'; payload: { prefix: string } }
  | { method: 'storage.files.read' | 'storage.files.delete'; payload: { path: string } }
  | { method: 'storage.files.write'; payload: { path: string; data: string } }
  | { method: 'storage.backup.export'; payload: null }
  | { method: 'storage.backup.import'; payload: { backup: JsonValue } }
  | { method: 'ai.complete'; payload: { prompt: string } }
  | { method: 'ai.stream'; payload: { prompt: string; streamId: string; model?: string } }
  | { method: 'ai.models'; payload: null }
  | { method: 'clipboard.write'; payload: { text: string } }
  | { method: 'clipboard.readText'; payload: null }
  | { method: 'clipboard.readImage' | 'clipboard.readFiles' | 'clipboard.subscribe' | 'clipboard.unsubscribe'; payload: null }
  | { method: 'clipboard.writeImage'; payload: { dataUrl: string } }
  | { method: 'clipboard.writeFiles'; payload: { paths: string[] } }
  | { method: 'clipboard.history'; payload: ClipboardHistoryQuery }
  | { method: 'clipboard.readHistoryImage'; payload: { seq: number; thumbnail?: boolean } }
  | { method: 'files.select'; payload: FilesSelectPayload }
  | { method: 'files.saveText'; payload: SaveTextInput }
  | { method: 'files.openPath'; payload: { path: string } }
  | { method: 'files.showInFolder'; payload: { path: string } }
  | { method: 'files.trash'; payload: { path: string } }
  | { method: 'files.getIcon'; payload: { path: string } }
  | { method: 'files.getKnownPath'; payload: { name: KnownSystemPathName } }
  | { method: 'files.startDrag'; payload: { files: string[]; icon?: string } }
  | { method: 'external.open'; payload: { url: string } }
  | { method: 'subInput.show'; payload: { placeholder: string } }
  | { method: 'subInput.hide' | 'subInput.getText' | 'subInput.focus' | 'subInput.releaseFocus'; payload: null }
  | { method: 'subInput.setText'; payload: { text: string } }
  | { method: 'search.results.update'; payload: { query: string; revision: number; items: Array<{ id: string; title: string; description?: string; icon?: string }>; loading: boolean; error?: string } }
  | { method: 'search.results.clear'; payload: { query: string; revision: number } }
  | { method: 'window.create'; payload: PluginWindowCreateOptions }
  | { method: 'window.show' | 'window.hide' | 'window.close'; payload: { id: string } }
  | { method: 'window.setBounds'; payload: { id: string; x: number; y: number; width: number; height: number } }
  | { method: 'window.setAlwaysOnTop'; payload: { id: string; enabled: boolean } }
  | { method: 'window.postMessage'; payload: { targetId: string; data: JsonValue } }
export declare const CAPABILITY_METHODS: readonly CapabilityRequest['method'][]
export declare const SAVE_TEXT_MAX_BYTES: number
export declare const SAVE_TEXT_FAILURE_CODES: readonly SaveTextFailureCode[]
export declare function validateSuggestedTextFilename(name: unknown): void
export declare function validateCapabilityRequest(method: string, payload: unknown): CapabilityRequest
export declare function validateCapabilityResult(method: string, result: unknown): void
