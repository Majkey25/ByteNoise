import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";

export default defineConfig({
  plugins: [solid()],
  build: {
    outDir: "docs/assets",
    emptyOutDir: false,
    lib: {
      entry: "web/app.tsx",
      formats: ["iife"],
      name: "ByteNoise",
      fileName: () => "app.js",
    },
  },
});
