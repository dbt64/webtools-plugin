# 快速开始

[返回作者指南](author-guide.md)

准备 Windows 上的 WebTools，开发环境使用 **Node.js 22.12 或更高版本**。在 [webtools-plugin 仓库](https://github.com/dbt64/webtools-plugin) 根目录运行自带的生成器，然后在生成的项目中从 npm 安装 SDK。插件中心安装生成的 `.wtplugin`。

## 创建项目

下面任选一套命令。默认示例是 Vanilla + Web。若换成 Vue、React 或 Svelte，给 `--framework` 传对应小写名称。项目目录 `notes-demo` 必须尚不存在。

**npm**

```powershell
node ./create-webtools-plugin/bin/create-webtools-plugin.mjs notes-demo --framework vanilla --runtime web --package-manager npm --yes
cd notes-demo
npm install
```

**pnpm**

```powershell
node ./create-webtools-plugin/bin/create-webtools-plugin.mjs notes-demo --framework vanilla --runtime web --package-manager pnpm --yes
cd notes-demo
pnpm install
```

若创建 Node 项目，改用 `--runtime node`。生成器会将 SDK 声明为生产依赖，因为 Node preload 会在运行时加载它。Web 模板将 SDK 声明为开发依赖，由 Vite 把 Web 入口编进前端。使用旧本地工具包开发的项目在迁移到 npm 版本时，需要将依赖名及导入前缀 `@webtools/plugin-sdk` 改为 `webtools-plugin-sdk`。

## 打开项目并修改

1. 在生成项目目录运行 `npm run dev` 或 `pnpm dev`。
2. 在 WebTools 管理中心的插件中心开启开发者模式，点击「连接开发项目…」，选中 `notes-demo` 目录并授权。可先用管理中心窗口菜单的「分离为独立窗口」保留开发面板。
3. 选择 Manager 的无上下文入口，打开 **Home**。点击「打开宿主子输入」，输入「文件」，选中动态结果。模板还包含文件入口和子窗口。
4. 修改 Vanilla 项目的 `web/src/demo.html`，例如替换其中一个标题。保存后观察已打开的开发窗口重新加载。浏览器预览可检查页面样式，宿主能力需要在 WebTools 中验证。

## 生成正式包

开发终端按 Ctrl+C，结束开发连接。在生成的项目目录运行：

```powershell
npm run typecheck
npm run build
npm run validate
npm run pack
npm run inspect
```

pnpm 使用 `pnpm typecheck`、`pnpm build`、`pnpm validate`、`pnpm run pack` 和 `pnpm inspect`。这里必须写 `pnpm run pack`，因为 `pnpm pack` 生成的是 npm tarball。

插件中心选择本地安装，打开 `notes-demo.wtplugin`，检查清单与权限，安装并启用。此时正式插件独立于开发连接，日常使用不需要运行开发命令。接下来可阅读 [Manifest](author-manifest.md) 或 [更新与分发](author-workflow.md)。
