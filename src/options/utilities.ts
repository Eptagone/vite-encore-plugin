import type { ResolvedConfig } from "vite";
import type { EncoreManifest } from "../manifest";
import { assertObject, isUrl, normalizeSlashes } from "../utilities";
import type {
    CopyFilesConfig,
    InitializedViteEncorePluginOptions,
    ResolvedViteEncorePluginOptions,
    ViteEncorePluginOptions,
} from "./models";

const DEFAULT_REMOVE_KEY_HASH = /(-[A-Za-z0-9_-]{8})(?:\.min)?\.\w+$/m;
const DEFAULT_INTEGRITY_ALGORITHMS = ["sha384"];
const DEFAULT_CONTROLLERS_JSON_PATH = "assets/controllers.json";

function parseCopyFilesEntry(entry: unknown, index: number): CopyFilesConfig {
    assertObject(`copyFiles[${index}]`, entry);
    if (typeof entry.from !== "string" || entry.from.length === 0) {
        throw new TypeError(`copyFiles[${index}].from must be a non-empty string`, {
            cause: entry,
        });
    }
    const config: CopyFilesConfig = { from: entry.from };
    if (entry.to !== undefined) {
        if (typeof entry.to !== "string") {
            throw new TypeError(`copyFiles[${index}].to must be a string`, { cause: entry });
        }
        config.to = entry.to;
    }
    if (entry.pattern !== undefined) {
        if (!(entry.pattern instanceof RegExp)) {
            throw new TypeError(`copyFiles[${index}].pattern must be a RegExp`, { cause: entry });
        }
        config.pattern = entry.pattern;
    }
    if (entry.includeSubdirectories !== undefined) {
        if (typeof entry.includeSubdirectories !== "boolean") {
            throw new TypeError(`copyFiles[${index}].includeSubdirectories must be a boolean`, {
                cause: entry,
            });
        }
        config.includeSubdirectories = entry.includeSubdirectories;
    }
    if (entry.context !== undefined) {
        if (typeof entry.context !== "string") {
            throw new TypeError(`copyFiles[${index}].context must be a string`, { cause: entry });
        }
        config.context = entry.context;
    }
    return config;
}

