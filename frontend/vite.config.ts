import { defineConfig } from "vitest/config";
import { resolve } from "node:path";
import { searchForWorkspaceRoot } from "vite";
import { minifyChunkWhitespace } from "./scripts/minify-chunks";
import { minifyCss } from "./scripts/minify-css-templates";

// The bundle is committed into the integration; HA serves it under /artframe_studio_static/.
const shipDir = resolve(__dirname, "../custom_components/artframe_studio/frontend");

// `npm run build:lab` (LAB_BUILD=1) keeps the mock transport and fixtures for `?mock=1` and writes to dist/lab, which
// the lab scripts serve. The shipped build defines __LAB__ as false, so they are tree-shaken out.
// Vitest runs with the flag on: tests mount the shell in mock mode.
const lab = process.env.LAB_BUILD === "1";

export default defineConfig({
  define: { __LAB__: String(lab || !!process.env.VITEST) },
  // The panel imports the shipped HA theme (custom_components/artframe_studio/themes) as text.
  server: { fs: { allow: [searchForWorkspaceRoot(__dirname), resolve(__dirname, "../custom_components/artframe_studio/themes")] } },
  plugins: [minifyCss(), minifyChunkWhitespace()],
  build: {
    outDir: lab ? resolve(__dirname, "dist/lab") : shipDir,
    // The folder holds only what this build emits (both entries and their chunks), so it is emptied first:
    // a chunk of a module that changed or no longer exists never stays behind.
    emptyOutDir: true,
    sourcemap: false,
    target: "es2022",
    minify: "esbuild",
    lib: {
      // The icon set loads on every HA page (sidebar), so it is its own small entry.
      entry: {
        "artframe-studio": resolve(__dirname, "src/main.ts"),
        "artframe-icons": resolve(__dirname, "src/icons.ts"),
      },
      formats: ["es"],
      fileName: (_format, name) => `${name}.js`,
    },
    rollupOptions: {
      output: {
        // Content hash in every chunk name: Home Assistant serves static files with a month of
        // browser cache, so a changed chunk must get a new URL. The entry stays unhashed and is
        // versioned by panel.py through ?v=<hash of the entry>, which changes with any chunk name.
        chunkFileNames: "chunks/[name]-[hash].js",
      },
    },
  },
  // Production drops console and debugger; the one greeting goes through globalThis.console.
  esbuild: process.env.VITEST ? {} : { drop: ["console", "debugger"], legalComments: "none" },
  test: {
    // a guard against a hanging test, not a measure of speed: beside other work on the machine a page takes 5 s to mount
    testTimeout: 20_000,
    include: ["test/**/*.test.ts"],
    environment: "node",
    setupFiles: ["test/setup-teardown.ts"],
  },
});
