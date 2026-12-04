# 声明式悬浮窗配置指南

[返回作者指南](author-guide.md)

自 SDK `1.17.0` 起，Manifest v3 的 Feature `presentation`（`type: "window"`）完整支持声明式悬浮窗与无边框窗口形态，插件无需在宿主内硬编码特例或先开居中窗再二次切换子窗。

## 1. 支持的字段

| 字段 | 类型 / 枚举 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `windowStyle` | `'standard' \| 'floating'` | `'standard'` | `'floating'` 启用独立工具条悬浮直开形态（无闪烁透明就绪、`toolbar` 类型、禁用全屏/最大化/最小化） |
| `chrome` | `'host' \| 'frameless'` | `floating` 默认 `'frameless'`，其余 `'host'` | 与 `windowStyle` 相互独立；可单独给标准窗口声明无边框 |
| `focusable` | `boolean` | `floating` 默认 `false`，其余 `true` | `false` 时以 `showInactive()` 呈现，不抢占当前外部应用焦点 |
| `alwaysOnTop` | `boolean` | `floating` 默认 `true`，其余 `false` | 是否始终置顶（`pop-up-menu` 层级） |
| `dock` | `'none' \| 'right'` | `'none'` | `'right'` 贴靠当前显示器工作区右下角；不随 `floating` 隐式开启，需显式声明 |
| `blurBehavior` | `'temporary-hide' \| 'background'` | `floating` 默认 `'background'`，其余 `'temporary-hide'` | 失焦时是否自动隐藏 |
| `defaultWidth / defaultHeight` | `integer (1..32768)` | 宿主默认 | 初始窗口尺寸 |
| `minWidth / minHeight / maxWidth / maxHeight` | `integer (1..32768)` | 宿主默认 | 窗口缩放边界（需满足 `min <= max`） |

## 2. 示例：不抢焦点靠右停靠悬浮窗

```json
{
  "id": "pinscreen",
  "title": "悬浮剪贴板",
  "entry": { "kind": "web-bundle", "document": "web/index.html" },
  "presentation": {
    "type": "window",
    "windowStyle": "floating",
    "chrome": "frameless",
    "focusable": false,
    "alwaysOnTop": true,
    "dock": "right",
    "blurBehavior": "background",
    "defaultWidth": 360,
    "defaultHeight": 560,
    "minWidth": 320,
    "minHeight": 240,
    "maxWidth": 600,
    "resizable": true
  }
}
```

## 3. 设计建议

- 无边框窗口（`chrome: "frameless"`）需自行提供顶部拖拽区域（`-webkit-app-region: drag`）与关闭按钮（调用 `host.windows.close(host.windows.currentId)` 或 `host.host.hideWindow()`）。
- `focusable: false` 悬浮窗内不宜放必须键入的搜索框，建议改用点击筛选标签与单击动作；视图内点击会正常刷新宿主前台手势，可直接调用已授权的 `clipboard.write` 等能力。
