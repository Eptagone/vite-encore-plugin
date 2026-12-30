import fs from "fs";
import { createRequire } from "module";
import path from "path";

const require = createRequire(import.meta.url);
const STYLESHEET_EXTS = [".css", ".sass", ".scss", ".less", ".styl", ".stylus"];

export function isUrl(target: string): boolean {
    return /^https?:\/\//.test(target);
}

export function normalizeSlashes(filepath: string): string {
    return filepath.replace(/\\/g, "/");
}

export function tryRealpath(filepath: string): string {
    try {
        return fs.realpathSync(filepath);
    } catch (_) {
        return path.resolve(filepath);
    }
}

export function assertObject(
    name: string,
    target: unknown,
): asserts target is Record<string, unknown> {
    if (typeof target !== "object" || target === null || Array.isArray(target)) {
        const received = target === null ? "null" : Array.isArray(target) ? "array" : typeof target;
        throw new TypeError(`${name} must be an object, got ${received}`, { cause: target });
    }
}

export function isPackageInstalled(packageName: string): boolean {
    try {
        require.resolve(packageName, {
            paths: [process.cwd()],
        });
        return true;
    } catch (_) {
        return false;
    }
}

export function requirePackage(packageName: string) {
    const packagePath = require.resolve(packageName, {
        paths: [process.cwd()],
    });
    return require(packagePath);
}

export function unwrapDefaultExport<T>(mod: unknown, fallbackNamedExport?: string): T {
    if (typeof mod === "function") {
        return mod as T;
    }
    if (mod && typeof mod === "object") {
        const record = mod as Record<string, unknown>;
        if (typeof record.default === "function") {
            return record.default as T;
        }
        if (fallbackNamedExport && typeof record[fallbackNamedExport] === "function") {
            return record[fallbackNamedExport] as T;
        }
        if (record.default !== undefined) {
            return record.default as T;
        }
    }
    return mod as T;
}

export function isStyleSheet(filename: string): boolean {
    const cleanFilename = filename.split(/[?#]/, 1)[0] ?? filename;
    const ext = path.extname(cleanFilename).toLowerCase();
    return STYLESHEET_EXTS.includes(ext);
}
