import { defineConfig } from '@playwright/test'

const external = process.env.LASTROW_E2E_URL
const baseURL = external ? external.replace(/\/?$/, '/') : 'http://127.0.0.1:4308/lastrow/'

export default defineConfig({
  testDir: './tests',
  use: { baseURL, browserName: 'chromium', viewport: { width: 1280, height: 720 } },
  expect: { timeout: 10_000 },
  webServer: external ? undefined : {
    command: 'node tests/server.ts',
    url: baseURL,
    reuseExistingServer: false,
  },
})
