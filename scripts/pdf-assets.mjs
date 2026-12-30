import { cp, copyFile, mkdir, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Serve fonts, character maps and image decoders from the same origin as the app.
const root = fileURLToPath(new URL('../', import.meta.url))
const source = path.join(root, 'node_modules', 'pdfjs-dist')
const output = path.join(root, 'public', 'pdf-assets')
await rm(output, { recursive: true, force: true })
await mkdir(output, { recursive: true })
await Promise.all(['cmaps', 'standard_fonts', 'iccs', 'wasm', 'LICENSE'].map(name =>
  cp(path.join(source, name), path.join(output, name), { recursive: true }),
))

// Offer the exact lesson from the recording at the same URL in dev and production.
await copyFile(path.join(root, 'docs/shortest-paths.pdf'), path.join(root, 'public/shortest-paths.pdf'))
