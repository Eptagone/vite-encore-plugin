import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Application, Controller, type ControllerConstructor } from "@hotwired/stimulus";
import { build, createServer, type ViteDevServer } from "vite";
import { describe, expect, it, vi } from "vitest";
import viteEncorePlugin from "@/index.ts";
import { startStimulusApp } from "@/stimulus/bridge.ts";
import type { EncoreEntrypointsManifest } from "@/entrypoints.ts";
import { createTempProject, type TempProject } from "@/tests/helpers.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

function setupStimulusFixture(project: TempProject): void {
    fs.mkdirSync(project.path("node_modules/@hotwired"), { recursive: true });
    fs.symlinkSync(
        path.join(REPO_ROOT, "node_modules/@hotwired/stimulus"),
        project.path("node_modules/@hotwired/stimulus"),
    );
    fs.symlinkSync(REPO_ROOT, project.path("node_modules/vite-encore-plugin"));

    project.writeFile(
        "node_modules/@acme/ux-demo/package.json",
        JSON.stringify(
            {
                name: "@acme/ux-demo",
                version: "1.0.0",
                symfony: {
                    controllers: {
                        eager_one: {
                            main: "./dist/eager.js",
                            name: "pkg-default-name",
                            enabled: true,
                            fetch: "eager",
                            autoimport: { "@acme/ux-demo/dist/eager.css": true },
                        },
                        lazy_one: {
                            main: "dist/lazy.js",
                            enabled: true,
                            fetch: "lazy",
                            autoimport: { "@acme/ux-demo/dist/lazy.css": true },
                        },
                        disabled_one: {
                            main: "dist/disabled.js",
                            enabled: false,
                            fetch: "eager",
                        },
                    },
                },
            },
            null,
            2,
        ),
    );
    project.writeFile(
        "node_modules/@acme/ux-demo/dist/eager.js",
        "import { Controller } from '@hotwired/stimulus'; export default class EagerCtrl extends Controller {}\n",
    );
    project.writeFile("node_modules/@acme/ux-demo/dist/eager.css", ".ux-eager { color: red; }\n");
    project.writeFile(
        "node_modules/@acme/ux-demo/dist/lazy.js",
        "import { Controller } from '@hotwired/stimulus'; export default class LazyCtrl extends Controller {}\n",
    );
    project.writeFile("node_modules/@acme/ux-demo/dist/lazy.css", ".ux-lazy { color: blue; }\n");
    project.writeFile(
        "node_modules/@acme/ux-demo/dist/disabled.js",
        "export default class DisabledCtrl {}\n",
    );

    project.writeFile(
        "node_modules/plain-ux/package.json",
        JSON.stringify(
            {
                name: "plain-ux",
                version: "1.0.0",
                symfony: {
                    controllers: {
                        my_widget: {
                            main: "dist/widget.js",
                            enabled: true,
                            fetch: "lazy",
                        },
                    },
                },
            },
            null,
            2,
        ),
    );
    project.writeFile(
        "node_modules/plain-ux/dist/widget.js",
        "import { Controller } from '@hotwired/stimulus'; export default class WidgetCtrl extends Controller {}\n",
    );

    project.writeFile(
        "assets/controllers.json",
        JSON.stringify(
            {
                controllers: {
                    "@acme/ux-demo": {
                        eager_one: {
                            name: "custom/user_override",
                            enabled: true,
                            fetch: "eager",
                        },
                        lazy_one: {
                            enabled: true,
                        },
                        disabled_one: {
                            enabled: false,
                        },
                    },
                    "plain-ux": {
                        my_widget: {
                            enabled: true,
                        },
                    },
                },
                entrypoints: [],
            },
            null,
            2,
        ),
    );

    project.writeFile(
        "assets/app.js",
        "import { startStimulusApp } from '@symfony/stimulus-bridge'; export const app = startStimulusApp();\n",
    );
}