// Parse the options passed to the plugin to ensure they are valid
export function parseOptions(unsafeOptions: unknown): ViteEncorePluginOptions {
    const parsedOptions: ViteEncorePluginOptions = {};
    if (unsafeOptions !== undefined && unsafeOptions !== null) {
        assertObject("options", unsafeOptions);
        if (typeof unsafeOptions.enableIntegrityHashes === "boolean") {
            parsedOptions.enableIntegrityHashes = unsafeOptions.enableIntegrityHashes;
        } else if (
            unsafeOptions.enableIntegrityHashes !== undefined &&
            unsafeOptions.enableIntegrityHashes !== null
        ) {
            assertObject("enableIntegrityHashes", unsafeOptions.enableIntegrityHashes);
            if (typeof unsafeOptions.enableIntegrityHashes.enabled !== "boolean") {
                throw new Error("enableIntegrityHashes.enabled must be a boolean", {
                    cause: unsafeOptions,
                });
            }

            let algorithms: string[] | undefined;
            if (unsafeOptions.enableIntegrityHashes.algorithms !== undefined) {
                if (!Array.isArray(unsafeOptions.enableIntegrityHashes.algorithms)) {
                    throw new Error("enableIntegrityHashes.algorithms must be an array", {
                        cause: unsafeOptions,
                    });
                } else if (
                    unsafeOptions.enableIntegrityHashes.algorithms.some(
                        (algorithm) => typeof algorithm !== "string",
                    )
                ) {
                    throw new Error(
                        "enableIntegrityHashes.algorithms must be an array of strings",
                        { cause: unsafeOptions },
                    );
                }

                algorithms = [...unsafeOptions.enableIntegrityHashes.algorithms];
            }

            parsedOptions.enableIntegrityHashes =
                algorithms !== undefined
                    ? { enabled: unsafeOptions.enableIntegrityHashes.enabled, algorithms }
                    : { enabled: unsafeOptions.enableIntegrityHashes.enabled };
        }

        if (typeof unsafeOptions.enableStimulusBridge === "boolean") {
            parsedOptions.enableStimulusBridge = unsafeOptions.enableStimulusBridge;
        } else if (
            unsafeOptions.enableStimulusBridge !== undefined &&
            unsafeOptions.enableStimulusBridge !== null
        ) {
            assertObject("enableStimulusBridge", unsafeOptions.enableStimulusBridge);
            if (typeof unsafeOptions.enableStimulusBridge.enabled !== "boolean") {
                throw new Error("enableStimulusBridge.enabled must be a boolean", {
                    cause: unsafeOptions,
                });
            }
            if (
                unsafeOptions.enableStimulusBridge.controllerJsonPath !== undefined &&
                typeof unsafeOptions.enableStimulusBridge.controllerJsonPath !== "string"
            ) {
                throw new Error("enableStimulusBridge.controllerJsonPath must be a string", {
                    cause: unsafeOptions,
                });
            }
            parsedOptions.enableStimulusBridge =
                typeof unsafeOptions.enableStimulusBridge.controllerJsonPath === "string"
                    ? {
                          enabled: unsafeOptions.enableStimulusBridge.enabled,
                          controllerJsonPath: unsafeOptions.enableStimulusBridge.controllerJsonPath,
                      }
                    : {
                          enabled: unsafeOptions.enableStimulusBridge.enabled,
                      };
        }

        if (unsafeOptions.manifestOptions !== undefined && unsafeOptions.manifestOptions !== null) {
            assertObject("manifestOptions", unsafeOptions.manifestOptions);
            parsedOptions.manifestOptions = {};
            if (unsafeOptions.manifestOptions.fileName !== undefined) {
                if (typeof unsafeOptions.manifestOptions.fileName !== "string") {
                    throw new TypeError("manifestOptions.fileName must be a string", {
                        cause: unsafeOptions,
                    });
                }
                parsedOptions.manifestOptions.fileName = unsafeOptions.manifestOptions.fileName;
            }
            if (
                unsafeOptions.manifestOptions.seed !== undefined &&
                unsafeOptions.manifestOptions.seed !== null
            ) {
                assertObject("manifestOptions.seed", unsafeOptions.manifestOptions.seed);
                if (
                    Object.values(unsafeOptions.manifestOptions.seed).some(
                        (value) => typeof value !== "string",
                    )
                ) {
                    throw new Error("manifestOptions.seed must be an object of strings", {
                        cause: unsafeOptions,
                    });
                }
                parsedOptions.manifestOptions.seed = unsafeOptions.manifestOptions
                    .seed as EncoreManifest;
            }
            if (unsafeOptions.manifestOptions.keyPrefix !== undefined) {
                if (typeof unsafeOptions.manifestOptions.keyPrefix !== "string") {
                    throw new TypeError("manifestOptions.keyPrefix must be a string", {
                        cause: unsafeOptions,
                    });
                }
                if (isUrl(unsafeOptions.manifestOptions.keyPrefix)) {
                    throw new Error("manifestOptions.keyPrefix cannot be an absolute URL", {
                        cause: unsafeOptions,
                    });
                }
                parsedOptions.manifestOptions.keyPrefix = unsafeOptions.manifestOptions.keyPrefix;
            }

            if (typeof unsafeOptions.manifestOptions.removeKeyHash === "boolean") {
                parsedOptions.manifestOptions.removeKeyHash =
                    unsafeOptions.manifestOptions.removeKeyHash;
            } else if (unsafeOptions.manifestOptions.removeKeyHash instanceof RegExp) {
                parsedOptions.manifestOptions.removeKeyHash =
                    unsafeOptions.manifestOptions.removeKeyHash;
            } else if (typeof unsafeOptions.manifestOptions.removeKeyHash !== "undefined") {
                throw new Error(
                    "manifestOptions.removeKeyHash must be a boolean or a regular expression",
                    { cause: unsafeOptions },
                );
            }
        }

        if (unsafeOptions.copyFiles !== undefined) {
            const rawCopyFiles = Array.isArray(unsafeOptions.copyFiles)
                ? unsafeOptions.copyFiles
                : [unsafeOptions.copyFiles];
            parsedOptions.copyFiles = rawCopyFiles.map((entry, idx) =>
                parseCopyFilesEntry(entry, idx),
            );
        }
    }

    return parsedOptions;
}

