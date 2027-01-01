/// <reference types="vitest/config" />
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

import vue from "@vitejs/plugin-vue";
import { defineConfig, type Plugin } from "vite";

// `vitest/config` augments Vite's `UserConfig` with the `test` field, so the
// single config file serves both `vite build` and `vitest`.

const host = process.env.TAURI_DEV_HOST;

/** `npm run demo`: the interface in a browser, with the app behind it played by
 *  `scripts/screenshots`. Never part of a build. */
function demo(): Plugin {
  const folder = new URL("../../scripts/screenshots/", import.meta.url);
  const areas = new URL("mocks/", folder);
  return {
    name: "cipi-demo",
    apply: (_, { command, mode }) => command === "serve" && mode === "demo",
    transformIndexHtml: () => {
      const files = readdirSync(areas).sort().map((file) => new URL(file, areas));
      return [...files, new URL("mock.js", folder)].map((file) => ({
        tag: "script",
        children: readFileSync(file, "utf8"),
        injectTo: "head-prepend",
      }));
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue(), demo()],
  // vue-i18n esm-bundler feature flags: Composition API only, no devtools in
  // production builds.
  define: {
    __VUE_I18N_FULL_INSTALL__: true,
    __VUE_I18N_LEGACY_API__: false,
    __INTLIFY_PROD_DEVTOOLS__: false,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  // Tauri: keep Rust compiler output visible; use a fixed dev port.
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
    // Outside this folder: the mocks of the screenshots, for the demo and some tests,
    // and the two crates whose numbers a test compares with those shown here.
    fs: { allow: [".", "../../scripts/screenshots", "../../crates/cipi-guard/src", "../../crates/cipi-image/src"] },
  },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["src/**/*.{test,spec}.ts"],
    setupFiles: ["src/test-setup.ts"],
  },
});
