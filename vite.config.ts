import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  envDir: false,
  // The verified SQLite workbook is intentionally embedded for one-file delivery.
  build: { assetsInlineLimit: 1_000_000, chunkSizeWarningLimit: 720, modulePreload: false },
  plugins: [react()],
})