describe("Stimulus Bridge", () => {
    it("bundles scoped and unscoped UX controllers with .default unwrapping, eager/lazy autoimports, name precedence, and fetch fallback", async () => {
        const project = createTempProject("stimulus-build");
        try {
            setupStimulusFixture(project);

            await build({
                root: project.root,
                logLevel: "silent",
                base: "/build/",
                publicDir: false,
                build: {
                    outDir: "public/build",
                    minify: false,
                    rollupOptions: {
                        input: { app: project.path("assets/app.js") },
                    },
                },
                plugins: [viteEncorePlugin({ enableStimulusBridge: { enabled: true } })],
            });

            const entrypoints = project.readJson<EncoreEntrypointsManifest>(
                "public/build/entrypoints.json",
            );
            const appJsPath = entrypoints.entrypoints.app?.js?.[0] ?? "";
            const appCssPath = entrypoints.entrypoints.app?.css?.[0] ?? "";
            expect(appJsPath).not.toBe("");
            expect(appCssPath).not.toBe("");

            const entryCss = project.readFile(
                `public/build/${appCssPath.replace(/^\/build\//, "")}`,
            );
            expect(entryCss).toMatch(/\.ux-eager/);

            const entryJs = project.readFile(`public/build/${appJsPath.replace(/^\/build\//, "")}`);
            expect(entryJs).toMatch(/"custom--user-override"/);
            expect(entryJs).not.toMatch(/pkg-default-name/);
            expect(entryJs).toMatch(/"acme--ux-demo--lazy-one":\s*\[.*?,\s*true\]/s);
            expect(entryJs).toMatch(/"plain-ux--my-widget":\s*\[.*?,\s*true\]/s);
            expect(entryJs).not.toMatch(/disabled_one|disabled-one/);
            expect(entryJs).toMatch(/\.default/);

            const builtAssets = fs.readdirSync(project.path("public/build/assets"));
            expect(builtAssets.some((file) => file.includes("lazy") && file.endsWith(".css"))).toBe(
                true,
            );
        } finally {
            project.cleanup();
        }
    });

    it("safely runs startStimulusApp without plugin transform and normalizes local controllers", async () => {
        const registered = new Map<string, ControllerConstructor>();
        const startSpy = vi.spyOn(Application, "start").mockImplementation((() => ({
            debug: false,
            controllers: [],
            register(identifier: string, ctor: ControllerConstructor) {
                registered.set(identifier, ctor);
            },
        })) as unknown as typeof Application.start);

        try {
            class DirectCtrl extends Controller {}
            class FunctionLoaderCtrl extends Controller {}
            class NestedCtrl extends Controller {}
            class RelativeNestedCtrl extends Controller {}

            startStimulusApp(
                {
                    "./controllers/hello_controller.js": DirectCtrl,
                    "./controllers/bye-controller.ts": function () {
                        return Promise.resolve({ default: FunctionLoaderCtrl });
                    },
                    "controllers/admin/controllers/nested_item_controller.js": () =>
                        Promise.resolve({ default: NestedCtrl }),
                    "./controllers/sub/controllers/other-controller.tsx": () =>
                        Promise.resolve({ default: RelativeNestedCtrl }),
                },
                {
                    shouldEagerLoad: (key) => !key.includes("hello_controller"),
                },
            );

            await new Promise((resolve) => setTimeout(resolve, 20));

            expect(registered.get("hello")).toBe(DirectCtrl);
            expect(registered.get("bye")).toBe(FunctionLoaderCtrl);
            expect(registered.get("admin--controllers--nested-item")).toBe(NestedCtrl);
            expect(registered.get("sub--controllers--other")).toBe(RelativeNestedCtrl);
        } finally {
            startSpy.mockRestore();
        }
    });

    it("excludes bridge from optimizeDeps and reloads controllers when controllers.json changes in dev server", async () => {
        const project = createTempProject("stimulus-dev");
        let server: ViteDevServer | undefined;
        try {
            setupStimulusFixture(project);

            server = await createServer({
                root: project.root,
                logLevel: "silent",
                base: "/build/",
                server: { middlewareMode: true },
                build: {
                    outDir: "public/dev-build",
                    rollupOptions: {
                        input: { app: project.path("assets/app.js") },
                    },
                },
                plugins: [viteEncorePlugin({ enableStimulusBridge: true })],
            });

            expect(server.config.optimizeDeps.exclude).toContain("@symfony/stimulus-bridge");
            expect(server.config.optimizeDeps.exclude).toContain(
                "vite-encore-plugin/stimulus-bridge",
            );

            const bridgeCode = fs.readFileSync(path.join(REPO_ROOT, "dist/web/bridge.js"), "utf8");
            const plugin = server.config.plugins.find((p) => p.name === "vite-encore-plugin");
            const transformHandler =
                typeof plugin?.transform === "function"
                    ? plugin.transform
                    : plugin?.transform?.handler;
            expect(transformHandler).toBeDefined();

            const before = await transformHandler?.call(
                {} as never,
                bridgeCode,
                "bridge.js",
                {} as never,
            );
            expect(before).toBeTypeOf("object");
            const beforeCode =
                before && typeof before === "object" && "code" in before ? String(before.code) : "";
            expect(beforeCode).toMatch(/eager\.css/);
            expect(beforeCode).toMatch(/"custom--user-override"/);
            expect(beforeCode).not.toMatch(/__VITE_ENCORE_PLUGIN_UX_CONTROLLERS__/);

            project.writeFile(
                "assets/controllers.json",
                JSON.stringify({
                    controllers: {
                        "plain-ux": {
                            my_widget: { enabled: true, name: "reloaded_widget" },
                        },
                    },
                    entrypoints: [],
                }),
            );
            server.watcher.emit("change", project.path("assets/controllers.json"));

            const after = await transformHandler?.call(
                {} as never,
                bridgeCode,
                "bridge.js",
                {} as never,
            );
            const afterCode =
                after && typeof after === "object" && "code" in after ? String(after.code) : "";
            expect(afterCode).toMatch(/"reloaded-widget"/);
            expect(afterCode).not.toMatch(/custom--user-override/);
        } finally {
            await server?.close();
            project.cleanup();
        }
    });

    it("provides valid TypeScript declarations via stimulus-bridge/overrides", () => {
        const project = createTempProject("stimulus-dts");
        try {
            fs.mkdirSync(project.path("node_modules/@hotwired"), { recursive: true });
            fs.symlinkSync(
                path.join(REPO_ROOT, "node_modules/@hotwired/stimulus"),
                project.path("node_modules/@hotwired/stimulus"),
            );
            fs.symlinkSync(REPO_ROOT, project.path("node_modules/vite-encore-plugin"));

            project.writeFile(
                "test-types.ts",
                [
                    '/// <reference types="vite-encore-plugin/stimulus-bridge/overrides" />',
                    'import { startStimulusApp } from "@symfony/stimulus-bridge";',
                    'import { Controller, type Application } from "@hotwired/stimulus";',
                    "",
                    "class DemoController extends Controller {}",
                    "",
                    "export const app: Application = startStimulusApp({",
                    '    "./controllers/demo_controller.ts": () => Promise.resolve({ default: DemoController }),',
                    '    "./controllers/direct_controller.ts": DemoController,',
                    "}, {",
                    "    debug: true,",
                    "    normalizer: (key) => key.toLowerCase(),",
                    '    shouldEagerLoad: (_key, name) => name === "demo",',
                    "});",
                ].join("\n"),
            );

            project.writeFile(
                "tsconfig.json",
                JSON.stringify({
                    compilerOptions: {
                        target: "ESNext",
                        module: "ESNext",
                        moduleResolution: "Bundler",
                        strict: true,
                        noEmit: true,
                        skipLibCheck: true,
                    },
                    include: ["test-types.ts"],
                }),
            );

            expect(() => {
                execFileSync(
                    path.join(REPO_ROOT, "node_modules/.bin/tsc"),
                    ["-p", project.path("tsconfig.json")],
                    { stdio: "pipe" },
                );
            }).not.toThrow();
        } finally {
            project.cleanup();
        }
    });
});
