# 前台手势与权限矩阵

[返回作者指南](author-guide.md)

WebTools 对 Manifest v3 插件实行「最小权限闭集 + 单一权限语义 + 前台手势门控」原则。SDK 拥有某个接口不等于具备权限：插件必须在 `requestedCapabilities` 与调用该能力的 Feature 的 `requiredCapabilities` 或 `optionalCapabilities`（SDK 1.21.0+）中同时声明，并由用户在插件管理中心显式授权。`optionalCapabilities` 未获授权时不阻塞 Feature 启动，但单次能力调用仍由宿主实时校验授权与前台手势。

## 1. 前台手势规则

宿主在插件子视图上监听真实用户输入以签发短时前台手势：

- **可刷新手势的输入**：鼠标按下（`mouseDown`）以及任意非自动重复（`!isAutoRepeat`）的真实键盘按键，**支持组合快捷键**（如 `Ctrl+Enter`、`Alt+1`、`Ctrl+C`），忽略单独按下的纯修饰键（`Control / Shift / Alt / Meta`）。
- **复合动作窗口**：单次用户操作支持最多 **3 次** 连续消费——首次消费有效窗口 `5000 ms`，同一手势的第 2、3 次连续消费有效窗口 `1500 ms`，超时或扣减归零后需新的用户交互，否则返回 `USER_CANCELLED`。
- **不抢焦点悬浮窗（`focusable: false`）**：只要悬浮窗可见且用户在视图内产生 `mouseDown`，宿主即签发前台手势，无需先抢占外部应用焦点。

## 2. 弹窗确认与直通策略

在插件管理中心授予权限后，宿主按能力风险等级区分执行策略：

| 类别 | 涵盖能力 | 执行策略 |
| --- | --- | --- |
| **零权限只读自省** | `host.info()`、`host.capabilities()`（SDK 1.21.0+）、`context.current()`、`context.activeWindow()`、`shortcuts.current()` | 无需额外能力授权，无弹窗；`host.capabilities()` 实时返回当前 Feature 的 `required`/`optional`/`granted`/`supportedMethods` |
| **授权后免手势读取/配置** | `plugin.config.read/write`、`plugin.storage.read/write`、`clipboard.history.read`、`system.getDisplays`、`system.getCursorPoint`、`system.getPixelColor`、`plugin.window.manage`（含 `host.hideWindow` / `host.returnToLauncher`） | Manager 授权后直接调用，不弹逐次确认框 |
| **授权 + 前台手势直通（不再每次弹窗）** | `clipboard.write`、`clipboard.current.read`、`external.open`、`sharedAI.complete`（限流 15/min）、`system.input.paste`、`system.input.simulate`、`system.file.select`、`system.file.drag`、`system.path.open`、`system.screen.capture`（`captureScreen`）、`plugin.navigation`（`host.redirect`，限流 20/min；SDK 1.21.0+ 起由重定向进入并获得当前上下文真实前台新手势的 Web 窗口可执行一次新的跳转）、`system.browser.automation`、`system.media.image`、`system.media.transcode` | Manager 授权且处于有效前台手势窗口内直接执行，不重复弹确认框 |
| **授权 + 前台手势 + 原生保存对话框** | `system.file.save`（`files.saveText`，SDK 1.21.0+，限流 20/min，单次上限 8 MiB） | 每次调用均弹出宿主原生另存为对话框，原样 UTF-8 原子落盘，仅返回 `saved`/`cancelled`/`failed` 三态，绝不返回本地文件路径 |
| **逐项原生确认** | `plugin.tasks`（`tasks.request`） | 每次创建持久化后台定时任务均弹出宿主原生确认框 |

## 3. 并发与速率预算

- 单视图 Bridge 并发请求上限：`16`；
- 单视图令牌桶容量：`60`（补充速率 `30/s`）；
- `sharedAI.complete` 与 `host.redirect` 另设独立防滥用速率限制；`system.typeText` 另有单次 `4096` 字符 + 60 秒 `12,000` 字符滚动吞吐双限。
