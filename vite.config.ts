import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The server writes the HTML, so only scripts and styles are built. It finds them through the manifest.
export default defineConfig({
  plugins: [react()],
  base: '/app/',
  publicDir: false,
  build: { outDir: 'dist', assetsDir: 'files', manifest: true, chunkSizeWarningLimit: 1200, rollupOptions: { input: 'web/main.tsx' } },
})
