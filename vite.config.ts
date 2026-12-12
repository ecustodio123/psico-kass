import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { site } from './src/config/site.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'site-metadata',
    transformIndexHtml(html) {
      return html.replaceAll('%SITE_TITLE%', site.title)
        .replaceAll('%SITE_DESCRIPTION%', site.description)
        .replaceAll('%SITE_ROBOTS%', site.indexable ? 'index, follow' : 'noindex, nofollow')
        .replaceAll('%SITE_IMAGE%', site.professional.photos.hero.src)
    },
  }],
  server: { proxy: { '/api/commercial': { target: 'http://127.0.0.1:43919', changeOrigin: false } } },
  preview: { proxy: {} },
  build: {
    rollupOptions: {
      output: {
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
})
