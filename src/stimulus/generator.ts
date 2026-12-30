import fs from "fs";
import { createRequire } from "module";
import path from "path";
import { normalizeSlashes } from "../utilities";
import type { StimulusBridgeManifest, StimulusUxPackage } from "./models";

const require = createRequire(import.meta.url);
const STIMULUS_PACKAGE_NAME = "@hotwired/stimulus";

export interface GeneratedControllersBundle {
    controllersCode: string;
    eagerAutoimports: string[];
}

function getResolvePaths(root?: string): string[] {
    const paths: string[] = [];
    if (root) {
        paths.push(root);
    }
    const cwd = process.cwd();
    if (!paths.includes(cwd)) {
        paths.push(cwd);
    }
    return paths;
}

function isPackageAvailable(packageName: string, paths: string[]): boolean {
    try {
        require.resolve(packageName, { paths });
        return true;
    } catch (_) {
        return false;
    }
}

function resolveImportSpecifier(specifier: string, paths: string[]): string {
    try {
        return normalizeSlashes(require.resolve(specifier, { paths }));
    } catch (_) {
        return specifier;
    }
}

function loadPackageJson(packageName: string, paths: string[]): StimulusUxPackage {
    try {
        const pkgJsonPath = require.resolve(`${packageName}/package.json`, { paths });
        return JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as StimulusUxPackage;
    } catch (_) {
        // Fallback for packages whose "exports" map does not expose "./package.json"
        const entryPath = require.resolve(packageName, { paths });
        let currentDir: string | undefined = path.dirname(entryPath);
        while (currentDir) {
            const candidate = path.join(currentDir, "package.json");
            if (fs.existsSync(candidate)) {
                const parsed = JSON.parse(
                    fs.readFileSync(candidate, "utf8"),
                ) as StimulusUxPackage & { name?: string };
                if (parsed.name === packageName) {
                    return parsed;
                }
            }
            const parentDir = path.dirname(currentDir);
            currentDir = parentDir === currentDir ? undefined : parentDir;
        }
        throw new Error(
            `The package "${packageName}" could not be found. Try running "npm i ${packageName}".`,
        );
    }
}

// This will generate a dictionary of controller importers and any eager autoimports
export function generateControllersBundle(
    config: StimulusBridgeManifest,
    root?: string,
): GeneratedControllersBundle {
    const buffer = new Set<string>();
    const eagerAutoimports = new Set<string>();
    const resolvePaths = getResolvePaths(root);

    if (!isPackageAvailable(STIMULUS_PACKAGE_NAME, resolvePaths)) {
        throw new Error(
            `${STIMULUS_PACKAGE_NAME} is not installed. Try running "npm i ${STIMULUS_PACKAGE_NAME}".`,
        );
    }

    for (const [packageName, packageControllers] of Object.entries(config.controllers)) {
        let packageConfig: StimulusUxPackage;
        try {
            packageConfig = loadPackageJson(packageName, resolvePaths);
        } catch (_) {
            throw new Error(
                `The package "${packageName}" could not be found. Try running "npm i ${packageName}".`,
            );
        }

        const symfonyControllers = packageConfig.symfony?.controllers;
        if (!symfonyControllers) {
            throw new Error(
                `The package "${packageName}" does not define any Symfony Stimulus controllers in its package.json.`,
            );
        }

        for (const [controllerName, controllerUserConfig] of Object.entries(packageControllers)) {
            const controllerPackageConfig = symfonyControllers[controllerName];
            if (!controllerPackageConfig) {
                throw new Error(
                    `The controller "${controllerName}" does not exist in the package "${packageName}" and cannot be compiled.`,
                );
            }

            const isEnabled =
                controllerUserConfig.enabled ?? controllerPackageConfig.enabled ?? false;
            if (!isEnabled) {
                continue;
            }

            const rawControllerName =
                controllerUserConfig.name ??
                controllerPackageConfig.name ??
                `${packageName.replace(/^@/, "")}/${controllerName}`;
            const controllerNormalizedName = rawControllerName
                .replace(/_/g, "-")
                .replace(/\//g, "--");

            const mainPath = controllerPackageConfig.main.replace(/^\.\//, "");
            const controllerMain = resolveImportSpecifier(
                `${packageName}/${mainPath}`,
                resolvePaths,
            );
            const fetchMode =
                controllerUserConfig.fetch ?? controllerPackageConfig.fetch ?? "eager";
            const isLazy = fetchMode === "lazy";

            const mergedAutoimports: Record<string, boolean> = {
                ...controllerPackageConfig.autoimport,
                ...controllerUserConfig.autoimport,
            };
            const enabledAutoimports = Object.entries(mergedAutoimports)
                .filter(([, enabled]) => enabled)
                .map(([importPath]) => resolveImportSpecifier(importPath, resolvePaths));

            let importerCode: string;
            if (isLazy && enabledAutoimports.length > 0) {
                const importsList = [controllerMain, ...enabledAutoimports]
                    .map((spec) => `import(${JSON.stringify(spec)})`)
                    .join(", ");
                importerCode = `() => Promise.all([${importsList}]).then(([m]) => m.default ?? m)`;
            } else {
                importerCode = `() => import(${JSON.stringify(controllerMain)}).then((m) => m.default ?? m)`;
                if (!isLazy) {
                    for (const autoimportSpec of enabledAutoimports) {
                        eagerAutoimports.add(autoimportSpec);
                    }
                }
            }

            buffer.add(`${JSON.stringify(controllerNormalizedName)}: [${importerCode}, ${isLazy}]`);
        }
    }

    return {
        controllersCode: `{${Array.from(buffer).join(",")}}`,
        eagerAutoimports: Array.from(eagerAutoimports),
    };
}

// This will generate a dictionary of controller importers
export function generateControllersCode(config: StimulusBridgeManifest, root?: string): string {
    return generateControllersBundle(config, root).controllersCode;
}