export function initializeOptions(
    options: ViteEncorePluginOptions,
): InitializedViteEncorePluginOptions {
    const initializedOptions: InitializedViteEncorePluginOptions = {
        manifestOptions: {
            removeKeyHash: DEFAULT_REMOVE_KEY_HASH,
        },
        copyFiles: [],
    };

    if (typeof options.enableIntegrityHashes === "boolean") {
        initializedOptions.enableIntegrityHashes = {
            enabled: options.enableIntegrityHashes,
            algorithms: [...DEFAULT_INTEGRITY_ALGORITHMS],
        };
    } else if (options.enableIntegrityHashes) {
        const algorithms = options.enableIntegrityHashes.algorithms ?? [
            ...DEFAULT_INTEGRITY_ALGORITHMS,
        ];
        if (options.enableIntegrityHashes.enabled && algorithms.length === 0) {
            throw new Error("enableIntegrityHashes must provide at least one algorithm", {
                cause: options,
            });
        }
        initializedOptions.enableIntegrityHashes = {
            enabled: options.enableIntegrityHashes.enabled,
            algorithms,
        };
    }

    if (typeof options.enableStimulusBridge === "boolean") {
        initializedOptions.enableStimulusBridge = {
            enabled: options.enableStimulusBridge,
            controllerJsonPath: DEFAULT_CONTROLLERS_JSON_PATH,
        };
    } else if (options.enableStimulusBridge) {
        const controllerJsonPath =
            options.enableStimulusBridge.controllerJsonPath ?? DEFAULT_CONTROLLERS_JSON_PATH;
        if (!controllerJsonPath.endsWith(".json")) {
            throw new Error(
                "enableStimulusBridge.controllerJsonPath must be a path to a JSON file",
                { cause: options },
            );
        }
        initializedOptions.enableStimulusBridge = {
            enabled: options.enableStimulusBridge.enabled,
            controllerJsonPath,
        };
    }

    if (options.manifestOptions?.removeKeyHash === false) {
        initializedOptions.manifestOptions.removeKeyHash = undefined;
    } else if (options.manifestOptions?.removeKeyHash instanceof RegExp) {
        initializedOptions.manifestOptions.removeKeyHash = options.manifestOptions.removeKeyHash;
    }
    if (options.manifestOptions?.fileName) {
        initializedOptions.manifestOptions.fileName = options.manifestOptions.fileName;
    }
    if (options.manifestOptions?.keyPrefix !== undefined) {
        initializedOptions.manifestOptions.keyPrefix = options.manifestOptions.keyPrefix;
    }
    if (options.manifestOptions?.seed !== undefined) {
        initializedOptions.manifestOptions.seed = { ...options.manifestOptions.seed };
    }

    if (options.copyFiles) {
        initializedOptions.copyFiles = Array.isArray(options.copyFiles)
            ? [...options.copyFiles]
            : [options.copyFiles];
    }

    return initializedOptions;
}

// Set default options
export function resolveOptions(
    viteOptions: ResolvedConfig,
    pluginOptions: InitializedViteEncorePluginOptions,
): ResolvedViteEncorePluginOptions {
    let origin = viteOptions.server.origin;
    if (!origin) {
        const serverPort = viteOptions.server.port || 5173;
        const schema = viteOptions.server.https ? "https" : "http";
        const rawHost = viteOptions.server.host;
        const host =
            typeof rawHost === "string" &&
            rawHost !== "0.0.0.0" &&
            rawHost !== "::" &&
            rawHost !== ""
                ? rawHost
                : "localhost";
        const formattedHost = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
        origin = `${schema}://${formattedHost}:${serverPort}`;
    }
    const serverUrl = new URL(origin);
    const manifestOptions = { ...pluginOptions.manifestOptions };
    const resolvedOptions: ResolvedViteEncorePluginOptions = {
        ...pluginOptions,
        manifestOptions,
        viteOptions,
        serverUrl,
    };

    if (resolvedOptions.manifestOptions.keyPrefix === undefined) {
        if (isUrl(viteOptions.base)) {
            throw new Error(
                "manifestOptions.keyPrefix must be set if the base is an absolute URL",
                { cause: pluginOptions },
            );
        } else if (
            viteOptions.base &&
            viteOptions.base !== "/" &&
            viteOptions.base !== "./" &&
            viteOptions.base !== "."
        ) {
            resolvedOptions.manifestOptions.keyPrefix = normalizeSlashes(viteOptions.base).replace(
                /^\//,
                "",
            );
            if (!resolvedOptions.manifestOptions.keyPrefix.endsWith("/")) {
                resolvedOptions.manifestOptions.keyPrefix += "/";
            }
        }
    }

    return resolvedOptions;
}
