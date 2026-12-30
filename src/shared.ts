import path from "path";
import type { ResolvedViteEncorePluginOptions } from "./options";
import { isUrl, normalizeSlashes } from "./utilities";

function ensureTrailingSlash(value: string): string {
    return value.endsWith("/") ? value : `${value}/`;
}

export abstract class BuilderBase {
    #useDevServer = false;
    #serverUrlOverride: URL | undefined;
    protected options?: ResolvedViteEncorePluginOptions;

    abstract applyOptions(options: ResolvedViteEncorePluginOptions): void;
    abstract reset(): void;

    protected loadRequiredConfig(options: ResolvedViteEncorePluginOptions) {
        this.options = options;
    }

    protected applyBasePath(filepath: string) {
        const normalizedFilepath = normalizeSlashes(filepath);
        const serverUrl = this.#serverUrlOverride ?? this.options?.serverUrl;
        let base: string | URL | undefined = this.options?.viteOptions.base;

        if (this.#useDevServer && serverUrl) {
            if (base && base !== "./" && base !== ".") {
                if (isUrl(base)) {
                    const parsedBase = new URL(base);
                    base = new URL(ensureTrailingSlash(parsedBase.pathname), serverUrl);
                } else {
                    const normalizedBase = normalizeSlashes(base);
                    const pathname = normalizedBase.startsWith("/")
                        ? normalizedBase
                        : `/${normalizedBase}`;
                    base = new URL(ensureTrailingSlash(pathname), serverUrl);
                }
            } else {
                base = serverUrl;
            }
        }

        if (base) {
            if (base instanceof URL || isUrl(base)) {
                const baseHref = ensureTrailingSlash(base instanceof URL ? base.href : base);
                if (normalizedFilepath.startsWith("/@fs/")) {
                    return new URL(normalizedFilepath, baseHref).href;
                }
                const relativeFilepath = normalizedFilepath
                    .replace(/^\.\//, "")
                    .replace(/^\/+/, "");
                return new URL(relativeFilepath, baseHref).href;
            }
            const normalizedBase = normalizeSlashes(base);
            const cleanPath = normalizedFilepath.replace(/^\.\//, "").replace(/^\/+/, "");
            return path.posix.join(normalizedBase, cleanPath);
        }
        return normalizedFilepath;
    }

    public useDevServer(serverUrl?: URL) {
        this.#useDevServer = true;
        if (serverUrl) {
            this.#serverUrlOverride = serverUrl;
        }
    }
}
