import { EventEmitter } from "node:events";
import react from "@vitejs/plugin-react";
import { createServer, type ResolvedConfig, type ViteDevServer } from "vite";
import { describe, expect, it } from "vitest";
import viteEncorePlugin from "@/index.ts";
import type { EncoreEntrypointsManifest } from "@/entrypoints.ts";
import type { EncoreManifest } from "@/manifest.ts";
import { createTempProject, invokeMiddleware } from "@/tests/helpers.ts";

describe("viteEncorePlugin (dev server)", () => {
    it("creates nested outDir recursively, injects React Refresh preamble, serves copyFiles, and respects manifestOptions.fileName", async () => {
        const project = createTempProject("dev-server");
        let server: ViteDevServer | undefined;
        try {
            project.writeFile("assets/app.js", "console.log('dev');\n");
            project.writeFile("assets/only.css", ".only { color: green; }\n");
            project.writeFile("assets/public/favicon.ico", "ICO");
            project.writeFile("assets/images/logo.png", "PNGDATA");

            server = await createServer({
                root: project.root,
                logLevel: "silent",
                base: "/build/",
                publicDir: "assets/public",
                server: { middlewareMode: true },
                build: {
                    outDir: "public/deeply/nested/build",
                    rollupOptions: {
                        input: {
                            app: project.path("assets/app.js"),
                            only: project.path("assets/only.css"),
                        },
                    },
                },
                plugins: [
                    react(),
                    viteEncorePlugin({
                        manifestOptions: { fileName: "custom-manifest.json" },
                        copyFiles: { from: "assets/images", pattern: /\.png$/ },
                    }),
                ],
            });

            const entrypoints = project.readJson<EncoreEntrypointsManifest>(
                "public/deeply/nested/build/entrypoints.json",
            );
            const manifest = project.readJson<EncoreManifest>(
                "public/deeply/nested/build/custom-manifest.json",
            );

            expect(entrypoints.entrypoints["@vite/client"]?.js).toEqual([
                "http://localhost:5173/build/@vite/client",
                "http://localhost:5173/build/@vite-encore/react-refresh",
            ]);
            expect(entrypoints.entrypoints.app?.js).toEqual([
                "http://localhost:5173/build/@vite/client",
                "http://localhost:5173/build/@vite-encore/react-refresh",
                "http://localhost:5173/build/assets/app.js",
            ]);
            expect(entrypoints.entrypoints.only?.js).toEqual([
                "http://localhost:5173/build/@vite/client",
            ]);
            expect(entrypoints.entrypoints.only?.css).toEqual([
                "http://localhost:5173/build/assets/only.css",
            ]);

            expect(manifest["build/app.js"]).toBe("http://localhost:5173/build/assets/app.js");
            expect(manifest["build/only.css"]).toBe("http://localhost:5173/build/assets/only.css");
            expect(manifest["build/favicon.ico"]).toBe("http://localhost:5173/build/favicon.ico");
            expect(manifest["build/logo.png"]).toBe("http://localhost:5173/build/logo.png");

            const preamble = await invokeMiddleware(
                server.middlewares,
                "/build/@vite-encore/react-refresh",
            );
            expect(preamble.statusCode).toBe(200);
            expect(String(preamble.headers["content-type"])).toMatch(/application\/javascript/);
            expect(preamble.body).toMatch(/__vite_plugin_react_preamble_installed__/);
            expect(preamble.body).toMatch(/\/build\/@react-refresh/);

            const logo = await invokeMiddleware(server.middlewares, "/build/logo.png");
            expect(logo.statusCode).toBe(200);
            expect(logo.headers["content-type"]).toBe("image/png");
            expect(logo.body).toBe("PNGDATA");
        } finally {
            await server?.close();
            project.cleanup();
        }
    });

    it("updates entrypoints.json and manifest.json with actual bound port on httpServer listening and derives names for string/array inputs", () => {
        const project = createTempProject("dev-listening");
        try {
            const appFile = project.writeFile("assets/app.js", "console.log('hi');\n");
            const fakeHttpServer = Object.assign(new EventEmitter(), {
                address: () => ({ address: "127.0.0.1", port: 5199, family: "IPv4" }),
            });

            const plugin = viteEncorePlugin();
            const fakeConfig = {
                root: project.root,
                base: "/build/",
                publicDir: "",
                server: { port: 5173, host: undefined, origin: undefined, https: undefined },
                build: {
                    outDir: "public/build",
                    rollupOptions: { input: [appFile] },
                },
                plugins: [],
            } as unknown as ResolvedConfig;

            const configResolved =
                typeof plugin.configResolved === "function"
                    ? plugin.configResolved
                    : plugin.configResolved?.handler;
            const configureServer =
                typeof plugin.configureServer === "function"
                    ? plugin.configureServer
                    : plugin.configureServer?.handler;

            expect(configResolved).toBeDefined();
            expect(configureServer).toBeDefined();

            configResolved?.call({} as never, fakeConfig);
            configureServer?.call(
                {} as never,
                {
                    config: fakeConfig,
                    middlewares: { use() {} },
                    httpServer: fakeHttpServer,
                } as unknown as ViteDevServer,
            );

            const before = project.readJson<EncoreEntrypointsManifest>(
                "public/build/entrypoints.json",
            );
            expect(before.entrypoints.app?.js).toEqual([
                "http://localhost:5173/build/@vite/client",
                "http://localhost:5173/build/assets/app.js",
            ]);

            fakeHttpServer.emit("listening");
            const afterEp = project.readJson<EncoreEntrypointsManifest>(
                "public/build/entrypoints.json",
            );
            const afterMf = project.readJson<EncoreManifest>("public/build/manifest.json");
            expect(afterEp.entrypoints.app?.js).toEqual([
                "http://localhost:5199/build/@vite/client",
                "http://localhost:5199/build/assets/app.js",
            ]);
            expect(afterMf["build/app.js"]).toBe("http://localhost:5199/build/assets/app.js");
        } finally {
            project.cleanup();
        }
    });
});
