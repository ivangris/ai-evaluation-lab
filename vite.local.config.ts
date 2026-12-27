import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// A distinct entry point keeps local inference code out of the public build.
export default defineConfig({
  base: './',
  publicDir: false,
  envDir: false,
  build: {
    outDir: 'local-dist',
    rollupOptions: { input: 'local.html' },
    modulePreload: false,
  },
  plugins: [react()],
})
