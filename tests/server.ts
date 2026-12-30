import { createServer } from 'vite'

// Keep dependency optimization separate from any developer's running Vite server.
const server = await createServer({
  cacheDir: 'node_modules/.vite-lastrow-e2e',
  base: '/lastrow/',
  server: { host: '127.0.0.1', port: 4308, strictPort: true, hmr: false, watch: null },
})
await server.listen()
