import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'

const output = resolve(process.argv[2] ?? 'dist')
const files = (await readdir(output, { recursive: true, withFileTypes: true }))
  .filter(file => file.isFile())
  .map(file => join(file.parentPath, file.name).slice(output.length + 1).split(sep).join('/'))
  .filter(path => /^(index\.html|icon\.svg|classroom\.svg|third-party-licenses\.txt|assets\/[\w.-]+\.(?:m?js|css|woff2?|ttf|svg)|pdf-assets\/[\w./-]+\.(?:bcmap|icc|js|pfb|ttf|wasm))$/.test(path))
  .sort()

if (!files.includes('index.html') || !files.some(path => path.startsWith('assets/pdf.worker'))) {
  throw new Error(`Expected a LastRow production build in ${output}`)
}

const manifest = []
for (const path of files) {
  const data = await readFile(join(output, path))
  manifest.push([path, `sha256-${createHash('sha256').update(data).digest('base64')}`])
}
const worker = await readFile(new URL('./worker.js', import.meta.url), 'utf8')
const contents = `const manifest = ${JSON.stringify(manifest)}\n${worker}`
const version = createHash('sha256').update(contents).digest('hex')
await writeFile(join(output, 'lastrow-worker.js'), `const version = '${version}'\n${contents}`)
console.log(`Offline worker: ${files.length} app files`)
