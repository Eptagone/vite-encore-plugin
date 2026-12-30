# Vite Encore Plugin

[![NPM Version](https://img.shields.io/npm/v/vite-encore-plugin?style=flat-square&link=https%3A%2F%2Fwww.npmjs.com%2Fpackage%2Fvite-encore-plugin)](https://www.npmjs.com/package/vite-encore-plugin)

A Vite plugin to replace `@symfony/webpack-encore` with Vite while producing Encore-compatible `entrypoints.json` and `manifest.json` files, so you can keep using [symfony/webpack-encore-bundle](https://github.com/symfony/webpack-encore-bundle) with no extra PHP dependencies.

## Features

- Generates `entrypoints.json` and `manifest.json` compatible with `symfony/webpack-encore-bundle` (including CSS extracted from shared/split chunks and `build.cssCodeSplit: false`).
- Supports Vite 4–8 (both `build.rollupOptions` and Vite 8's `build.rolldownOptions`).
- Subresource Integrity (`enableIntegrityHashes`) in `entrypoints.json`.
- Static asset copying with hashing & regex filters (`copyFiles`) for both builds and dev server.
- Vite Dev Server support with automatic `@vite/client` injection, live port detection, and React Fast Refresh preamble when `@vitejs/plugin-react` is active.
- [@symfony/stimulus-bridge](https://github.com/symfony/stimulus-bridge) support, including Symfony UX controllers, lazy/eager loading, `autoimport`, and live `controllers.json` reloading.
- Optional Encore-compatible config builder (`vite-encore-plugin/builder`) for incremental migrations.
- ESM, CJS, and full TypeScript declarations.

## Installation

```bash
npm install -D vite-encore-plugin
```

## Setup

Add the plugin to your Vite config:

```ts
// vite.config.ts (ESM)
import { defineConfig } from "vite";
import viteEncorePlugin from "vite-encore-plugin";

export default defineConfig(({ mode }) => ({
    appType: "custom",
    base: "/build",
    build: {
        outDir: "public/build",
        sourcemap: mode !== "production",
        // Use `rollupOptions` on Vite 4-7, or `rolldownOptions` on Vite 8+
        rolldownOptions: {
            input: {
                app: "./assets/app.js",
            },
        },
    },
    plugins: [viteEncorePlugin()],
}));
```

```js
// vite.config.cjs (CJS)
const { defineConfig } = require("vite");
const viteEncorePlugin = require("vite-encore-plugin");

module.exports = defineConfig({
    // ...
    plugins: [viteEncorePlugin()],
});
```

Because Vite outputs ES modules by default, render your Twig script tags with `type="module"`:

```twig
{# templates/base.html.twig #}
{{ encore_entry_link_tags('app') }}
{{ encore_entry_script_tags('app', attributes = { type: 'module' }) }}
```

### Vite Dev Server

When running `vite` / `vite dev`:

- `@vite/client` is **automatically prepended** to every entrypoint's `js` array in `entrypoints.json` (and is also exposed as a standalone `@vite/client` entrypoint if you prefer to render it explicitly before CSS-only pages):

  ```twig
  {% if encore_entry_exists('@vite/client') %}
      {{ encore_entry_script_tags('@vite/client', attributes = { type: 'module' }) }}
  {% endif %}
  ```

- If `@vitejs/plugin-react` (or `@vitejs/plugin-react-swc`) is enabled, the React Fast Refresh preamble is automatically served and injected into JS entrypoints.
- `entrypoints.json` and `manifest.json` automatically update to the actual bound dev-server port if Vite chooses a fallback port.

## Plugin Options

```ts
viteEncorePlugin({
    // Subresource Integrity hashes for files referenced in entrypoints.json
    enableIntegrityHashes: {
        enabled: mode === "production",
        algorithms: ["sha384"], // default: ["sha384"]
    },

    // Copy static files into outDir and register them in manifest.json (also served in dev mode)
    copyFiles: {
        from: "./assets/images",
        to: "images/[path][name].[hash:8].[ext]", // default: "[path][name].[ext]"
        pattern: /\.(png|jpg|jpeg|svg|webp)$/,
        includeSubdirectories: true, // default: true
    },

    // Manifest customization
    manifestOptions: {
        fileName: "manifest.json", // default: "manifest.json"
        keyPrefix: "build/", // required when `base` is an absolute CDN URL
        seed: {},
        removeKeyHash: true, // true (default), false, or a custom RegExp
    },

    // Stimulus Bridge (boolean or options object)
    enableStimulusBridge: {
        enabled: true,
        controllerJsonPath: "./assets/controllers.json", // default: "assets/controllers.json"
    },
});
```

## Migration from Webpack Encore

Given a Webpack Encore config:

```js
// webpack.config.js
const Encore = require("@symfony/webpack-encore");

if (!Encore.isRuntimeEnvironmentConfigured()) {
    Encore.configureRuntimeEnvironment(process.env.NODE_ENV || "dev");
}

Encore
    .setOutputPath("public/build/")
    .setPublicPath("/build")
    .addEntry("app", "./assets/app.js")
    .copyFiles({
        from: "./assets/files",
    })
    .splitEntryChunks()
    .enableSingleRuntimeChunk()
    .cleanupOutputBeforeBuild()
    .enableSourceMaps(!Encore.isProduction())
    .enableVersioning(Encore.isProduction());

module.exports = Encore.getWebpackConfig();
```

The recommended Vite equivalent is:

```ts
// vite.config.ts
import { defineConfig } from "vite";
import viteEncorePlugin from "vite-encore-plugin";

export default defineConfig(({ mode }) => ({
    appType: "custom",
    base: "/build",
    publicDir: "assets/files",
    build: {
        outDir: "public/build",
        rollupOptions: {
            input: {
                app: "./assets/app.js",
            },
        },
        sourcemap: mode !== "production",
    },
    plugins: [
        viteEncorePlugin({
            enableIntegrityHashes: mode === "production",
        }),
    ],
}));
```

### Optional: Encore Config Builder (`vite-encore-plugin/builder`)

While a native Vite config is recommended, `vite-encore-plugin/builder` provides an Encore-like fluent API to ease incremental migrations (including `getViteConfigFn` so `Encore.isProduction()`, `Encore.isDev()`, and `Encore.isDevServer()` align with Vite's `ConfigEnv`):

```ts
// vite.config.ts
import Encore from "vite-encore-plugin/builder";

export default Encore.getViteConfigFn((Encore) => {
    Encore
        .setOutputPath("public/build")
        .setPublicPath("/build")
        .addEntry("app", "./assets/app.js")
        .copyFiles({
            from: "./assets/images",
            to: "images/[path][name].[hash:8].[ext]",
        })
        .enableSourceMaps(!Encore.isProduction())
        .enableIntegrityHashes(Encore.isProduction());
});
```

## Stimulus Bridge

If you use Symfony UX packages with `assets/controllers.json`, enable the bridge in the plugin options:

```ts
viteEncorePlugin({
    enableStimulusBridge: {
        enabled: true,
        controllerJsonPath: "./assets/controllers.json", // optional, defaults to "assets/controllers.json"
    },
    // or simply:
    // enableStimulusBridge: true,
});
```

Because `require.context` is Webpack-specific, replace it in `assets/bootstrap.js` with Vite's `import.meta.glob`:

```ts
/// <reference types="vite-encore-plugin/stimulus-bridge/overrides" />
// assets/bootstrap.js
import { startStimulusApp } from "@symfony/stimulus-bridge";

const app = startStimulusApp(
    // Lazy loading (see https://vite.dev/guide/features.html#glob-import)
    import.meta.glob("./controllers/**/*.{js,jsx,ts,tsx}", { import: "default" }),
    // Or eager loading:
    // import.meta.glob("./controllers/**/*.{js,jsx,ts,tsx}", { import: "default", eager: true }),
);
```

You can also import directly from `vite-encore-plugin/stimulus-bridge` and remove the `@symfony/stimulus-bridge` dependency:

```ts
// assets/bootstrap.js
import { startStimulusApp } from "vite-encore-plugin/stimulus-bridge";

const app = startStimulusApp(
    import.meta.glob("./controllers/**/*.{js,jsx,ts,tsx}", { import: "default" }),
);
```

Eager and lazy Symfony UX controllers (including `autoimport` CSS/JS assets) are loaded from `controllers.json`, and edits to `controllers.json` reload automatically in dev mode.
