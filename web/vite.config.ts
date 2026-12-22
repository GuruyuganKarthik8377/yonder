import { defineConfig } from "vite";

// base "./" lets the built site sit anywhere, such as a GitHub Pages folder.
export default defineConfig({ base: "./", build: { target: "es2022", chunkSizeWarningLimit: 1600 } });
