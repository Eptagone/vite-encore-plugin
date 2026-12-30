import { EncoreEntrypointsBuilder } from "../entrypoints";
import { EncoreManifestBuilder } from "../manifest";
import type {
    InitializedViteEncorePluginOptions,
    ResolvedViteEncorePluginOptions,
} from "../options";

export interface PureCssEntryRecord {
    name: string;
    cssFiles: string[];
}

export class State {
    #entrypointsBuilder = new EncoreEntrypointsBuilder();
    #manifestBuilder = new EncoreManifestBuilder();
    #pureCssEntries: Map<string, PureCssEntryRecord> = new Map();
    public resolvedOptions: ResolvedViteEncorePluginOptions | undefined;
    public controllersCode: string | undefined;
    public eagerAutoimports: string[] = [];
    public controllersJsonPath: string | undefined;

    constructor(private readonly options: InitializedViteEncorePluginOptions) {}

    get pluginOptions() {
        return this.options;
    }

    get manifestBuilder() {
        return this.#manifestBuilder;
    }

    get entrypointsBuilder() {
        return this.#entrypointsBuilder;
    }

    get pureCssEntries() {
        return this.#pureCssEntries;
    }

    public resetBuildState() {
        this.#entrypointsBuilder.reset();
        this.#manifestBuilder.reset();
        this.#pureCssEntries.clear();
    }
}
