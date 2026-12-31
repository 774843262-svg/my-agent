import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url));

// `--mode mock` builds the interface with sample data, for tests and previews without a kernel.
export default defineConfig(({ mode }) => ({
  root: path("renderer"),
  base: "./",
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  build: {
    target: "chrome150", outDir: path(mode === "mock" ? "build/mock" : "build/app/renderer"), emptyOutDir: true,
    chunkSizeWarningLimit: 900, assetsInlineLimit: 0,
    rolldownOptions: { input: [path("renderer/index.html"), path("renderer/terminal.html")] },
  },
}));
