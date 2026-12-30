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

// Serve only the published classroom materials. These remain separate from
// the application files saved for offline use.
for (const name of ['shortest-paths.pdf', 'shortest-paths-presented.pdf', 'classroom-guide.pdf']) {
  await copyFile(path.join(root, 'docs', name), path.join(root, 'public', name))
}
