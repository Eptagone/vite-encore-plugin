import path from "path";
import type { ViteDevServer } from "vite";
import type { EncoreManifestBuilder } from "./manifest";
import type { ResolvedViteEncorePluginOptions } from "./options";
import { BuilderBase } from "./shared";
import { isStyleSheet, normalizeSlashes, tryRealpath } from "./utilities";

type EntryInputOption = string | string[] | Record<string, string>;

interface EncoreEntrypoint {
    js?: string[];
    css?: string[];
}

interface UnfinishedEncoreEntrypoint {
    js: Set<string>;
    css: Set<string>;
}

export interface EncoreEntrypointsManifest {
    entrypoints: Record<string, EncoreEntrypoint>;
    integrity?: Record<string, string>;
}

export const VITE_CLIENT_FILENAME = "@vite/client";
export const REACT_REFRESH_PREAMBLE_FILENAME = "@vite-encore/react-refresh";

function normalizeDevInputPath(filePath: string, root: string): string {
    if (path.isAbsolute(filePath)) {
        const realRoot = tryRealpath(root);
        const realFile = tryRealpath(filePath);
        const relativePath = path.relative(realRoot, realFile);
        if (!relativePath.startsWith("..") && !path.isAbsolute(relativePath)) {
            return normalizeSlashes(relativePath);
        }
        return `/@fs/${normalizeSlashes(filePath).replace(/^\/+/, "")}`;
    }
    return normalizeSlashes(filePath).replace(/^\.\//, "");
}

function mapInputs(buffer: Map<string, string>, input: EntryInputOption, root: string) {
    if (typeof input === "string") {
        const entryName = path.parse(input).name;
        buffer.set(entryName, normalizeDevInputPath(input, root));
    } else if (Array.isArray(input)) {
        for (const item of input) {
            mapInputs(buffer, item, root);
        }
    } else {
        for (const [key, value] of Object.entries(input)) {
            buffer.set(key, normalizeDevInputPath(value, root));
        }
    }
}

export class EncoreEntrypointsBuilder extends BuilderBase {
    #entrypoints: Map<string, UnfinishedEncoreEntrypoint> = new Map();
    #integrity: Map<string, string> = new Map();

    constructor() {
        super();
    }

    public applyOptions(options: ResolvedViteEncorePluginOptions) {
        this.loadRequiredConfig(options);
    }

    public reset() {
        this.#entrypoints.clear();
        this.#integrity.clear();
    }

    public addEntry(
        name: string,
        scriptFiles?: string[],
        styleFiles?: string[],
    ): UnfinishedEncoreEntrypoint {
        let entry = this.#entrypoints.get(name);
        if (!entry) {
            entry = { js: new Set(), css: new Set() };
            this.#entrypoints.set(name, entry);
        }
        scriptFiles?.forEach((file) => entry.js.add(normalizeSlashes(file)));
        styleFiles?.forEach((file) => entry.css.add(normalizeSlashes(file)));

        return entry;
    }

    public addIntegrityEntry(filename: string, hash: string) {
        this.#integrity.set(normalizeSlashes(filename), hash);
    }

    public getReferencedFiles(): Set<string> {
        const referenced = new Set<string>();
        for (const entry of this.#entrypoints.values()) {
            for (const js of entry.js) {
                referenced.add(js);
            }
            for (const css of entry.css) {
                referenced.add(css);
            }
        }
        return referenced;
    }

    public build(): Readonly<EncoreEntrypointsManifest> {
        const manifest: EncoreEntrypointsManifest = {
            entrypoints: {},
        };
        for (const [key, entry] of this.#entrypoints.entries()) {
            if (entry.js.size || entry.css.size) {
                manifest.entrypoints[key] = {};
                for (const js of entry.js.values()) {
                    manifest.entrypoints[key].js ??= [];
                    manifest.entrypoints[key].js.push(this.applyBasePath(js));
                }
                for (const css of entry.css.values()) {
                    manifest.entrypoints[key].css ??= [];
                    manifest.entrypoints[key].css.push(this.applyBasePath(css));
                }
            }
        }

        for (const [key, hash] of this.#integrity.entries()) {
            manifest.integrity ??= {};
            manifest.integrity[this.applyBasePath(key)] = hash;
        }

        return manifest;
    }

    public injectDevServerEntrypoints(
        hook: ViteDevServer,
        manifest: EncoreManifestBuilder,
        includeReactRefresh: boolean = false,
    ) {
        const preambleScripts = includeReactRefresh
            ? [VITE_CLIENT_FILENAME, REACT_REFRESH_PREAMBLE_FILENAME]
            : [VITE_CLIENT_FILENAME];

        this.addEntry(VITE_CLIENT_FILENAME, preambleScripts);
        const buildConfig = hook.config.build as {
            rolldownOptions?: { input?: EntryInputOption };
            rollupOptions?: { input?: EntryInputOption };
        };
        const buildInput = buildConfig.rolldownOptions?.input ?? buildConfig.rollupOptions?.input;
        if (buildInput) {
            const inputs: Map<string, string> = new Map();
            mapInputs(inputs, buildInput, hook.config.root);
            for (const [entryName, entryFilename] of inputs.entries()) {
                const filename = path.posix.basename(entryFilename);
                let extension: string;
                if (isStyleSheet(filename)) {
                    const entry = this.addEntry(entryName, [VITE_CLIENT_FILENAME]);
                    extension = ".css";
                    entry.css.add(entryFilename);
                } else {
                    const entry = this.addEntry(entryName, preambleScripts);
                    extension = ".js";
                    entry.js.add(entryFilename);
                }
                manifest.addAsset(`${entryName}${extension}`, entryFilename);
            }
        }
    }
}
