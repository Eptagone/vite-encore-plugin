import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { build, type BuildEnvironmentOptions, type Plugin } from "vite";
import { describe, expect, it } from "vitest";
import Encore, { EncoreConfigBuilder, EncorePluginPriorities } from "@/builder/index.ts";
import viteEncorePlugin from "@/index.ts";
import type { EncoreEntrypointsManifest } from "@/entrypoints.ts";
import type { EncoreManifest } from "@/manifest.ts";
import { createTempProject } from "@/tests/helpers.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);

describe("Package exports & EncoreConfigBuilder", () => {
    it("exports valid ESM and CJS entrypoints matching package.json", () => {
        const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")) as {
            exports: Record<string, unknown>;
        };

        const verifyExportPaths = (obj: Record<string, unknown>) => {
            for (const value of Object.values(obj)) {
                if (typeof value === "string") {
                    expect(
                        fs.existsSync(path.join(REPO_ROOT, value)),
                        `Missing exported file: ${value}`,
                    ).toBe(true);
                } else if (value && typeof value === "object") {
                    verifyExportPaths(value as Record<string, unknown>);
                }
            }
        };
        verifyExportPaths(pkg.exports);

        const cjsPlugin = require("../dist/plugin/main.cjs") as unknown;
        const cjsBuilder = require("../dist/plugin/builder.cjs") as {
            default: typeof Encore;
            EncoreConfigBuilder: typeof EncoreConfigBuilder;
        };
        const cjsBridge = require("../dist/web/bridge.cjs") as {
            startStimulusApp: unknown;
        };

        expect(typeof viteEncorePlugin).toBe("function");
        expect(typeof cjsPlugin).toBe("function");
        expect(typeof Encore.setOutputPath).toBe("function");
        expect(typeof cjsBuilder.default.setOutputPath).toBe("function");
        expect(typeof cjsBuilder.EncoreConfigBuilder).toBe("function");
        expect(typeof cjsBridge.startStimulusApp).toBe("function");
    });

    it("tracks runtime environment, merges options, orders plugins by descending priority, and configures sass/scss", () => {
        const builder = new EncoreConfigBuilder();

        expect(builder.isRuntimeEnvironmentConfigured()).toBe(false);
        builder.configureRuntimeEnvironment("production", { usePolling: true });
        expect(builder.isRuntimeEnvironmentConfigured()).toBe(true);
        expect(builder.isProduction()).toBe(true);
        expect(builder.isDev()).toBe(false);
        expect(builder.isDevServer()).toBe(false);

        builder.configureRuntimeEnvironment("dev-server");
        expect(builder.isProduction()).toBe(false);
        expect(builder.isDev()).toBe(true);
        expect(builder.isDevServer()).toBe(true);

        builder.clearRuntimeEnvironment();
        expect(builder.isRuntimeEnvironmentConfigured()).toBe(false);

        const existingPlugin: Plugin = { name: "from-set-vite-config" };
        const highPriorityPlugin: Plugin = { name: "high-priority-user-plugin" };
        const defaultPriorityPlugin: Plugin = { name: "default-priority-user-plugin" };

        builder
            .setViteConfig({ plugins: [existingPlugin] })
            .addAliases({ "@a": "/a" })
            .addAliases({ "@b": "/b" })
            .define({ FOO: '"1"' })
            .define({ BAR: '"2"' })
            .configureWatchOptions((w) => {
                w.include = "src/**";
            })
            .configureWatchOptions((w) => {
                w.exclude = "dist/**";
            })
            .enableSassLoader((o) => {
                o.api = "modern";
            })
            .enablePostCssLoader((o) => {
                o.plugins = [];
            })
            .cleanupOutputBeforeBuild()
            .addExternals({ jquery: "$" }, 'export default window["{0}"]; // {0}')
            .addPlugin(defaultPriorityPlugin)
            .addPlugin(highPriorityPlugin, EncorePluginPriorities.RollupInject + 1);

        const config = builder.getViteConfig();

        expect(config.resolve?.alias).toEqual({ "@a": "/a", "@b": "/b" });
        expect(config.define).toEqual({ FOO: '"1"', BAR: '"2"' });
        expect(config.build?.watch).toEqual({ include: "src/**", exclude: "dist/**" });
        expect(config.css?.preprocessorOptions?.sass?.api).toBe("modern");
        expect(config.css?.preprocessorOptions?.scss?.api).toBe("modern");
        expect(config.build?.emptyOutDir).toBe(true);
        expect(config.optimizeDeps?.exclude).toEqual(["jquery"]);

        const pluginNames = (config.plugins ?? []).map((p) => {
            expect(p && typeof p === "object" && "name" in p).toBe(true);
            return (p as Plugin).name;
        });
        expect(pluginNames).toEqual([
            "from-set-vite-config",
            "high-priority-user-plugin",
            "virtual",
            "default-priority-user-plugin",
            "vite-encore-plugin",
        ]);
    });

    it("supports partial configureFilenames and framework plugins like Svelte", () => {
        const builder = new EncoreConfigBuilder();
        builder.configureFilenames({ js: "js/[name].js" }).enableSvelte();

        const config = builder.getViteConfig();
        type ViteOutputOptions = Exclude<
            NonNullable<BuildEnvironmentOptions["rollupOptions"]>["output"],
            unknown[] | undefined
        >;
        const output = config.build?.rollupOptions?.output as ViteOutputOptions | undefined;
        expect(output?.entryFileNames).toBe("js/[name].js");
        expect(output?.assetFileNames).toBeUndefined();
        expect(config.plugins?.length ?? 0).toBeGreaterThanOrEqual(2);
    });

    it("runs real Vite builds with getViteConfigFn, enableVersioning, enableIntegrityHashes (string), and copyFiles", async () => {
        const project = createTempProject("builder-e2e");
        try {
            project.writeFile("assets/app.css", ".btn { color: teal; }\n");
            project.writeFile("assets/app.js", "import './app.css'; console.log('builder');\n");
            project.writeFile("assets/images/hero.png", "HERO-PNG");
            project.writeFile("assets/images/notes.txt", "SKIP");

            const builder = new EncoreConfigBuilder();
            const configFn = builder.getViteConfigFn((b) => {
                b.setViteConfig({ root: project.root, logLevel: "silent" })
                    .setOutputPath("public/build")
                    .setPublicPath("/build")
                    .addEntry("app", project.path("assets/app.js"))
                    .enableVersioning(b.isProduction())
                    .enableIntegrityHashes(b.isProduction(), "sha384")
                    .copyFiles({
                        from: "assets/images",
                        to: "img/[name].[ext]",
                        pattern: /\.png$/,
                    });
            });

            await build(configFn({ command: "build", mode: "development" }));
            const devEp = project.readJson<EncoreEntrypointsManifest>(
                "public/build/entrypoints.json",
            );
            const devMf = project.readJson<EncoreManifest>("public/build/manifest.json");

            expect(devEp.entrypoints.app?.js).toEqual(["/build/assets/app.js"]);
            expect(devEp.entrypoints.app?.css).toEqual(["/build/assets/app.css"]);
            expect(devEp.integrity).toBeUndefined();
            expect(devMf["build/img/hero.png"]).toBe("/build/img/hero.png");
            expect(devMf["build/img/notes.txt"]).toBeUndefined();

            await build(configFn({ command: "build", mode: "production" }));
            const prodEp = project.readJson<EncoreEntrypointsManifest>(
                "public/build/entrypoints.json",
            );

            const prodJs = prodEp.entrypoints.app?.js?.[0] ?? "";
            const prodCss = prodEp.entrypoints.app?.css?.[0] ?? "";
            expect(prodJs).toMatch(/^\/build\/assets\/app-[A-Za-z0-9_-]{8}\.js$/);
            expect(prodCss).toMatch(/^\/build\/assets\/app-[A-Za-z0-9_-]{8}\.css$/);
            expect(prodEp.integrity?.[prodJs]).toMatch(/^sha384-/);
            expect(prodEp.integrity?.[prodCss]).toMatch(/^sha384-/);
        } finally {
            project.cleanup();
        }
    });

    it("supports multi-file JS and CSS entries via addEntry and addStyleEntry", async () => {
        const project = createTempProject("builder-multi-entry");
        try {
            project.writeFile("assets/polyfill.js", "globalThis.__POLYFILL__ = true;\n");
            project.writeFile(
                "assets/main.js",
                "console.log('MAIN_LOADED', globalThis.__POLYFILL__);\n",
            );
            project.writeFile("assets/base.css", ".base { margin: 0; }\n");
            project.writeFile("assets/theme.css", ".theme { color: coral; }\n");

            const builder = new EncoreConfigBuilder();
            builder
                .setViteConfig({ root: project.root, logLevel: "silent" })
                .setOutputPath("public/build")
                .setPublicPath("/build")
                .addEntry("app", ["./assets/polyfill.js", "./assets/main.js"])
                .addStyleEntry("styles", ["./assets/base.css", "./assets/theme.css"]);

            await build(builder.getViteConfig());

            const ep = project.readJson<EncoreEntrypointsManifest>("public/build/entrypoints.json");
            const mf = project.readJson<EncoreManifest>("public/build/manifest.json");

            const appJsPath = ep.entrypoints.app?.js?.[0] ?? "";
            const stylesCssPath = ep.entrypoints.styles?.css?.[0] ?? "";
            expect(appJsPath).toMatch(/^\/build\/assets\/app-/);
            expect(ep.entrypoints.styles?.js).toBeUndefined();
            expect(stylesCssPath).toMatch(/^\/build\/assets\/styles-/);
            expect(mf["build/app.js"]).toBe(appJsPath);
            expect(mf["build/styles.css"]).toBe(stylesCssPath);

            const jsContent = project.readFile(
                `public/build/${appJsPath.replace(/^\/build\//, "")}`,
            );
            expect(jsContent).toContain("__POLYFILL__");
            expect(jsContent).toContain("MAIN_LOADED");

            const cssContent = project.readFile(
                `public/build/${stylesCssPath.replace(/^\/build\//, "")}`,
            );
            expect(cssContent).toContain(".base");
            expect(cssContent).toContain(".theme");
        } finally {
            project.cleanup();
        }
    });
});
