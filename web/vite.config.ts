import { defineConfig } from "vite";

// The site's public address, for link previews (og:image in index.html).
process.env.VITE_SITE ??= ".";

// base "./" lets the built site sit anywhere, such as a GitHub Pages folder.
export default defineConfig({ base: "./", build: { target: "es2022", chunkSizeWarningLimit: 1600 } });
