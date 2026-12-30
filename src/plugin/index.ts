import crypto from "crypto";
import fs from "fs";
import path from "path";

import type { Plugin, UserConfig, ViteDevServer } from "vite";
import { collectCopyFiles } from "../copy-files";
import { REACT_REFRESH_PREAMBLE_FILENAME } from "../entrypoints";
import {
    initializeOptions,
    parseOptions,
    resolveOptions,
    type ViteEncorePluginOptions,
} from "../options";
import {
    generateControllersBundle,
    parseStimulusManifest,
    type StimulusBridgeManifest,
} from "../stimulus";
import { isStyleSheet, isUrl, normalizeSlashes, tryRealpath } from "../utilities";
import { State } from "./state";

type EntryInputOption = string | string[] | Record<string, string>;

interface ViteChunkMetadata {
    importedCss?: Set<string>;
}

interface BundleChunkLike {
    type: "chunk";
    name: string;
    fileName: string;
    code: string;
    isEntry: boolean;
    facadeModuleId: string | null;
    imports: string[];
    viteMetadata?: ViteChunkMetadata;
}

interface BundleAssetLike {
    type: "asset";
    name?: string | undefined;
    names: string[];
    fileName: string;
    source: string | Uint8Array;
}

type BundleItemLike = BundleChunkLike | BundleAssetLike;
type BundleMapLike = Record<string, BundleItemLike>;

const VIRTUAL_CONTROLLERS_NAME = "__VITE_ENCORE_PLUGIN_UX_CONTROLLERS__";
const MANIFEST_ENTRY_NAME = "virtual:vite-encore-plugin/manifest";
const ENTRYPOINTS_ENTRY_NAME = "virtual:vite-encore-plugin/entrypoints";

const REACT_REFRESH_PLUGIN_NAMES = new Set([
    "vite:react-refresh",
    "vite:react-babel",
    "vite:react-swc",
]);

const MIME_TYPES: Record<string, string> = {
    ".css": "text/css; charset=utf-8",
    ".gif": "image/gif",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".otf": "font/otf",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ttf": "font/ttf",
    ".txt": "text/plain; charset=utf-8",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".xml": "application/xml; charset=utf-8",
};

function getNormalizedDevBasePathname(base: string | undefined): string {
    if (!base || base === "./" || base === ".") {
        return "/";
    }
    let pathname = base;
    if (isUrl(base)) {
        pathname = new URL(base).pathname;
    }
    pathname = normalizeSlashes(pathname);
    if (!pathname.startsWith("/")) {
        pathname = `/${pathname}`;
    }
    return pathname.endsWith("/") ? pathname : `${pathname}/`;
}

function getImportedCss(chunk: { viteMetadata?: unknown }): Set<string> | undefined {
    const metadata = chunk.viteMetadata;
    if (metadata && typeof metadata === "object" && "importedCss" in metadata) {
        const importedCss = (metadata as ViteChunkMetadata).importedCss;
        if (importedCss instanceof Set) {
            return importedCss;
        }
    }
    return undefined;
}

function collectTransitiveCss(
    chunk: BundleChunkLike,
    bundle: BundleMapLike,
    seenChunks: Set<string> = new Set(),
    seenCss: Set<string> = new Set(),
): string[] {
    if (seenChunks.has(chunk.fileName)) {
        return [];
    }
    seenChunks.add(chunk.fileName);

    const cssFiles: string[] = [];
    for (const importedFile of chunk.imports) {
        const importedChunk = bundle[importedFile];
        if (importedChunk?.type === "chunk") {
            cssFiles.push(...collectTransitiveCss(importedChunk, bundle, seenChunks, seenCss));
        }
    }

    const importedCss = getImportedCss(chunk);
    if (importedCss?.size) {
        for (const cssFile of importedCss) {
            if (!seenCss.has(cssFile)) {
                seenCss.add(cssFile);
                cssFiles.push(cssFile);
            }
        }
    }

    return cssFiles;
}

