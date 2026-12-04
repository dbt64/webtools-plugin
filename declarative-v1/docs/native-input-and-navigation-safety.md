# 原生输入模拟、文件拖出与跨插件导航安全指南

[返回作者指南](author-guide.md)

SDK `1.17.0` 补齐了离线高频桌面原子能力，全部基于纯原生 Rust Win32 / Electron 实现（零 PowerShell / 临时子进程 `spawn`），并遵循单一权限语义与明确安全红线。

## 1. 原子粘贴快路径（`system.input.paste`）

`system.pasteText`、`system.pasteImage`、`system.pasteFiles`、`system.pasteClipboard` 均支持可选 `mode`：

- `mode: 'wait'`（默认）：等待宿主完成切回目标窗口并发送 `Ctrl+V` 后返回；
- `mode: 'fire-and-forget'`：校验目标窗口有效并派发后台原子粘贴后立即回包，适合剪贴板等追求零延迟响应的交互。

## 2. 受控键鼠模拟与屏幕取色（`system.input.simulate` / `system.screen.capture`）

- **键鼠写操作**（需 `system.input.simulate` + 前台手势）：
  - `host.system.keyboardTap(key, modifiers?)`：仅允许白名单虚拟键码；以下 **5 组危险系统快捷键被宿主硬性禁止**，调用直接返回 `UNSUPPORTED_COMBINATION`：
    - `Ctrl+Alt+Del`
    - `Win+L`
    - `Win+R`
    - `Win+X`
    - `Alt+F4`
  - `host.system.typeText(text)`：采用原生 `KEYEVENTF_UNICODE` 注入，受**单次 `<= 4096` 字符**与**宿主 60 秒滚动 `12,000` 字符吞吐配额**双限制。
  - `host.system.mouseMove(x, y)` / `host.system.mouseClick({ button?, double? }?, options?)`：强制校验屏幕坐标边界。
- **光标坐标与原子取色**：
  - `host.system.getCursorPoint()`：允许 `system.input.simulate` 或 `system.screen.capture` **任一**授权只读获取 `{ x, y }`，便于取色类插件无需申请模拟输入权限；
  - `host.system.getPixelColor(x, y)`：需 `system.screen.capture`，返回 `{ hex, r, g, b, x, y }`。

## 3. 原生文件拖出（`system.file.drag`）

- 独立权限 `system.file.drag`（不与 `system.path.open` 混用），需在前台鼠标拖拽手势中调用：

```js
cardEl.addEventListener('dragstart', event => {
  event.preventDefault()
  void host.files?.startDrag({ files: existingPaths })
})
```

- 宿主会逐一 `stat` 校验每个路径在磁盘上真实存在，任一路径不存在即拒绝并返回 `INVALID_INPUT`。建议调用前过滤已删除文件。

## 4. 宿主自省、窗口控制与跨插件导航（`host` 命名空间）

`host.host` 为常驻顶层命名空间（无需权限即可探测宿主环境）：

| 方法 | 权限要求 | 说明 |
| --- | --- | --- |
| `host.host.info()` | 零权限 | 返回 `{ appName, appVersion, protocolMajor, platform, arch, supportedCapabilities }` 用于特性探测与降级 |
| `host.host.hideWindow()` | `plugin.window.manage` | 隐藏当前插件窗口 |
| `host.host.returnToLauncher()` | `plugin.window.manage` | 隐藏当前窗口并唤回原生 Launcher 搜索框 |
| `host.host.redirect({ pluginId, featureId, context? })` | `plugin.navigation` + 前台手势（20/min 限流） | 跳转到其他已启用插件的 Feature 并传递有界上下文 |
