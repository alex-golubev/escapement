import { defineConfig } from "vite"

export default defineConfig({
  server: {
    // Browsers expose SharedArrayBuffer only to cross-origin isolated pages.
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp"
    }
  }
})
