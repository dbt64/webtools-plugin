import {
  connectWebTools,
  type CaptureRegionOptions,
  type CaptureRegionResult,
  type ClipboardHistoryEntry,
  type ClipboardHistoryPage,
  type CursorPoint,
  type HostCapabilitiesInfo,
  type HostInfo,
  type PasteCallMode,
  type PixelColorInfo,
  type PluginPrepareShowEvent,
  type SaveTextInput,
  type SaveTextResult,
  type WebToolsConnection,
  type WebToolsError,
  type WindowContextInfo,
} from 'webtools-plugin-sdk/web'

const connection: WebToolsConnection = connectWebTools()
const ready: Promise<void> = connection.ready
const unsubscribe: () => void = connection.onClose(() => {})
const offPrepareShow: () => void = connection.lifecycle.onPrepareShow(async (event: PluginPrepareShowEvent) => {
  void event.featureId; void event.generation; void event.entryCount
})
void ready; void unsubscribe; void offPrepareShow
void connection.context.current()
const activeWindowPromise: Promise<WindowContextInfo | null> = connection.context.activeWindow()
const currentFolderPromise: Promise<string | null> = connection.context.currentFolder()
const currentBrowserUrlPromise: Promise<string | null> = connection.context.currentBrowserUrl()
void [activeWindowPromise, currentFolderPromise, currentBrowserUrlPromise]
void connection.storage.get('key')
void connection.storage.set('key', { value: true })
void connection.storage.delete('key')
const secretGet: Promise<string | null> = connection.storage.secrets.get('api.token')
const secretSet: Promise<void> = connection.storage.secrets.set('api.token', 'secret')
const secretDelete: Promise<void> = connection.storage.secrets.delete('api.token')
const secretList: Promise<readonly string[]> = connection.storage.secrets.list()
void [secretGet, secretSet, secretDelete, secretList]
void connection.ai?.complete({ prompt: 'hello' }, { signal: new AbortController().signal })
const aiModelsPromise = connection.ai?.models()
const aiStreamPromise = connection.ai?.stream({ prompt: 'hello' }, chunk => { void chunk.delta; void chunk.done })
void [aiModelsPromise, aiStreamPromise]
void connection.clipboard?.writeText('hello')
const historyPromise: Promise<ClipboardHistoryPage> | undefined = connection.clipboard?.history({ sinceSeq: 0, limit: 20, types: ['text', 'image', 'files'] })
const historyImgPromise: Promise<string | null> | undefined = connection.clipboard?.readHistoryImage(1, { thumbnail: true })
const stopClipboard: (() => void) | undefined = connection.clipboard?.onChange((entry: ClipboardHistoryEntry) => { void entry.seq })
void [historyPromise, historyImgPromise, stopClipboard]
const pasteMode: PasteCallMode = 'fire-and-forget'
void connection.system?.pasteText('hello', { mode: pasteMode })
void connection.system?.pasteImage('data:image/png;base64,AA==', { mode: 'wait' })
void connection.system?.pasteFiles(['C:\\demo.txt'], { mode: pasteMode })
void connection.system?.pasteClipboard({ mode: pasteMode })
void connection.system?.keyboardTap('Enter', ['ctrl'])
void connection.system?.typeText('hello')
void connection.system?.mouseMove(100, 200)
void connection.system?.mouseClick({ button: 'left', double: true })
// @ts-expect-error mouseClick only accepts an options object as first argument, never positional (button, { double }).
void connection.system?.mouseClick('left', { double: true })
const cursorPromise: Promise<CursorPoint> | undefined = connection.system?.getCursorPoint()
const pixelPromise: Promise<PixelColorInfo> | undefined = connection.system?.getPixelColor(10, 20)
const regionOptions: CaptureRegionOptions = { hidePluginWindow: true }
const regionPromise: Promise<CaptureRegionResult> | undefined = connection.system?.captureRegion(regionOptions, { signal: new AbortController().signal })
const releaseCapturePromise: Promise<void> | undefined = connection.system?.releaseCapture('12345678-1234-4123-8123-123456789abc')
void [cursorPromise, pixelPromise, regionPromise, releaseCapturePromise]
void connection.files?.startDrag({ files: ['C:\\demo.txt'] })
const openDialogPaths: Promise<string[]> | undefined = connection.files?.select({ mode: 'open', kind: 'file', multiple: true, filters: [{ name: 'Text', extensions: ['txt'] }], title: 'Open' })
const saveDialogPath: Promise<string | null> | undefined = connection.files?.select({ mode: 'save', defaultPath: 'export.json', filters: [{ name: 'JSON', extensions: ['json'] }], title: 'Save' })
const saveTextInput: SaveTextInput = { text: 'hello', suggestedName: 'ocr.txt' }
const saveTextPromise: Promise<SaveTextResult> | undefined = connection.files?.saveText(saveTextInput)
const revealPromise: Promise<void> | undefined = connection.files?.showInFolder('C:\\demo.txt')
const trashPromise: Promise<void> | undefined = connection.files?.trash('C:\\demo.txt')
const iconPromise: Promise<{ readonly dataUrl: string } | null> | undefined = connection.files?.getIcon('C:\\demo.txt')
const knownPathPromise: Promise<string> | undefined = connection.files?.getKnownPath('downloads')
const externalOpenPromise: Promise<void> | undefined = connection.external?.open('https://example.org')
void [openDialogPaths, saveDialogPath, saveTextPromise, revealPromise, trashPromise, iconPromise, knownPathPromise, externalOpenPromise]
const hostInfoPromise: Promise<HostInfo> = connection.host.info()
const hostCapabilitiesPromise: Promise<HostCapabilitiesInfo> = connection.host.capabilities()
const isDarkColorsCheck: Promise<boolean> = hostInfoPromise.then(i => i.isDarkColors)
void [isDarkColorsCheck, hostCapabilitiesPromise]
void connection.host.hideWindow()
void connection.host.returnToLauncher()
void connection.host.redirect({ pluginId: 'dev.example.demo', featureId: 'main' })
// @ts-expect-error Provider selection is not Plugin authority.
connection.ai?.complete({ prompt: 'hello', providerId: 'forged' })
function readError(error: WebToolsError): false { return error.retryable }
void readError
// @ts-expect-error Generic method-string requests are not part of the supported API.
connection.request('bridge.ping', null)
