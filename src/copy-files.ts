import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { CopyFilesConfig } from "./options";
import { normalizeSlashes } from "./utilities";

export interface ResolvedCopyFile {
    sourcePath: string;
    destPath: string;
    manifestKey: string;
    source: Buffer;
}

const HASH_PLACEHOLDER_RE = /\[(?:content)?hash(?::(\d+))?\]/g;
const MANIFEST_KEY_HASH_RE = /[.\-_]?\[(?:content)?hash(?::\d+)?\]/g;

function walkFiles(dir: string, includeSubdirectories: boolean, results: string[]) {
    if (!fs.existsSync(dir)) {
        return;
    }
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (includeSubdirectories) {
                walkFiles(fullPath, includeSubdirectories, results);
            }
        } else if (entry.isFile()) {
            results.push(fullPath);
        }
    }
}

function applyTemplate(
    template: string,
    dirToken: string,
    nameToken: string,
    extToken: string,
    extnameToken: string,
    source?: Buffer,
): string {
    let result = template
        .replaceAll("[path]", dirToken)
        .replaceAll("[name]", nameToken)
        .replaceAll("[ext]", extToken)
        .replaceAll("[extname]", extnameToken);

    if (source) {
        result = result.replace(HASH_PLACEHOLDER_RE, (_match, lengthStr: string | undefined) => {
            const length = lengthStr ? Number.parseInt(lengthStr, 10) : 8;
            return crypto.createHash("md5").update(source).digest("hex").slice(0, length);
        });
    }

    return normalizeSlashes(result).replace(/^\/+/, "");
}

export function collectCopyFiles(configs: CopyFilesConfig[], root: string): ResolvedCopyFile[] {
    const copiedFiles: ResolvedCopyFile[] = [];

    for (const config of configs) {
        const fromDir = path.resolve(root, config.from);
        if (!fs.existsSync(fromDir)) {
            continue;
        }
        const contextDir = config.context ? path.resolve(root, config.context) : fromDir;
        const includeSubdirectories = config.includeSubdirectories ?? true;
        const toTemplate = config.to ?? "[path][name].[ext]";

        const files: string[] = [];
        walkFiles(fromDir, includeSubdirectories, files);

        for (const sourcePath of files) {
            const relFromFrom = normalizeSlashes(path.relative(fromDir, sourcePath));
            if (config.pattern && !config.pattern.test(relFromFrom)) {
                continue;
            }

            const relFromContext = normalizeSlashes(path.relative(contextDir, sourcePath));
            const parsed = path.posix.parse(relFromContext);
            const dirToken = parsed.dir ? `${parsed.dir}/` : "";
            const nameToken = parsed.name;
            const extnameToken = parsed.ext;
            const extToken = parsed.ext.replace(/^\./, "");

            const source = fs.readFileSync(sourcePath);
            const destPath = applyTemplate(
                toTemplate,
                dirToken,
                nameToken,
                extToken,
                extnameToken,
                source,
            );
            const keyTemplate = toTemplate.replace(MANIFEST_KEY_HASH_RE, "");
            const manifestKey = applyTemplate(
                keyTemplate,
                dirToken,
                nameToken,
                extToken,
                extnameToken,
            );

            copiedFiles.push({
                sourcePath,
                destPath,
                manifestKey,
                source,
            });
        }
    }

    return copiedFiles;
}
