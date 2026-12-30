import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: process.env.LASTROW_BASE || '/',
  plugins: [react()],
  build: {
    target: ['es2022', 'chrome120', 'firefox121', 'safari17.4'],
    chunkSizeWarningLimit: 750,
    license: { fileName: 'third-party-licenses.txt' },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
