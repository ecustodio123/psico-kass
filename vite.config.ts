import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { site } from './src/config/site.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'psico-culqi-local-fixture',
    apply: 'serve',
    transformIndexHtml() {
      if (process.env.PSICO_LOCAL_CULQI_FIXTURE !== '1') return
      return [{ tag: 'script', injectTo: 'head-prepend',
        children: readFileSync(new URL('./scripts/culqi-browser-fixture.js', import.meta.url), 'utf8') }]
    },
  }, {
    name: 'site-metadata',
    transformIndexHtml(html) {
      return html.replaceAll('%SITE_NAME%', site.brand.name)
        .replaceAll('%SITE_TITLE%', site.title)
        .replaceAll('%SITE_DESCRIPTION%', site.description)
        .replaceAll('%SITE_ROBOTS%', site.indexable ? 'index, follow' : 'noindex, nofollow')
        .replaceAll('%SITE_IMAGE%', site.professional.photos.hero.src)
    },
  }],
  server: { proxy: {
    '/api/admin': { target: 'http://127.0.0.1:43919', changeOrigin: false },
    '/api/commercial': { target: 'http://127.0.0.1:43919', changeOrigin: false },
    '/api/kafka-pay': { target: 'http://127.0.0.1:43919', changeOrigin: false },
  } },
  preview: { proxy: {} },
  build: {
    rollupOptions: {
      output: {
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
})
