import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'city',
  base: './',
  envDir: false,
  plugins: [react()],
  build: { outDir: '../output/city', emptyOutDir: true },
})
