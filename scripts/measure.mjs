import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createServer } from 'vite'

// Compare files locally with exactly the geometry code used by the editor.
// Counts describe text runs and screen space. No text is printed or uploaded.
const args = process.argv.slice(2)
const line = Number(args.find(a => a.startsWith('--line='))?.slice(7) ?? 4)
const files = args.filter(a => !a.startsWith('--line='))
if (!files.length || !Number.isInteger(line) || line < 1 || line > 6) {
  console.error('Usage: npm run measure -- [--line=4] slides.pdf [more.pdf ...]')
  process.exit(1)
}

const source = fileURLToPath(new URL('../node_modules/pdfjs-dist/', import.meta.url))
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const totals = { pages: 0, withText: 0, withZoom: 0, views: 0, small: 0, enlarged: 0 }
try {
  const { textRuns } = await vite.ssrLoadModule('/src/engine/textGeometry.ts')
  const { planFor, planOptions } = await vite.ssrLoadModule('/src/session/model.ts')
  const options = planOptions({ width: 1280, height: 720 }, line - 1)
  console.log(`16:9 · line ${line} · target ${(options.target * 100).toFixed(2)}% of display height`)
  for (const path of files) {
    const data = new Uint8Array(await readFile(path))
    const digest = createHash('sha256').update(data).digest('hex').slice(0, 12)
    const task = getDocument({
      data,
      cMapUrl: join(source, 'cmaps/'),
      cMapPacked: true,
      standardFontDataUrl: join(source, 'standard_fonts/'),
      wasmUrl: join(source, 'wasm/'),
      iccUrl: join(source, 'iccs/'),
      useSystemFonts: false,
      verbosity: VerbosityLevel.ERRORS,
    })
    try {
      const doc = await task.promise
      const counts = { pages: doc.numPages, withText: 0, withZoom: 0, views: 0, small: 0, enlarged: 0 }
      for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
        const page = await doc.getPage(pageNumber)
        const viewport = page.getViewport({ scale: 1 })
        const { width, height } = viewport
        const runs = textRuns(await page.getTextContent(), viewport)
        const plan = planFor({ pageNumber, width, height, runs }, options, new Map())
        if (plan.regions.length) counts.withText++
        if (plan.frames.length) counts.withZoom++
        counts.views += plan.frames.length
        counts.small += plan.small.length
        counts.enlarged += plan.covered.length
        page.cleanup()
      }
      console.log(JSON.stringify({ file: basename(path), sha256Prefix: digest, ...counts }))
      for (const key of Object.keys(totals)) totals[key] += counts[key]
    } finally {
      await task.destroy()
    }
  }
  console.log('Total:', JSON.stringify(totals))
} finally {
  await vite.close()
}
