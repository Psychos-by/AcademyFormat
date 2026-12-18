import { defineConfig } from "vite"
import { fileURLToPath } from "node:url"

export default defineConfig({
  server: {
    host:"127.0.0.1", port:5173, strictPort:true,
    fs:{allow:[fileURLToPath(new URL(".",import.meta.url)),fileURLToPath(new URL("../../node_modules",import.meta.url))]},
    proxy:{"/api/":"http://127.0.0.1:"+(process.env.PORT ?? "3000")},
  },
})
