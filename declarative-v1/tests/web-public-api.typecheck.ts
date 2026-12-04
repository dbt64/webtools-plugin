import {
  connectWebTools,
  type ClipboardHistoryEntry,
  type ClipboardHistoryPage,
  type CursorPoint,
  type HostInfo,
  type PasteCallMode,
  type PixelColorInfo,
  type WebToolsConnection,
  type WebToolsError,
  type WindowContextInfo,
} from 'webtools-plugin-sdk/web'

const connection: WebToolsConnection = connectWebTools()
const ready: Promise<void> = connection.ready
const unsubscribe: () => void = connection.onClose(() => {})
void ready; void unsubscribe
void connection.context.current()
const activeWindowPromise: Promise<WindowContextInfo | null> = connection.context.activeWindow()
void activeWindowPromise
void connection.storage.get('key')
void connection.storage.set('key', { value: true })
void connection.storage.delete('key')
void connection.ai?.complete({ prompt: 'hello' }, { signal: new AbortController().signal })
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
void [cursorPromise, pixelPromise]
void connection.files?.startDrag({ files: ['C:\\demo.txt'] })
const hostInfoPromise: Promise<HostInfo> = connection.host.info()
void hostInfoPromise
void connection.host.hideWindow()
void connection.host.returnToLauncher()
void connection.host.redirect({ pluginId: 'dev.example.demo', featureId: 'main' })
// @ts-expect-error Provider selection is not Plugin authority.
connection.ai?.complete({ prompt: 'hello', providerId: 'forged' })
// @ts-expect-error External open lives on Node command / dedicated capability surface, not raw connection.external.
connection.external.open('https://example.org')
function readError(error: WebToolsError): false { return error.retryable }
void readError
// @ts-expect-error Generic method-string requests are not part of the supported API.
connection.request('bridge.ping', null)