function resolveListeningServerUrl(server: ViteDevServer, fallbackUrl: URL): URL {
    if (server.config.server.origin) {
        return new URL(server.config.server.origin);
    }

    const address = server.httpServer?.address();
    if (address && typeof address === "object") {
        const protocol = server.config.server.https ? "https" : "http";
        const configuredHost = server.config.server.host;
        let host: string;
        if (
            typeof configuredHost === "string" &&
            configuredHost !== "0.0.0.0" &&
            configuredHost !== "::" &&
            configuredHost !== ""
        ) {
            host = configuredHost;
        } else if (
            address.address &&
            address.address !== "::" &&
            address.address !== "0.0.0.0" &&
            address.address !== "::1" &&
            address.address !== "127.0.0.1"
        ) {
            host = address.address;
        } else {
            host = "localhost";
        }
        const formattedHost = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
        return new URL(`${protocol}://${formattedHost}:${address.port}`);
    }

    return fallbackUrl;
}

/**
 * Vite Encore Plugin
 * @param options - Optional. Plugin options
 * @returns
 */
export function viteEncorePlugin(options?: ViteEncorePluginOptions): Plugin {
    const state = new State(initializeOptions(parseOptions(options)));

    const loadStimulusControllers = (
        root: string,
        warnIfMissing: boolean,
    ): StimulusBridgeManifest | undefined => {
        if (!state.pluginOptions.enableStimulusBridge?.enabled) {
            return undefined;
        }

        const resolvedPath = path.resolve(
            root,
            state.pluginOptions.enableStimulusBridge.controllerJsonPath,
        );
        state.controllersJsonPath = resolvedPath;

        if (fs.existsSync(resolvedPath)) {
            const controllersData = parseStimulusManifest(
                JSON.parse(fs.readFileSync(resolvedPath, "utf8")),
            );
            const generated = generateControllersBundle(controllersData, root);
            state.controllersCode = generated.controllersCode;
            state.eagerAutoimports = generated.eagerAutoimports;
            return controllersData;
        }

        if (warnIfMissing) {
            console.warn(
                `The file "${state.pluginOptions.enableStimulusBridge.controllerJsonPath}" could not be found.`,
            );
        }
        state.controllersCode = "{}";
        state.eagerAutoimports = [];
        return undefined;
    };

    return {
        name: "vite-encore-plugin",
        config: (config) => {
            if (state.pluginOptions.enableStimulusBridge?.enabled) {
                const pluginConfig: UserConfig = {
                    resolve: {
                        alias: {
                            "@symfony/stimulus-bridge": "vite-encore-plugin/stimulus-bridge",
                        },
                    },
                    optimizeDeps: {
                        exclude: ["@symfony/stimulus-bridge", "vite-encore-plugin/stimulus-bridge"],
                    },
                };

                const root = config.root ? path.resolve(config.root) : process.cwd();
                const controllersData = loadStimulusControllers(root, true);

                if (controllersData?.entrypoints.length) {
                    const existingInput =
                        config.build?.rolldownOptions?.input ?? config.build?.rollupOptions?.input;
                    let input: EntryInputOption;
                    if (
                        existingInput &&
                        typeof existingInput === "object" &&
                        !Array.isArray(existingInput)
                    ) {
                        input = {};
                        for (const name of controllersData.entrypoints) {
                            input[name] = name;
                        }
                    } else {
                        input = controllersData.entrypoints;
                    }

                    pluginConfig.build = {
                        rollupOptions: {
                            input,
                        },
                    };
                }

                return pluginConfig;
            }

            return void 0;
        },
        configResolved: (config) => {
            const resolvedOptions = resolveOptions(config, state.pluginOptions);
            state.resolvedOptions = resolvedOptions;

            if (state.pluginOptions.enableStimulusBridge?.enabled) {
                const expectedPath = path.resolve(
                    config.root,
                    state.pluginOptions.enableStimulusBridge.controllerJsonPath,
                );
                if (state.controllersJsonPath !== expectedPath) {
                    loadStimulusControllers(config.root, false);
                }
            }

            state.manifestBuilder.applyOptions(resolvedOptions);
            state.entrypointsBuilder.applyOptions(resolvedOptions);
        },
        buildStart: function () {
            state.resetBuildState();

            if (state.pluginOptions.enableStimulusBridge?.enabled) {
                const root = state.resolvedOptions?.viteOptions.root ?? process.cwd();
                loadStimulusControllers(root, false);
                if (state.controllersJsonPath && fs.existsSync(state.controllersJsonPath)) {
                    this.addWatchFile(state.controllersJsonPath);
                }
            }
        },
        configureServer: (server) => {
            const hasReactRefresh = server.config.plugins.some((plugin) =>
                REACT_REFRESH_PLUGIN_NAMES.has(plugin.name),
            );
            const basePathname = getNormalizedDevBasePathname(server.config.base);

            if (hasReactRefresh) {
                const preamblePathname = `${basePathname}${REACT_REFRESH_PREAMBLE_FILENAME}`;
                const rootPreamblePathname = `/${REACT_REFRESH_PREAMBLE_FILENAME}`;
                server.middlewares.use((req, res, next) => {
                    const reqPathname = req.url?.split("?", 1)[0];
                    if (reqPathname === preamblePathname || reqPathname === rootPreamblePathname) {
                        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
                        res.end(
                            `import RefreshRuntime from ${JSON.stringify(`${basePathname}@react-refresh`)};\n` +
                                "RefreshRuntime.injectIntoGlobalHook(window);\n" +
                                "window.$RefreshReg$ = () => {};\n" +
                                "window.$RefreshSig$ = () => (type) => type;\n" +
                                "window.__vite_plugin_react_preamble_installed__ = true;\n",
                        );
                        return;
                    }
                    next();
                });
            }

            const copyFileRouteMap = new Map<string, string>();
            if (state.pluginOptions.copyFiles.length > 0) {
                server.middlewares.use((req, res, next) => {
                    const reqPathname = req.url?.split("?", 1)[0];
                    if (reqPathname) {
                        const stripped = reqPathname.startsWith(basePathname)
                            ? reqPathname.slice(basePathname.length)
                            : reqPathname.replace(/^\/+/, "");
                        const sourcePath = copyFileRouteMap.get(stripped);
                        if (sourcePath && fs.existsSync(sourcePath)) {
                            const ext = path.extname(sourcePath).toLowerCase();
                            const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
                            res.setHeader("Content-Type", contentType);
                            res.end(fs.readFileSync(sourcePath));
                            return;
                        }
                    }
                    next();
                });
            }

            const writeDevFiles = (serverUrl?: URL) => {
                state.resetBuildState();
                state.entrypointsBuilder.useDevServer(serverUrl);
                state.manifestBuilder.useDevServer(serverUrl);
                state.entrypointsBuilder.injectDevServerEntrypoints(
                    server,
                    state.manifestBuilder,
                    hasReactRefresh,
                );

                copyFileRouteMap.clear();
                if (state.pluginOptions.copyFiles.length > 0) {
                    const copiedFiles = collectCopyFiles(
                        state.pluginOptions.copyFiles,
                        server.config.root,
                    );
                    for (const copied of copiedFiles) {
                        copyFileRouteMap.set(copied.manifestKey, copied.sourcePath);
                        state.manifestBuilder.addAsset(copied.manifestKey, copied.manifestKey);
                    }
                }

                const entrypointsManifest = state.entrypointsBuilder.build();
                const manifest = {
                    ...state.pluginOptions.manifestOptions.seed,
                    ...state.manifestBuilder.build(),
                };

                const outDir = path.resolve(server.config.root, server.config.build.outDir);
                fs.mkdirSync(outDir, { recursive: true });

                fs.writeFileSync(
                    path.join(outDir, "entrypoints.json"),
                    JSON.stringify(entrypointsManifest, null, 2),
                );
                fs.writeFileSync(
                    path.join(
                        outDir,
                        state.pluginOptions.manifestOptions.fileName ?? "manifest.json",
                    ),
                    JSON.stringify(manifest, null, 2),
                );
            };

            writeDevFiles();

            server.httpServer?.once("listening", () => {
                const fallbackUrl =
                    state.resolvedOptions?.serverUrl ?? new URL("http://localhost:5173");
                const actualServerUrl = resolveListeningServerUrl(server, fallbackUrl);
                writeDevFiles(actualServerUrl);
            });

            if (state.pluginOptions.enableStimulusBridge?.enabled && state.controllersJsonPath) {
                const targetControllersPath = tryRealpath(state.controllersJsonPath);
                server.watcher.add(targetControllersPath);

                const handleControllersChange = (changedFile: string) => {
                    if (tryRealpath(changedFile) !== targetControllersPath) {
                        return;
                    }
                    try {
                        loadStimulusControllers(server.config.root, false);
                    } catch (error) {
                        server.config.logger.error(
                            `Failed to reload "${targetControllersPath}": ${String(error)}`,
                        );
                        return;
                    }

                    for (const mod of server.moduleGraph.idToModuleMap.values()) {
                        if (
                            mod.id &&
                            (mod.id.includes("stimulus-bridge") ||
                                mod.id.includes("dist/web/bridge"))
                        ) {
                            server.moduleGraph.invalidateModule(mod);
                        }
                    }
                    server.ws.send({ type: "full-reload", path: "*" });
                };

                server.watcher.on("change", handleControllersChange);
                server.watcher.on("add", handleControllersChange);
                server.watcher.on("unlink", handleControllersChange);
            }
        },
        transform: {
            order: "pre",
            handler: (code) => {
                if (code.includes(VIRTUAL_CONTROLLERS_NAME) && state.controllersCode) {
                    const replacement = `(${state.controllersCode})`;
                    const autoimportPrefix =
                        state.eagerAutoimports.length > 0
                            ? `${state.eagerAutoimports.map((spec) => `import ${JSON.stringify(spec)};`).join("\n")}\n`
                            : "";
                    return {
                        code:
                            autoimportPrefix +
                            code.replaceAll(VIRTUAL_CONTROLLERS_NAME, () => replacement),
                    };
                }

                return void 0;
            },
        },
        renderChunk: {
            order: "post",
            handler: (_code, chunk, options) => {
                if (chunk.isEntry && chunk.facadeModuleId && isStyleSheet(chunk.facadeModuleId)) {
                    const name = options.format === "es" ? chunk.name : `${chunk.name}-legacy`;
                    const importedCss = getImportedCss(chunk);
                    const cssFiles = importedCss?.size ? Array.from(importedCss) : [];
                    state.pureCssEntries.set(`${options.format}:${name}`, { name, cssFiles });
                }
                return null;
            },
        },
        generateBundle: {
            order: "post",
            handler: function (this, options, bundle) {
                const bundleMap = bundle as unknown as BundleMapLike;
                const isCssCodeSplit =
                    state.resolvedOptions?.viteOptions.build.cssCodeSplit ?? true;
                const sharedCssAssets: string[] = [];
                if (!isCssCodeSplit) {
                    for (const item of Object.values(bundleMap)) {
                        if (item.type === "asset" && item.fileName.endsWith(".css")) {
                            sharedCssAssets.push(item.fileName);
                        }
                    }
                }

                const handledPureCssEntries = new Set<string>();
                const assets: BundleAssetLike[] = [];

                for (const item of Object.values(bundleMap)) {
                    if (item.type === "chunk") {
                        if (item.isEntry) {
                            const isStyleEntry = Boolean(
                                item.facadeModuleId && isStyleSheet(item.facadeModuleId),
                            );
                            const name =
                                options.format === "es" ? item.name : `${item.name}-legacy`;
                            if (isStyleEntry) {
                                handledPureCssEntries.add(`${options.format}:${name}`);
                            }

                            const js: string[] = isStyleEntry ? [] : [item.fileName];
                            const css = collectTransitiveCss(item, bundleMap);
                            if (!isCssCodeSplit) {
                                for (const sharedCss of sharedCssAssets) {
                                    if (!css.includes(sharedCss)) {
                                        css.push(sharedCss);
                                    }
                                }
                            }

                            state.entrypointsBuilder.addEntry(name, js, css);

                            if (!isStyleEntry) {
                                state.manifestBuilder.addAsset(`${name}.js`, item.fileName);
                            }

                            const directCssSet = getImportedCss(item);
                            const directCss = directCssSet?.size ? Array.from(directCssSet) : [];
                            if (directCss.length > 0 && directCss[0]) {
                                state.manifestBuilder.addAsset(`${name}.css`, directCss[0]);
                                for (let i = 1; i < directCss.length; i++) {
                                    const extraCss = directCss[i];
                                    if (extraCss) {
                                        state.manifestBuilder.addAsset(extraCss);
                                    }
                                }
                            } else if (isStyleEntry && css[0]) {
                                state.manifestBuilder.addAsset(`${name}.css`, css[0]);
                            }
                        } else {
                            state.manifestBuilder.addAsset(item.fileName);
                        }
                    } else {
                        assets.push(item);
                    }
                }

                // Pure-CSS entry chunks are removed by vite:css-post before post generateBundle.
                // Restore them from records captured in renderChunk.
                const formatPrefix = `${options.format}:`;
                for (const [key, record] of state.pureCssEntries.entries()) {
                    if (!key.startsWith(formatPrefix) || handledPureCssEntries.has(key)) {
                        continue;
                    }
                    const existingCss = record.cssFiles.filter((cssFile) => cssFile in bundle);
                    if (existingCss.length > 0) {
                        state.entrypointsBuilder.addEntry(record.name, [], existingCss);
                        if (existingCss[0]) {
                            state.manifestBuilder.addAsset(`${record.name}.css`, existingCss[0]);
                        }
                        for (let i = 1; i < existingCss.length; i++) {
                            const extraCss = existingCss[i];
                            if (extraCss) {
                                state.manifestBuilder.addAsset(extraCss);
                            }
                        }
                    }
                }

                for (const asset of assets) {
                    if (
                        asset.name === MANIFEST_ENTRY_NAME ||
                        asset.name === ENTRYPOINTS_ENTRY_NAME
                    ) {
                        continue;
                    }
                    if (!isCssCodeSplit && asset.fileName.endsWith(".css") && asset.names[0]) {
                        state.manifestBuilder.addAsset(asset.names[0], asset.fileName);
                    } else {
                        state.manifestBuilder.addAsset(asset.fileName);
                    }
                }

                if (state.pluginOptions.copyFiles.length > 0 && state.resolvedOptions) {
                    const copiedFiles = collectCopyFiles(
                        state.pluginOptions.copyFiles,
                        state.resolvedOptions.viteOptions.root,
                    );
                    for (const copied of copiedFiles) {
                        this.emitFile({
                            type: "asset",
                            fileName: copied.destPath,
                            source: copied.source,
                        });
                        state.manifestBuilder.addAsset(copied.manifestKey, copied.destPath);
                    }
                }

                if (state.pluginOptions.enableIntegrityHashes?.enabled) {
                    const referencedFiles = state.entrypointsBuilder.getReferencedFiles();
                    for (const [fileName, item] of Object.entries(bundle)) {
                        if (
                            item.name === MANIFEST_ENTRY_NAME ||
                            item.name === ENTRYPOINTS_ENTRY_NAME
                        ) {
                            continue;
                        }
                        if (!referencedFiles.has(normalizeSlashes(fileName))) {
                            continue;
                        }
                        const hashes = state.pluginOptions.enableIntegrityHashes.algorithms.map(
                            (algorithm) => {
                                return (
                                    `${algorithm}-` +
                                    crypto
                                        .createHash(algorithm)
                                        .update(item.type === "chunk" ? item.code : item.source)
                                        .digest("base64")
                                );
                            },
                        );
                        state.entrypointsBuilder.addIntegrityEntry(fileName, hashes.join(" "));
                    }
                }

                const manifest = {
                    ...state.pluginOptions.manifestOptions.seed,
                    ...state.manifestBuilder.build(),
                };
                this.emitFile({
                    name: MANIFEST_ENTRY_NAME,
                    fileName: state.pluginOptions.manifestOptions.fileName ?? "manifest.json",
                    type: "asset",
                    source: JSON.stringify(manifest, null, 2),
                });

                const entrypointsManifest = state.entrypointsBuilder.build();
                this.emitFile({
                    name: ENTRYPOINTS_ENTRY_NAME,
                    fileName: "entrypoints.json",
                    type: "asset",
                    source: JSON.stringify(entrypointsManifest, null, 2),
                });
            },
        },
    };
}
