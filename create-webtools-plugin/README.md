# create-webtools-plugin

Run this command from the root of the [WebTools plugin repository](https://github.com/dbt64/webtools-plugin) to create an independent Manifest v3 project.

```powershell
node ./create-webtools-plugin/bin/create-webtools-plugin.mjs my-plugin --framework vue --runtime web --yes
```

The bundled generator needs no installation. To distribute it offline, run `pnpm pack` in the `create-webtools-plugin` directory. After installing that tarball locally, run `pnpm exec create-webtools-plugin my-plugin`.

Use `pnpm create webtools-plugin@1.21.1 my-plugin` only if your configured registry hosts `create-webtools-plugin@1.21.1`. The public SDK package is distributed separately.

Choose a Vanilla, Vue, React, or Svelte frontend and a Web or Node runtime. The generated project contains its own source, Vite configuration, Manifest, and build scripts; it has no imports from the WebTools repository.

Run `pnpm install` in the generated project to install the matching `webtools-plugin-sdk` from npm, then use `pnpm dev`, `pnpm build`, `pnpm validate`, and `pnpm run pack`. Web starters declare the SDK as a development dependency. Node starters import `webtools-plugin-sdk/node` from their preload and declare it as a production dependency. If you install a local SDK tarball for a Node starter, use `pnpm add --save-prod`. The generated Web entry imports optional `webtools-plugin-sdk/ui.css` building blocks and theme tokens. The Host independently validates every package at install time.

The create package itself has no runtime dependencies. Its executable supports non-interactive use with `--framework`, `--runtime`, `--package-manager`, `--id`, `--name`, and `--yes`.

## Compatibility

This release pairs with SDK 1.21.1 and requires development Node >=22.12. The generator includes src/toolchain.json and each generated project records webtools-toolchain.json. Tested target: Host 0.1.0 / Electron 44.4.5 / win32 x64 / native ABI 149. Pure JavaScript Node plugins omit nodeAbi; native modules must be rebuilt for the Host Electron ABI. Manifest v1/v3, API major 1 and wtplugin format 1 stay independent of the tool release. The SDK includes docs/version-compatibility.md.

All four frameworks include a plugin window, host search with dynamic results, selected-file context and a child window. The Node starter also includes a selected-text command for Super Panel. See the generated README for instructions to try each feature in WebTools.
