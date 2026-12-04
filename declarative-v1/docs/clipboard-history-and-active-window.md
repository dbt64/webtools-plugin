# 剪贴板事件流与活动窗口上下文接入指南

[返回作者指南](author-guide.md)

## 1. 常驻剪贴板历史与按需事件流（`clipboard.history.read`）

Rust NativeHost 在系统启动后通过原生事件常驻采集剪贴板文本、图片与文件路径（冷启动期间 Electron 进程数为 `0`），以非破坏性环形存储托管最近 `300` 条记录与最多 `50 张 / 128 MB` 图片。插件**严禁**私自读写宿主私有目录或启动 PowerShell 轮询，应统一接入官方 SDK：

1. 在 `requestedCapabilities` 与 Feature `requiredCapabilities` 声明 `clipboard.history.read`。
2. 打开页面时调用 `host.clipboard.history({ sinceSeq, limit, types })` 分页增量拉取（`limit <= 50`，单页有界 `<= 900 KB`；若宿主重置导致 `page.latestSeq < lastSyncedSeq`，应将游标归零重拉）。
3. 对 `kind === 'image'` 的记录，按需调用 `host.clipboard.readHistoryImage(entry.seq, { thumbnail: true | false })` 获取 DataURL（图片由宿主本地直接读取，不占用 Named Pipe 带宽）。
4. 调用 `host.clipboard.onChange(entry => ...)` 订阅窗口打开期间的实时变更，并在页面卸载时调用返回的取消订阅函数（宿主引用计数归零后会自动停止推送，不阻止空闲回收）。

```js
import { connectWebTools } from 'webtools-plugin-sdk/web'

const host = connectWebTools()
await host.ready

let cursor = 0
let hasMore = true
while (hasMore && host.clipboard) {
  const page = await host.clipboard.history({ sinceSeq: cursor, limit: 50 })
  if (page.latestSeq < cursor) {
    cursor = 0
    continue
  }
  for (const entry of page.entries) {
    // 写入插件自己的状态或本地持久化收藏库
    cursor = Math.max(cursor, entry.seq)
  }
  hasMore = page.hasMore && page.entries.length > 0
}

const stop = host.clipboard?.onChange(entry => {
  cursor = Math.max(cursor, entry.seq)
})
host.onClose(() => stop?.())
```

> **数据分层建议**：宿主托管的是 300 条公共环形采集流，不包含业务收藏、自定义保留天数或无限期存储。需要收藏夹/长历史管理的插件，应在插件自有存储（`storage` 或 Node `localDataDirectory`）持久化个人库，以 `sinceSeq` 增量吸收宿主历史。

## 2. 活动窗口上下文与 `windowFilter`

- **读取活动窗口**：任意 Feature（Web 页面调用 `host.context.activeWindow()`，Node 命令调用 `invocation.webtools.context.activeWindow()`）均可零额外权限读取召唤插件前的外部窗口快照 `{ processName, className, title, pid, rect }` 或 `null`。
- **按应用过滤 Feature 展现**：可在 Manifest v3 的 Feature 上声明独立可选字段 `windowFilter`（不影响 `acceptedContexts`），例如仅在 VS Code 或记事本前台时于 Super Panel 露出：

```json
{
  "windowFilter": {
    "processNames": ["Code.exe", "notepad.exe"],
    "classNames": ["Chrome_WidgetWin_1"]
  }
}
```

- 进程名匹配大小写不敏感且双向兼容是否带 `.exe` 后缀；列表最多 `32` 项，禁止 ASCII 控制字符。
