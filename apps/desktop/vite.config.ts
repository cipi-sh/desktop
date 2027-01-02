/// <reference types="vitest/config" />
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

import vue from "@vitejs/plugin-vue";
import { defineConfig, transformWithEsbuild, type Plugin } from "vite";

// `vitest/config` augments Vite's `UserConfig` with the `test` field, so the
// single config file serves both `vite build` and `vitest`.

const host = process.env.TAURI_DEV_HOST;

/** The interface in a browser, with the app behind it played by `scripts/screenshots`:
 *  `npm run demo` serves it, `npm run tour:build` makes the one of the
 *  product tour on desktop.cipi.sh. Never part of the app. */
function demo(): Plugin {
  const folder = new URL("../../scripts/screenshots/", import.meta.url);
  const areas = new URL("mocks/", folder);
  const read = () =>
    [...readdirSync(areas).sort().map((file) => new URL(file, areas)), new URL("mock.js", folder)].map((file) =>
      readFileSync(file, "utf8"),
    );
  let building = false;
  return {
    name: "cipi-demo",
    apply: (_, { mode }) => mode === "demo",
    // Few files, as they are committed with the site, and addresses that work in any folder.
    config: (_, { command }) =>
      command === "build"
        ? {
            base: "./",
            build: {
              outDir: "../../site/tour/app",
              emptyOutDir: true,
              chunkSizeWarningLimit: 2000,
              rollupOptions: { output: { experimentalMinChunkSize: 24_000 } },
            },
          }
        : undefined,
    configResolved: (config) => {
      building = config.command === "build";
    },
    buildStart() {
      if (!building) return;
      const id = fileURLToPath(new URL("./src/components/insights/fixtures.ts", import.meta.url));
      this.emitFile({ type: "chunk", id, fileName: "assets/fixtures.js", preserveSignature: "strict" });
    },
    transformIndexHtml: () =>
      building
        ? [
            { tag: "script", attrs: { src: "./played.js" }, injectTo: "head-prepend" },
            { tag: "meta", attrs: { name: "robots", content: "noindex" }, injectTo: "head" },
          ]
        : read().map((children) => ({ tag: "script", children, injectTo: "head-prepend" })),
    async generateBundle(_, bundle) {
      // The one file of `assets/` without a fingerprint in its name: it goes in its address.
      const fixtures = bundle["assets/fixtures.js"] as { code: string };
      const print = createHash("sha256").update(fixtures.code).digest("hex").slice(0, 8);
      const source = [readFileSync(new URL("tour.js", folder), "utf8"), ...read()]
        .join("\n;\n")
        .replace("assets/fixtures.js", `assets/fixtures.js?v=${print}`);
      const { code } = await transformWithEsbuild(source, "played.js", { minify: true });
      this.emitFile({ type: "asset", fileName: "played.js", source: code });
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
    fs: { allow: [".", "../../scripts/screenshots", "../../crates/cipi-guard/src", "../../crates/cipi-image/src", "../../docs/guide"] },
  },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["src/**/*.{test,spec}.ts"],
    setupFiles: ["src/test-setup.ts"],
  },
});
