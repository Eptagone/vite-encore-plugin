import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Connect } from "vite";

export interface TempProject {
    root: string;
    path: (...segments: string[]) => string;
    writeFile: (relativePath: string, content: string) => string;
    readFile: (relativePath: string) => string;
    readBuffer: (relativePath: string) => Buffer;
    readJson: <T = Record<string, unknown>>(relativePath: string) => T;
    exists: (relativePath: string) => boolean;
    cleanup: () => void;
}

export interface MiddlewareResponse {
    statusCode: number;
    headers: Record<string, string | number | readonly string[]>;
    body: string;
}

/**
 * Create an isolated temporary project directory for Vite build/dev tests.
 *
 * @param prefix - Directory prefix
 * @returns Helper object for reading, writing, and cleaning up test files
 */
export function createTempProject(prefix: string): TempProject {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `vite-encore-${prefix}-`));

    return {
        root,
        path(...segments: string[]): string {
            return path.join(root, ...segments);
        },
        writeFile(relativePath: string, content: string): string {
            const fullPath = path.join(root, relativePath);
            fs.mkdirSync(path.dirname(fullPath), { recursive: true });
            fs.writeFileSync(fullPath, content);
            return fullPath;
        },
        readFile(relativePath: string): string {
            return fs.readFileSync(path.join(root, relativePath), "utf8");
        },
        readBuffer(relativePath: string): Buffer {
            return fs.readFileSync(path.join(root, relativePath));
        },
        readJson<T = Record<string, unknown>>(relativePath: string): T {
            return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8")) as T;
        },
        exists(relativePath: string): boolean {
            return fs.existsSync(path.join(root, relativePath));
        },
        cleanup(): void {
            fs.rmSync(root, { recursive: true, force: true });
        },
    };
}

/**
 * Invoke a Vite Connect middleware stack with a lightweight mock request/response.
 *
 * @param middlewares - Connect middleware server
 * @param url - Request URL path
 * @returns Captured status, headers, and body
 */
export function invokeMiddleware(
    middlewares: Connect.Server,
    url: string,
): Promise<MiddlewareResponse> {
    return new Promise((resolve) => {
        const headers: Record<string, string | number | readonly string[]> = {};
        const req = {
            url,
            method: "GET",
            headers: { host: "localhost:5173" },
        };
        const res = {
            statusCode: 200,
            setHeader(key: string, value: string | number | readonly string[]) {
                headers[key.toLowerCase()] = value;
            },
            getHeader(key: string) {
                return headers[key.toLowerCase()];
            },
            end(body?: Buffer | string) {
                resolve({
                    statusCode: this.statusCode,
                    headers,
                    body: Buffer.isBuffer(body) ? body.toString("utf8") : String(body ?? ""),
                });
            },
        };
        middlewares(
            req as unknown as Connect.IncomingMessage,
            res as unknown as Parameters<Connect.Server>[1],
            () => {
                resolve({ statusCode: 404, headers, body: "" });
            },
        );
    });
}
