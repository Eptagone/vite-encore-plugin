import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
    resolve: {
        tsconfigPaths: true,
    },
    test: {
        // Skills installed by agents bring their own tests.
        exclude: [...configDefaults.exclude, ".agents/**"],
    },
});
