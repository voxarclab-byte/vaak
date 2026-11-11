import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig(({ command }) => ({
  // Relative asset paths so `dist/` can be hosted from a subpath (GitHub Pages, etc.).
  base: command === 'build' ? './' : '/',
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ['@huggingface/transformers'],
  },
  worker: {
    format: 'es',
  },
  server: {
    host: '0.0.0.0',
    port: 4738,
    strictPort: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4738,
    strictPort: true,
  },
}))
