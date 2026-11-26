import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

export default defineConfig({
  plugins: [solid()],
  build: {
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: "index",
    },
    rollupOptions: {
      external: [
        "solid-js",
        "solid-js/web",
        "dotwright-pixelscript",
        "lucide-solid",
        /^@codemirror\//,
        "@lezer/highlight",
        "@replit/codemirror-vim",
        "codemirror",
      ],
      output: {
        assetFileNames: (asset) => asset.name?.endsWith(".css") ? "styles.css" : "[name][extname]",
      },
    },
  },
});
