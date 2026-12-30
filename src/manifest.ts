import fs from "fs";
import path from "path";
import type { ResolvedViteEncorePluginOptions } from "./options";
import { BuilderBase } from "./shared";
import { normalizeSlashes } from "./utilities";

export type EncoreManifest = Record<string, string>;

export class EncoreManifestBuilder extends BuilderBase {
    #manifest: Map<string, string> = new Map();

    public applyOptions(options: ResolvedViteEncorePluginOptions) {
        this.loadRequiredConfig(options);
        this.scanPublicDir();
    }

    public reset() {
        this.#manifest.clear();
        this.scanPublicDir();
    }

    public scanPublicDir() {
        if (this.options?.viteOptions.publicDir) {
            const publicDir = path.resolve(
                this.options.viteOptions.root,
                this.options.viteOptions.publicDir,
            );
            this.addAssetToManifest(publicDir, publicDir);
        }
    }

    private addAssetToManifest(publicDir: string, filename: string) {
        if (fs.existsSync(filename)) {
            const metadata = fs.statSync(filename);
            if (metadata.isDirectory()) {
                const files = fs.readdirSync(filename);
                for (const file of files) {
                    this.addAssetToManifest(publicDir, path.join(filename, file));
                }
            } else if (metadata.isFile()) {
                const filepath = normalizeSlashes(path.relative(publicDir, filename)).replace(
                    /^\/+/,
                    "",
                );
                this.#manifest.set(filepath, filepath);
            }
        }
    }

    public addAsset(originalFilename: string, filename?: string) {
        const key = normalizeSlashes(originalFilename).replace(/^\/+/, "");
        const target = normalizeSlashes(filename ?? originalFilename).replace(/^\/+/, "");

        if (filename === undefined) {
            // Do not add a raw fallback entry if a semantic key already maps to this output file.
            for (const value of this.#manifest.values()) {
                if (value === target) {
                    return;
                }
            }
        } else {
            // Replace any previously registered raw fallback entry for the same output file.
            for (const [existingKey, existingValue] of this.#manifest) {
                if (existingKey === existingValue && existingValue === target) {
                    this.#manifest.delete(existingKey);
                    break;
                }
            }
        }

        this.#manifest.set(key, target);
    }

    public build(): Readonly<EncoreManifest> {
        const manifest: EncoreManifest = {};
        const keyPrefix = this.options?.manifestOptions.keyPrefix;
        const normalizedPrefix = keyPrefix ? normalizeSlashes(keyPrefix) : undefined;

        for (const [entryKey, value] of this.#manifest.entries()) {
            let key = normalizedPrefix
                ? path.posix.join(normalizedPrefix, entryKey).replace(/^\/+/, "")
                : entryKey;
            if (this.options?.manifestOptions.removeKeyHash) {
                const match = key.match(this.options.manifestOptions.removeKeyHash);
                if (match?.[0]) {
                    const replacement = match[1] ? match[0].replace(match[1], "") : "";
                    key = key.replace(this.options.manifestOptions.removeKeyHash, replacement);
                }
            }
            manifest[key] = this.applyBasePath(value);
        }
        return manifest;
    }
}
