import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:43871', channel: process.env.PLAYWRIGHT_CHANNEL || undefined },
  webServer: [
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 43871 --strictPort',
      url: 'http://127.0.0.1:43871',
      reuseExistingServer: true,
    },
    {
      command: 'npm run preview -- --host 127.0.0.1 --port 42875 --strictPort',
      url: 'http://127.0.0.1:42875',
      reuseExistingServer: false,
    },
  ],
})
