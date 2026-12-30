import type { EncoreEntrypointsManifest } from "@/entrypoints.ts";
import viteEncorePlugin from "@/index.ts";
import type { EncoreManifest } from "@/manifest.ts";
import { createTempProject } from "@/tests/helpers.ts";
import crypto from "node:crypto";
import { build, type InlineConfig } from "vite";
import { describe, expect, it } from "vitest";

describe("viteEncorePlugin (production build)", () => {
    it("generates entrypoints.json and manifest.json with transitive CSS, pure CSS entries, SRI hashes, publicDir, and copyFiles", async () => {
        const project = createTempProject("build-core");
        try {
            project.writeFile("assets/shared.css", ".shared { color: red; }\n");
            project.writeFile(
                "assets/shared.js",
                "import './shared.css'; export const shared = () => 'shared';\n",
            );
            project.writeFile("assets/app.css", ".app { color: blue; }\n");
            project.writeFile(
                "assets/app.js",
                "import './app.css'; import { shared } from './shared.js'; console.log(shared(), 'v1');\n",
            );
            project.writeFile(
                "assets/admin.js",
                "import { shared } from './shared.js'; console.log(shared(), 'admin');\n",
            );
            project.writeFile("assets/only.css", ".only { color: green; }\n");
            project.writeFile("assets/public/favicon.ico", "ICO-BYTES");
            project.writeFile("assets/images/logo.png", "PNG-LOGO");
            project.writeFile("assets/images/nested/icon.png", "PNG-ICON");
            project.writeFile("assets/images/readme.txt", "SKIP-ME");

            const plugin = viteEncorePlugin({
                enableIntegrityHashes: { enabled: true },
                copyFiles: {
                    from: "assets/images",
                    to: "images/[path][name].[hash:8].[ext]",
                    pattern: /\.png$/,
                },
            });

            const config: InlineConfig = {
                root: project.root,
                logLevel: "silent",
                base: "/build/",
                publicDir: "assets/public",
                build: {
                    outDir: "public/build",
                    sourcemap: true,
                    rollupOptions: {
                        input: {
                            app: project.path("assets/app.js"),
                            admin: project.path("assets/admin.js"),
                            only: project.path("assets/only.css"),
                        },
                    },
                },
                plugins: [plugin],
            };

            await build(config);

            const entrypoints = project.readJson<EncoreEntrypointsManifest>(
                "public/build/entrypoints.json",
            );
            const manifest = project.readJson<EncoreManifest>("public/build/manifest.json");

            expect(entrypoints.entrypoints.app?.js).toHaveLength(1);
            expect(entrypoints.entrypoints.app?.css).toHaveLength(2);
            expect(entrypoints.entrypoints.admin?.js).toHaveLength(1);
            expect(entrypoints.entrypoints.admin?.css).toHaveLength(1);
            expect(entrypoints.entrypoints.only?.js).toBeUndefined();
            expect(entrypoints.entrypoints.only?.css).toHaveLength(1);

            const referencedUrls = new Set<string>();
            for (const entry of Object.values(entrypoints.entrypoints)) {
                for (const url of entry.js ?? []) referencedUrls.add(url);
                for (const url of entry.css ?? []) referencedUrls.add(url);
            }
            expect(entrypoints.integrity).toBeDefined();
            expect(new Set(Object.keys(entrypoints.integrity ?? {}))).toEqual(referencedUrls);

            for (const [url, sri] of Object.entries(entrypoints.integrity ?? {})) {
                const relPath = url.replace(/^\/build\//, "");
                const bytes = project.readBuffer(`public/build/${relPath}`);
                const expected = `sha384-${crypto.createHash("sha384").update(bytes).digest("base64")}`;
                expect(sri).toBe(expected);
            }

            expect(manifest["build/app.js"]).toBe(entrypoints.entrypoints.app?.js?.[0]);
            expect(manifest["build/app.css"]).toMatch(/^\/build\/assets\/app-/);
            expect(manifest["build/admin.js"]).toBe(entrypoints.entrypoints.admin?.js?.[0]);
            expect(manifest["build/only.css"]).toBe(entrypoints.entrypoints.only?.css?.[0]);
            expect(manifest["build/assets/shared.css"]).toMatch(/^\/build\/assets\/shared-/);
            expect(manifest["build/favicon.ico"]).toBe("/build/favicon.ico");

            const logoUrl = manifest["build/images/logo.png"] ?? "";
            const iconUrl = manifest["build/images/nested/icon.png"] ?? "";
            expect(logoUrl).toMatch(/^\/build\/images\/logo\.[a-f0-9]{8}\.png$/);
            expect(iconUrl).toMatch(/^\/build\/images\/nested\/icon\.[a-f0-9]{8}\.png$/);
            expect(manifest["build/images/readme.txt"]).toBeUndefined();
            expect(project.exists(`public/build/${logoUrl.replace(/^\/build\//, "")}`)).toBe(true);
            expect(project.exists(`public/build/${iconUrl.replace(/^\/build\//, "")}`)).toBe(true);

            // Rebuild with the SAME plugin instance to ensure watch/rebuild resets state
            project.writeFile(
                "assets/app.js",
                "import './app.css'; import { shared } from './shared.js'; console.log(shared(), 'v2-changed');\n",
            );
            await build(config);

            const entrypointsAfter = project.readJson<EncoreEntrypointsManifest>(
                "public/build/entrypoints.json",
            );
            expect(entrypointsAfter.entrypoints.app?.js).toHaveLength(1);
            expect(entrypointsAfter.entrypoints.app?.css).toHaveLength(2);
            expect(entrypointsAfter.entrypoints.app?.js?.[0]).not.toBe(
                entrypoints.entrypoints.app?.js?.[0],
            );
            expect(Object.keys(entrypointsAfter.integrity ?? {})).toHaveLength(
                Object.keys(entrypoints.integrity ?? {}).length,
            );
        } finally {
            project.cleanup();
        }
    });

    it("supports build.cssCodeSplit: false", async () => {
        const project = createTempProject("build-single-css");
        try {
            project.writeFile("assets/app.css", ".app { color: purple; }\n");
            project.writeFile("assets/app.js", "import './app.css'; console.log('single');\n");

            await build({
                root: project.root,
                logLevel: "silent",
                base: "/build/",
                publicDir: false,
                build: {
                    outDir: "public/build",
                    cssCodeSplit: false,
                    rollupOptions: {
                        input: { app: project.path("assets/app.js") },
                    },
                },
                plugins: [viteEncorePlugin()],
            });

            const entrypoints = project.readJson<EncoreEntrypointsManifest>(
                "public/build/entrypoints.json",
            );
            const manifest = project.readJson<EncoreManifest>("public/build/manifest.json");

            expect(entrypoints.entrypoints.app?.css).toHaveLength(1);
            expect(manifest["build/style.css"]).toBe(entrypoints.entrypoints.app?.css?.[0]);
        } finally {
            project.cleanup();
        }
    });

    it("supports multiple integrity algorithms, custom manifestOptions, CDN base URLs, and copyFiles options", async () => {
        const project = createTempProject("build-options");
        try {
            project.writeFile("assets/app.js", "console.log('cdn');\n");
            project.writeFile("assets/static/top.txt", "TOP");
            project.writeFile("assets/static/sub/deep.txt", "DEEP");

            await build({
                root: project.root,
                logLevel: "silent",
                base: "https://cdn.example.com/assets",
                publicDir: false,
                build: {
                    outDir: "public/dist",
                    rollupOptions: {
                        input: { app: project.path("assets/app.js") },
                    },
                },
                plugins: [
                    viteEncorePlugin({
                        enableIntegrityHashes: {
                            enabled: true,
                            algorithms: ["sha256", "sha384"],
                        },
                        manifestOptions: {
                            fileName: "custom-manifest.json",
                            keyPrefix: "dist/",
                            seed: {
                                "dist/seeded.txt": "https://cdn.example.com/assets/seeded.txt",
                            },
                            removeKeyHash: false,
                        },
                        copyFiles: {
                            from: "assets/static",
                            to: "files/[path][name].[ext]",
                            includeSubdirectories: false,
                        },
                    }),
                ],
            });

            const entrypoints = project.readJson<EncoreEntrypointsManifest>(
                "public/dist/entrypoints.json",
            );
            const manifest = project.readJson<EncoreManifest>("public/dist/custom-manifest.json");

            const appJs = entrypoints.entrypoints.app?.js?.[0] ?? "";
            expect(appJs).toMatch(
                /^https:\/\/cdn\.example\.com\/assets\/assets\/app-[A-Za-z0-9_-]{8}\.js$/,
            );
            expect(entrypoints.integrity?.[appJs]).toMatch(/^sha256-\S+ sha384-\S+$/);

            expect(manifest["dist/seeded.txt"]).toBe("https://cdn.example.com/assets/seeded.txt");
            expect(manifest["dist/files/top.txt"]).toBe(
                "https://cdn.example.com/assets/files/top.txt",
            );
            expect(manifest["dist/files/sub/deep.txt"]).toBeUndefined();
        } finally {
            project.cleanup();
        }
    });

    it("supports explicit empty keyPrefix and validates options safely", async () => {
        const project = createTempProject("build-validation");
        try {
            project.writeFile("assets/app.js", "console.log('empty-prefix');\n");

            await build({
                root: project.root,
                logLevel: "silent",
                base: "/build/",
                publicDir: false,
                build: {
                    outDir: "public/build",
                    rollupOptions: {
                        input: { app: project.path("assets/app.js") },
                    },
                },
                plugins: [
                    viteEncorePlugin({
                        enableIntegrityHashes: { enabled: false },
                        manifestOptions: { keyPrefix: "" },
                    }),
                ],
            });

            const manifest = project.readJson<EncoreManifest>("public/build/manifest.json");
            expect(manifest["app.js"]).toBeDefined();
            expect(manifest["build/app.js"]).toBeUndefined();

            const callUnsafe = viteEncorePlugin as (
                opts?: unknown,
            ) => ReturnType<typeof viteEncorePlugin>;
            expect(() => callUnsafe(null)).not.toThrow();
            expect(() =>
                callUnsafe({
                    manifestOptions: null,
                    enableIntegrityHashes: null,
                    enableStimulusBridge: null,
                }),
            ).not.toThrow();
            expect(() => callUnsafe({ manifestOptions: { fileName: "" } })).not.toThrow();
            expect(() => callUnsafe([])).toThrow(TypeError);
            expect(() =>
                callUnsafe({ manifestOptions: { keyPrefix: "https://cdn.example.com/" } }),
            ).toThrow(/absolute URL/);
            expect(() =>
                callUnsafe({ enableIntegrityHashes: { enabled: true, algorithms: [] } }),
            ).toThrow(/at least one algorithm/);

            await expect(
                build({
                    root: project.root,
                    logLevel: "silent",
                    base: "https://cdn.example.com/build/",
                    publicDir: false,
                    build: {
                        outDir: "public/cdn-fail",
                        rollupOptions: { input: { app: project.path("assets/app.js") } },
                    },
                    plugins: [viteEncorePlugin()],
                }),
            ).rejects.toThrow(/manifestOptions\.keyPrefix must be set/);
        } finally {
            project.cleanup();
        }
    });
});
