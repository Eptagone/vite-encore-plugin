declare module "@symfony/stimulus-bridge" {
    type ControllerConstructor = import("@hotwired/stimulus").ControllerConstructor;
    type Application = import("@hotwired/stimulus").Application;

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

    type ControllerModule = { default: ControllerConstructor };
    type ContextBody = Record<string, (() => Promise<ControllerConstructor | ControllerModule> | ControllerConstructor | ControllerModule) | ControllerConstructor>;

    /**
     * Starts a Stimulus application with the given controllers
     * @param context - An object mapping controller names to controller constructors or lazy controller loaders
     * @param options - Additional options to configure the application
     */
    function startStimulusApp(context?: ContextBody | ContextBody[], options?: StimulusBridgeOptions): Application;

    export { startStimulusApp };
}
