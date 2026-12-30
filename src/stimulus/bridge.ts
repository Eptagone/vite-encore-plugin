import {
    Application,
    Controller,
    type Context,
    type ControllerConstructor,
} from "@hotwired/stimulus";

interface ControllerModule {
    default: ControllerConstructor;
}
type ControllerImporter = () =>
    | Promise<ControllerConstructor | ControllerModule>
    | ControllerConstructor
    | ControllerModule;

interface LazyControllerProps {
    __stimulusLazyController?: boolean;
}
type LazyController = Controller & LazyControllerProps;

declare const __VITE_ENCORE_PLUGIN_UX_CONTROLLERS__:
    | Record<string, [() => Promise<ControllerConstructor | ControllerModule>, boolean]>
    | undefined;
let symfonyUxControllers:
    | Record<string, [() => Promise<ControllerConstructor | ControllerModule>, boolean]>
    | undefined;
try {
    symfonyUxControllers = __VITE_ENCORE_PLUGIN_UX_CONTROLLERS__;
} catch (_) {
    symfonyUxControllers = undefined;
}

function isConstructor(
    value: ControllerImporter | ControllerConstructor,
): value is ControllerConstructor {
    if (typeof value !== "function") {
        return false;
    }
    if (value === Controller || value.prototype instanceof Controller) {
        return true;
    }
    return /^\s*class\b/.test(Function.prototype.toString.call(value));
}

function resolveControllerConstructor(
    loaded: ControllerConstructor | ControllerModule,
): ControllerConstructor {
    if (typeof loaded === "object" && "default" in loaded) {
        return loaded.default;
    }
    return loaded;
}

function defaultNormalizeIdentifier(filePath: string): string {
    return filePath
        .replace(/\\/g, "/")
        .replace(/\.\w+$/, "")
        .replace(/^(?:[^/]*\/)*?controllers\//, "")
        .replace(/[_-]controller$/, "")
        .replace(/\//g, "--")
        .replace(/_/g, "-")
        .toLowerCase();
}

/**
 * Creates a lazy controller that registers the real controller after it's loaded
 * @param importer - A lazy controller loader
 * @returns
 */
function createLazyController(importer: ControllerImporter): ControllerConstructor {
    return class extends Controller implements LazyControllerProps {
        __stimulusLazyController?: boolean;

        constructor(context: Context) {
            super(context);
            this.__stimulusLazyController = true;
        }

        override async initialize() {
            if (
                this.application.controllers.find(
                    (controller: LazyController) =>
                        controller.identifier === this.identifier &&
                        controller.__stimulusLazyController,
                )
            ) {
                return;
            }
            const loaded = await importer();
            const constructor = resolveControllerConstructor(loaded);
            // Overwrite the constructor with the one returned by the lazy loader
            this.application.register(this.identifier, constructor);
        }
    };
}

interface StimulusBridgeOptions {
    /**
     * Enable debug mode
     */
    debug?: boolean;

    /**
     * A custom normalizer to generate the controller identifier for your context
     * @remarks This won't change the normalization method used by the Stimulus bundle.
     *
     * @example
     * ```ts
     * startStimulusApp({
     *     hello_controller: () => import('./hello_controller'),
     * }, {
     *     normalizer: (key) => key.replace(/\.\w+$/, "")
     *         .replace(/^(?:[^/]*\/)*?controllers\//, "")
     *         .replace(/[_-]controller$/, "")
     *         .replace(/\//g, "--")
     *         .replace(/_/g, "-")
     *         .toLowerCase()
     * })
     * ```
     */
    normalizer?: (key: string) => string;

    /**
     * A callback to determine if a controller should be eager loaded.
     * @remarks This will only be used if the current entry is an importer function instead of a constructor.
     *
     * @example
     * ```ts
     * startStimulusApp({
     *     hello_lazy_controller: () => import('./hello_lazy_controller'),
     * }, {
     *     shouldEagerLoad: (key) => !key.endsWith('_lazy_controller')
     * });
     * ```
     */
    shouldEagerLoad?: (key: string, controllerName: string) => boolean;
}

type ContextBody = Record<string, ControllerImporter | ControllerConstructor>;

/**
 * Starts a Stimulus application with the given controllers
 * @param context - An object mapping controller names to controller constructors or lazy controller loaders
 * @param options - Additional options to configure the application
 */
export function startStimulusApp(
    context?: ContextBody | ContextBody[],
    options?: StimulusBridgeOptions,
): Application {
    const app = Application.start();
    if (options?.debug) {
        app.debug = true;
    }
    if (context) {
        const controllerMappings: ContextBody[] = Array.isArray(context) ? context : [context];

        for (const ctx of controllerMappings) {
            for (const [path, importer] of Object.entries(ctx)) {
                const identifier = options?.normalizer
                    ? options.normalizer(path)
                    : defaultNormalizeIdentifier(path);
                if (isConstructor(importer)) {
                    app.register(identifier, importer);
                } else if (options?.shouldEagerLoad?.(path, identifier)) {
                    queueMicrotask(async () => {
                        const loaded = await importer();
                        app.register(identifier, resolveControllerConstructor(loaded));
                    });
                } else {
                    app.register(identifier, createLazyController(importer));
                }
            }
        }
    }
    if (symfonyUxControllers) {
        for (const [identifier, info] of Object.entries(symfonyUxControllers)) {
            const [importer, lazy] = info;
            if (lazy) {
                app.register(identifier, createLazyController(importer));
            } else {
                importer().then((loaded) => {
                    app.register(identifier, resolveControllerConstructor(loaded));
                });
            }
        }
    }

    return app;
}

export default startStimulusApp;
