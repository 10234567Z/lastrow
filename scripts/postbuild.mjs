import { appendFile, readFile, readdir } from 'node:fs/promises'

// Vite lists bundled JS modules. Include the separately served fonts, PDF.js
// resources, and notices from dependencies already bundled by their authors.
const extra = [
  '@fontsource-variable/bricolage-grotesque/LICENSE',
  '@fontsource-variable/dm-sans/LICENSE',
  '@fontsource/caveat/LICENSE',
  '@msgpack/msgpack/LICENSE',
  'eventemitter3/LICENSE',
  'tslib/CopyrightNotice.txt',
]
for (const folder of ['cmaps', 'iccs', 'standard_fonts', 'wasm']) {
  const files = await readdir(`node_modules/pdfjs-dist/${folder}`)
  for (const file of files.sort()) {
    if (file.startsWith('LICENSE')) extra.push(`pdfjs-dist/${folder}/${file}`)
  }
}
for (const path of extra) {
  const text = await readFile(`node_modules/${path}`, 'utf8')
  await appendFile('dist/third-party-licenses.txt', `\n## ${path}\n\n${text.trim()}\n`)
}

await import('./offline.mjs')
