import { readFile } from 'node:fs/promises'
import { createCanvas } from '@napi-rs/canvas'
import { expect, test as base, type Locator, type Page } from '@playwright/test'
import { PDFDocument, rgb } from 'pdf-lib'

async function slides() {
  const pdf = await PDFDocument.create()
  const first = pdf.addPage([960, 540])
  first.drawText('Annual observations', { x: 50, y: 440, size: 56 })
  first.drawRectangle({ x: 630, y: 70, width: 300, height: 145, color: rgb(1, 0, 0) })
  first.drawText('Sample count: 123', { x: 730, y: 140, size: 10 })

  // A real raster-only page: the left quarter is green and the rest blue.
  const image = createCanvas(160, 90)
  const ctx = image.getContext('2d')
  ctx.fillStyle = '#0000ff'
  ctx.fillRect(0, 0, 160, 90)
  ctx.fillStyle = '#00ff00'
  ctx.fillRect(0, 0, 40, 90)
  const png = await pdf.embedPng(image.toBuffer('image/png'))
  pdf.addPage([960, 540]).drawImage(png, { width: 960, height: 540 })
  return { name: 'Observations.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) }
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const slide = (page: Page) => page.getByRole('main').locator('canvas').first()

async function open(page: Page, file?: Awaited<ReturnType<typeof slides>>) {
  const picker = page.waitForEvent('filechooser')
  await button(page, 'Open a PDF').click()
  await (await picker).setFiles(file ?? await slides())
  await button(page, /^Line 4\b/).click()
  await expect(slide(page)).toBeVisible()
}

async function drawOnImage(page: Page) {
  await button(page, 'Next slide').click()
  await expect(page.getByText(/No selectable text/)).toBeVisible()
  await expect(button(page, /Preview close-up/)).toHaveCount(0)
  await button(page, 'Draw close-up').click()
  const overlay = page.getByRole('group', { name: 'Draw a close-up' })
  await expect(overlay).toBeVisible()
  const bounds = (await overlay.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width * .03, bounds.y + bounds.height * .3)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * .21, bounds.y + bounds.height * .48, { steps: 5 })
  await page.mouse.up()
  await expect(button(page, 'Preview close-up 1')).toBeVisible()
}

const test = base.extend({
  page: async ({ page, context, baseURL }, use) => {
    const origin = new URL(baseURL!).origin
    const unexpected: string[] = []
    context.on('request', request => {
      const url = new URL(request.url())
      if (/^https?:$/.test(url.protocol) && (url.origin !== origin || request.method() !== 'GET')) {
        unexpected.push(`${request.method()} ${url}`)
      }
    })
    function monitorSockets(tab: Page) {
      tab.on('websocket', socket => {
        // An externally supplied development server may have an HMR socket.
        if (new URL(socket.url().replace(/^ws/, 'http')).origin !== origin) unexpected.push(socket.url())
      })
    }
    monitorSockets(page)
    context.on('page', monitorSockets)
    await page.goto('./')
    await use(page)
    expect(unexpected, 'Unexpected network activity without clicker pairing').toEqual([])
  },
})

async function checkRecording(video: Locator, duration: number, captions: [number, string][]) {
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)
  const media = await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.textTracks[0].mode = 'showing'
    return [v.videoWidth, v.videoHeight, v.muted, v.textTracks[0].kind]
  })
  expect(media).toEqual([1920, 1080, false, 'captions'])
  // Guard against per-frame backdrop blur without relying on a particular CPU speed.
  const filter = await video.evaluate(v => getComputedStyle(v.closest('dialog')!, '::backdrop').backdropFilter)
  expect(filter).toBe('none')
  expect(await video.evaluate((v: HTMLVideoElement) => v.duration)).toBeCloseTo(duration, 1)
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0].cues?.length)).toBeGreaterThan(10)
  for (const [time, text] of captions) {
    await video.evaluate((v: HTMLVideoElement, seconds) => { v.currentTime = seconds }, time)
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) =>
      (v.textTracks[0].activeCues?.[0] as VTTCue)?.text)).toContain(text)
  }
}

test('plays the narrated walkthrough, loads captions and opens a real PDF from the dialog', async ({ page }) => {
  await button(page, 'Watch demo').click()
  const dialog = page.getByRole('dialog', { name: 'See LastRow in action' })
  await checkRecording(dialog.locator('video'), 58, [[14, 'Pair phone'], [36, 'decimal']])
  const picker = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: 'Open a PDF' }).click()
  await (await picker).setFiles('docs/shortest-paths.pdf')
  await button(page, /^Line 4\b/).click()
  await expect(dialog).toHaveCount(0)
  const guide = button(page, 'Preview close-up 1')
  await expect(guide).toBeVisible()
  const first = (await guide.boundingBox())!
  await button(page, 'Present').click()
  const controls = page.getByRole('navigation', { name: 'Presentation controls' })
  await expect(controls).toBeVisible()
  // On this slide the question uses the bottom left 52% of the screen.
  await expect.poll(async () => (await controls.boundingBox())?.x).toBeGreaterThan(page.viewportSize()!.width * .52)
  await page.keyboard.press('Escape')
  await button(page, 'Next slide').click()
  await expect(page.getByLabel('Slide number')).toHaveValue('2')
  await expect.poll(async () => (await guide.boundingBox())?.x).toBeLessThan(first.x - first.width)
})

test('a direct demo link waits for Play, includes captions and downloads the original lesson', async ({ page }) => {
  await page.goto('./#demo')
  const dialog = page.getByRole('dialog', { name: 'LastRow in the classroom' })
  const player = dialog.locator('video')
  await expect(player).toHaveAttribute('src', /\/demo\.(mp4|webm)\?v=\d+$/)
  const source = new URL(await player.evaluate((v: HTMLVideoElement) => v.src))
  await expect(player).toHaveJSProperty('poster', new URL(`lesson.webp${source.search}`, source).href)
  await expect(player.locator('track')).toHaveJSProperty('src', new URL(`demo.vtt${source.search}`, source).href)
  expect(await player.evaluate((video: HTMLVideoElement) => video.paused)).toBe(true)
  await expect(button(page, 'Play · 2:53')).toBeFocused()
  await page.keyboard.press('Enter')
  await checkRecording(player, 173, [[20.5, 'Pair phone'], [163, 'fourteen labels']])
  const pending = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Download exercise PDF' }).click()
  const file = await pending
  expect(file.suggestedFilename()).toBe('shortest-paths.pdf')
  expect(await readFile(await file.path())).toEqual(await readFile('docs/shortest-paths.pdf'))
  await button(page, 'Quick tour · 0:58').click()
  await expect(page.locator('video')).toHaveAttribute('src', /\/walkthrough\.(mp4|webm)\?v=\d+$/)
  await expect(page).toHaveURL(/#watch$/)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('')
})

test('opens the video lesson as a real PDF and lets the presenter change its views', async ({ page }) => {
  await page.goto('./#demo')
  const response = page.waitForResponse(res => res.url().endsWith('/shortest-paths.pdf'))
  await button(page, 'Try this lesson').click()
  expect(await (await response).body()).toEqual(await readFile('docs/shortest-paths.pdf'))
  await button(page, /^Line 4\b/).click()
  await expect(page.getByText('shortest-paths.pdf')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('')
  await button(page, 'Remove close-up 1').click()
  await expect(button(page, /Preview close-up/)).toHaveCount(0)
  await button(page, 'Reset slide').click()
  await expect(button(page, 'Preview close-up 1')).toBeVisible()
  await button(page, 'Close PDF').click()
  await expect(button(page, 'Watch demo')).toBeVisible()
})

test('the same lesson adapts to three reading sizes on a 16:9 screen', async ({ page }) => {
  await page.goto('./#lesson')
  await button(page, /^Line 4\b/).click()
  const boxes = button(page, /Preview close-up/)
  await expect(boxes).toHaveCount(1)
  await button(page, 'Show small text').click()
  await expect(page.locator('.size-marks i:not(.below)')).toHaveCount(4)
  await expect(page.locator('.size-marks .below')).toHaveCount(4)
  await button(page, 'Hide small text').click()

  await button(page, /Reading size/).click()
  await button(page, /^Line 3\b/).click()
  await expect(boxes).toHaveCount(2)
  const graph = (await button(page, 'Preview close-up 1').boundingBox())!
  const instructions = (await button(page, 'Preview close-up 2').boundingBox())!
  expect(instructions.x).toBeLessThan(graph.x)
  await button(page, 'Preview close-up 2').click()
  await expect(page.getByText(/Close-up 2 of 2/)).toBeVisible()

  await button(page, /Reading size/).click()
  await button(page, /^Line 5\b/).click()
  await expect(page.getByText('All detected text meets the chosen size.')).toBeVisible()
  await expect(boxes).toHaveCount(0)
})

test('the printable guide links to the lesson and matches the current classroom demo', async ({ page, request }) => {
  const response = await request.get('./classroom-guide.pdf')
  expect(response.ok()).toBe(true)
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(await response.body()) })
  try {
    const guide = await task.promise
    expect(guide.numPages).toBe(1)
    const sheet = await guide.getPage(1)
    const links = (await sheet.getAnnotations()).map(link => link.url)
    expect(links).toContain('https://10234567z.github.io/lastrow/#lesson')
    expect(links).toContain('https://10234567z.github.io/lastrow/#demo')
    const text = (await sheet.getTextContent()).items.map(item => 'str' in item ? item.str : '').join(' ').replace(/\s+/g, ' ')
    expect(text).toContain('Pair phone')
    const duration = /Watch the demo \((\d+:\d{2})\)/.exec(text)?.[1]
    expect(duration).toBeDefined()
    await page.goto('./#demo')
    await expect(button(page, `Play · ${duration}`)).toBeVisible()
  } finally {
    await task.destroy()
  }
})

test('a fresh lesson link loads the exercise once, and Back returns to the file picker', async ({ page, baseURL }) => {
  let downloads = 0
  page.on('request', request => { if (request.url().endsWith('/shortest-paths.pdf')) downloads++ })
  await page.goto('about:blank')
  await page.goto(new URL('#lesson', baseURL).href)
  await expect(button(page, /^Line 4\b/)).toBeVisible()
  await button(page, 'Back').click()
  await expect(button(page, 'Open a PDF')).toBeVisible()
  expect(downloads).toBe(1)
  expect(new URL(page.url()).hash).toBe('')
})

test('the home page offers the lesson without a file and lets a presenter cancel a slow download', async ({ page }) => {
  let resume!: () => void
  const paused = new Promise<void>(resolve => { resume = resolve })
  const request = page.waitForRequest('**/shortest-paths.pdf')
  await page.route('**/shortest-paths.pdf', async route => {
    await paused
    await route.continue()
  }, { times: 1 })
  await button(page, 'Try a lesson').click()
  await request
  await button(page, 'Cancel').click()
  resume()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button(page, 'Try a lesson').click()
  await button(page, /^Line 4\b/).click()
  await expect(page.getByText('shortest-paths.pdf')).toBeVisible()
  await expect(button(page, 'Preview close-up 1')).toBeVisible()
})

test('an unavailable exercise still lets the presenter open a local PDF', async ({ page }) => {
  await page.route('**/shortest-paths.pdf', request => request.abort())
  await button(page, 'How it works').click()
  await button(page, 'Try the lesson').click()
  await expect(page.getByRole('alert')).toContainText('You can still open a PDF')
  const picker = page.waitForEvent('filechooser')
  await button(page, 'Choose another PDF').click()
  await (await picker).setFiles(await slides())
  await button(page, /^Line 4\b/).click()
  await expect(button(page, 'Preview close-up 1')).toBeVisible()
})

test('a late MP4 failure switches to WebM without a second press of Play', async ({ page }) => {
  let fail!: () => void
  const pending = new Promise<void>(resolve => { fail = resolve })
  await page.route(url => url.pathname.endsWith('/demo.mp4'), async route => {
    await pending
    await route.abort()
  })
  await page.goto('./#demo')
  const player = page.locator('video')
  test.skip(await player.evaluate((v: HTMLVideoElement) => new URL(v.src).pathname.endsWith('.webm')),
    'This browser already uses WebM')
  await button(page, 'Play · 2:53').click()
  fail()
  await expect(player).toHaveAttribute('src', /\/demo\.webm\?v=\d+$/)
  await checkRecording(player, 173, [[20.5, 'Pair phone']])
})

test('a stalled WebM seek restores the paused frame, speed and captions', async ({ page }) => {
  await page.route(url => url.pathname.endsWith('/demo.mp4'), route => route.abort())
  await page.goto('./#demo')
  const player = page.locator('video')
  await expect(player).toHaveAttribute('src', /\/demo\.webm\?v=\d+$/)
  await button(page, 'Play · 2:53').click()
  await checkRecording(player, 173, [[58.95, 'decimal']])
  await expect(player).toHaveJSProperty('seeking', false)
  await player.evaluate((v: HTMLVideoElement) => {
    v.playbackRate = 1.5
    // Reproduce WebKit's stuck seeking flag. Use the real player for the reload.
    Object.defineProperty(v, 'seeking', { configurable: true, value: true })
    v.addEventListener('emptied', () => Reflect.deleteProperty(v, 'seeking'), { once: true })
    v.dispatchEvent(new Event('seeking'))
  })
  await expect.poll(() => player.evaluate((v: HTMLVideoElement) => [
    v.seeking, v.paused, Math.round(v.currentTime * 100), v.playbackRate,
    (v.textTracks[0].activeCues?.[0] as VTTCue)?.text,
  ]), { timeout: 16_000 }).toEqual([false, true, 5895, 1.5, expect.stringContaining('decimal')])
})

test('keeps the instructions available if the walkthrough cannot load', async ({ page }) => {
  await page.route(url => /\/walkthrough\.(mp4|webm)$/.test(url.pathname), route => route.abort())
  await button(page, 'Watch demo').click()
  await expect(page.getByRole('dialog')).toContainText('The recording couldn’t load')
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(4)
  await expect(page.getByRole('dialog')).toContainText('Pair phone')
  await expect(page.getByRole('dialog')).toContainText('Save PDF')
  await page.keyboard.press('Escape')
  await expect(button(page, 'Open a PDF')).toBeVisible()
})

test('automatically targets the small label; removing and resetting restores it', async ({ page }) => {
  await open(page)
  const guide = button(page, 'Preview close-up 1')
  await expect(guide).toBeVisible()
  const paper = (await slide(page).boundingBox())!
  const box = (await guide.boundingBox())!
  expect(box.x).toBeGreaterThan(paper.x + paper.width / 2)
  expect(box.y).toBeGreaterThan(paper.y + paper.height / 2)
  await guide.click()
  await expect(page.getByText(/Close-up 1 of 1/)).toBeVisible()
  await button(page, 'Back to full slide').click()
  await button(page, 'Remove close-up 1').click()
  await expect(guide).toHaveCount(0)
  await button(page, 'Reset slide').click()
  await expect(guide).toBeVisible()
})

test('a hand-drawn image crop survives recalibration until reset', async ({ page }) => {
  await open(page)
  await drawOnImage(page)
  const guide = button(page, 'Preview close-up 1')
  const before = await guide.boundingBox()
  await button(page, /Reading size/).click()
  await button(page, /^Line 2\b/).click()
  await expect(button(page, /Reading size.*Line 2/)).toBeVisible()
  await expect(guide).toBeVisible()
  expect(await guide.boundingBox()).toEqual(before)
  await button(page, 'Reset slide').click()
  await expect(guide).toHaveCount(0)
})

test('Space after removing a view or navigating away from its button preserves the next close-up', async ({ page }) => {
  await open(page)
  await button(page, 'Draw close-up').click()
  await page.getByRole('group', { name: 'Draw a close-up' }).click()
  await expect(button(page, /^Close-up 2.*2\.5×/)).toBeVisible()
  const remove = button(page, 'Remove close-up 1')
  await remove.click()
  await expect(page.getByRole('group', { name: 'Slide 1 of 2' })).toBeFocused()
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  await expect(page.getByText('Close-up 1 of 1 · 2.5×')).toBeVisible()

  // A keyboard user can also tab to Remove, then decide to navigate instead.
  await remove.focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Space')
  await expect(page.getByText('Close-up 1 of 1 · 2.5×')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(page.getByLabel('Slide number')).toHaveValue('2')
  await expect(page.getByText(/No selectable text/)).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByText('Close-up 1 of 1 · 2.5×')).toBeVisible()
  await remove.focus()
  await page.keyboard.press('Space')
  await expect(remove).toHaveCount(0)
})

test('keeps the reviewed sequence through fullscreen changes and replans after exit', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 })
  await page.getByLabel('Choose PDF file').setInputFiles('docs/shortest-paths.pdf')
  await button(page, /^Line 2\b/).click()
  await button(page, 'Next slide').click()
  await expect(button(page, /Preview close-up/)).toHaveCount(3)
  await button(page, 'Present').click()
  const presenter = page.getByRole('main', { name: 'Presentation' })
  await expect(presenter).toBeVisible()
  if (await page.evaluate(() => document.fullscreenEnabled)) {
    await page.waitForFunction(() => document.fullscreenElement !== null)
    await page.keyboard.press('f')
    await page.waitForFunction(() => !document.fullscreenElement)
  }
  await page.setViewportSize({ width: 1366, height: 768 })
  for (const n of [1, 2, 3]) {
    await page.keyboard.press('ArrowRight')
    await expect(presenter).toContainText(`Slide 2 of 2, close-up ${n} of 3`)
  }
  await page.keyboard.press('Escape')
  await button(page, 'Back to full slide').click()
  await expect(button(page, /Preview close-up/)).toHaveCount(2)
})

test('a quick fullscreen toggle stays in presentation; a later browser exit returns to review', async ({ page }) => {
  test.skip(!await page.evaluate(() => document.fullscreenEnabled))
  await open(page)
  // Toggle the real control before the app processes the entry event.
  const windowed = page.evaluate(() => new Promise<void>(resolve => {
    function change() {
      if (document.fullscreenElement) {
        document.querySelector<HTMLButtonElement>('[aria-label="Toggle full screen"]')!.click()
      } else {
        document.removeEventListener('fullscreenchange', change, true)
        resolve()
      }
    }
    document.addEventListener('fullscreenchange', change, true)
  }))
  await button(page, 'Present').click()
  await windowed
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('main', { name: 'Presentation' })).toContainText('close-up 1 of 1')
  await page.keyboard.down('f')
  await page.waitForFunction(() => document.fullscreenElement !== null)
  // A held key should not immediately toggle back to windowed mode.
  await page.keyboard.down('f')
  await page.keyboard.up('f')
  await page.evaluate(() => document.exitFullscreen())
  await expect(button(page, 'Present')).toBeVisible()
})

test('a narrower window keeps the editor accessible until the presenter opens the slide list', async ({ page }) => {
  await open(page)
  await expect(button(page, 'Hide slide list')).toBeVisible()
  await page.setViewportSize({ width: 768, height: 1024 })
  await expect(button(page, 'Close slides panel')).toHaveCount(0)
  await button(page, 'Show slide list').click()
  await button(page, 'Go to slide 2').click()
  await expect(button(page, 'Show slide list')).toBeVisible()
  await expect(page.getByText(/No selectable text/)).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(button(page, 'Hide slide list')).toBeVisible()
})

test('a rejected full-page drag lets the presenter retry without adding a stray close-up', async ({ page }) => {
  await open(page)
  await button(page, 'Next slide').click()
  await expect(page.getByText(/No selectable text/)).toBeVisible()
  await button(page, 'Draw close-up').click()
  const overlay = page.getByRole('group', { name: 'Draw a close-up' })
  const { x, y, width, height } = (await overlay.boundingBox())!
  await page.mouse.move(x + 1, y + 1)
  await page.mouse.down()
  await page.mouse.move(x + width - 1, y + height - 1, { steps: 8 })
  await page.mouse.up()
  await expect(page.getByText('Choose a smaller area to zoom in.')).toBeVisible()
  await expect(button(page, /Preview close-up/)).toHaveCount(0)
  await overlay.click()
  await expect(button(page, 'Preview close-up 1')).toBeVisible()
})

test('keyboard presentation traverses views and slides, finishes, restarts and exits', async ({ page }) => {
  await open(page)
  const status = page.getByRole('main', { name: 'Presentation' }).getByRole('status').filter({ hasText: /^Slide / })
  async function press(key: string, description: string) {
    await page.keyboard.press(key)
    await expect(status).toHaveText(description)
    await expect(slide(page)).toBeVisible()
  }
  const first = 'Slide 1 of 2, full slide'
  const detail = 'Slide 1 of 2, close-up 1 of 1'
  const last = 'Slide 2 of 2, full slide'
  await press('p', first)
  await press('ArrowRight', detail)
  await press('Space', last)
  await press('ArrowLeft', detail)
  await press('o', first)
  await press('End', last)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('heading', { name: /last slide/ })).toBeVisible()
  await button(page, 'Start over').click()
  await expect(status).toHaveText(first)
  await page.keyboard.press('Escape')
  await expect(button(page, 'Present')).toBeEnabled()
  await expect(page.getByLabel('Slide number')).toHaveValue('1')
})

test('Space advances after clicking presenter controls but activates a keyboard-focused button', async ({ page }) => {
  await page.getByLabel('Choose PDF file').setInputFiles('docs/shortest-paths.pdf')
  await button(page, /^Line 4\b/).click()
  await button(page, 'Present').click()
  const presenter = page.getByRole('main', { name: 'Presentation' })
  const previous = button(page, 'Previous view')
  const firstDetail = 'Slide 1 of 2, close-up 1 of 1'
  const second = 'Slide 2 of 2, full slide'
  await button(page, 'Keyboard shortcuts').click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(presenter).toContainText(firstDetail)

  await page.keyboard.press('ArrowRight')
  await expect(presenter.locator('[data-page="2"] canvas').first()).toBeVisible()
  await previous.click()
  await expect(presenter).toContainText(firstDetail)
  await page.keyboard.press('Space')
  await expect(presenter).toContainText(second)
  await expect(presenter.locator('[data-page="2"] canvas').first()).toBeVisible()

  await previous.focus()
  await page.keyboard.press('Space')
  await expect(presenter).toContainText(firstDetail)
  await page.keyboard.press('ArrowRight')
  await expect(presenter.locator('[data-page="2"] canvas').first()).toBeVisible()
  await page.keyboard.press('Space')
  await expect(presenter).toContainText('Slide 2 of 2, close-up 1 of 1')
})

test('the first key after a new slide becomes ready uses its new close-ups', async ({ page }) => {
  await page.getByLabel('Choose PDF file').setInputFiles('docs/shortest-paths.pdf')
  await button(page, /^Line 4\b/).click()
  await button(page, 'Present').click()
  const presenter = page.getByRole('main', { name: 'Presentation' })
  await expect(slide(page)).toBeVisible()
  // Send the next key in the same frame that replaces the loading indicator
  // with slide two. Waiting for the canvas to paint would hide a stale handler.
  await presenter.evaluate(main => {
    const ready = new MutationObserver(() => {
      if (!main.textContent?.includes('Slide 2 of 2') || !main.querySelector('.slide-box')) return
      ready.disconnect()
      main.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    })
    ready.observe(main, { childList: true, subtree: true, characterData: true })
  })
  await page.keyboard.press('ArrowDown')
  await expect(presenter).toContainText('Slide 2 of 2, close-up 1 of 1')
  await expect(presenter.locator('[data-page="2"] .paint-detail canvas')).toBeVisible()
})

test('downloaded PDF renders both originals followed by their respective crops', async ({ page }) => {
  await open(page)
  await drawOnImage(page)
  await button(page, 'Save PDF').click()
  const pending = page.waitForEvent('download')
  await button(page, 'Create PDF').click()
  const download = await pending
  const buffer = await readFile(await download.path())
  expect((await PDFDocument.load(buffer)).getPageCount()).toBe(4)

  const viewer = await page.context().newPage()
  await viewer.goto('./')
  await open(viewer, { name: download.suggestedFilename(), mimeType: 'application/pdf', buffer })
  for (const color of ['white', 'red', 'blue', 'green']) {
    if (color !== 'white') await button(viewer, 'Next slide').click()
    await expect.poll(() => slide(viewer).evaluate(canvas => {
      const c = canvas as HTMLCanvasElement
      const [r, g, b] = c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data
      if (Math.min(r, g, b) > 230) return 'white'
      if (r > 220 && g < 40 && b < 40) return 'red'
      if (b > 220 && r < 40 && g < 40) return 'blue'
      if (g > 220 && r < 40 && b < 40) return 'green'
      return [r, g, b]
    })).toBe(color)
  }
})

test('recovers from a corrupt PDF and accepts a dropped file', async ({ page }) => {
  await page.getByLabel('Choose PDF file').setInputFiles({
    name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('broken'),
  })
  await expect(page.getByRole('alert')).toContainText(/could not be read as a PDF/)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const file = await slides()
  const dataTransfer = await page.evaluateHandle(({ bytes, name }) => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(bytes)], name, { type: 'application/pdf' }))
    return data
  }, { bytes: [...file.buffer], name: file.name })
  await page.locator('body').dispatchEvent('dragover', { dataTransfer })
  await expect(page.getByText('Drop your PDF to open it')).toBeVisible()
  await page.locator('body').dispatchEvent('drop', { dataTransfer })
  await button(page, 'Use default size').click()
  await expect(button(page, 'Preview close-up 1')).toBeVisible()
})

test('can cancel and retry a protected PDF entirely from the keyboard', async ({ page }) => {
  // A one-page PDF created with PDFKit's userPassword option.
  const choose = () => page.getByLabel('Choose PDF file').setInputFiles('tests/fixtures/locked.pdf')
  const field = page.getByLabel('Password', { exact: true })
  await choose()
  await expect(field).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await choose()
  await expect(field).toBeFocused()
  await page.keyboard.type('wrong')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Try again')
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('')
  await page.keyboard.type('lastrow')
  await page.keyboard.press('Enter')
  await expect(button(page, /^Line 4\b/)).toBeVisible()
  await page.keyboard.press('4')
  await expect(button(page, 'Preview close-up 1')).toBeVisible()
})

test.describe('narrow phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })

  test('keeps the video and lesson controls in view when the phone rotates', async ({ page }) => {
    await page.goto('./#watch')
    const play = button(page, 'Play · 0:58')
    const lesson = button(page, 'Try this lesson')
    await expect(play).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    for (const [width, height] of [[320, 568], [480, 300], [844, 390], [390, 844]]) {
      await page.setViewportSize({ width, height })
      await expect(play).toBeInViewport({ ratio: .99 })
      await expect(lesson).toBeInViewport({ ratio: 1 })
      await expect(play.getByText('0:58')).toBeVisible()
    }
    await play.tap()
    await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0)
    await lesson.tap()
    await expect(page.locator('video')).toHaveCount(0)
    await expect(button(page, /^Line 4\b/)).toBeVisible()
  })

  test('keeps the phone pairing guide available at the narrowest supported width', async ({ page }) => {
    await page.setViewportSize({ width: 300, height: 550 })
    await page.evaluate(() => document.fonts.ready)
    const guide = button(page, 'How it works')
    await expect(guide).toBeInViewport({ ratio: 1 })
    await expect(button(page, 'Watch demo')).toBeInViewport({ ratio: 1 })
    await guide.tap()
    const dialog = page.getByRole('dialog', { name: 'How it works' })
    await expect(dialog).toContainText('Pair phone')
    await expect(dialog).toContainText('Save PDF')
    await button(page, 'Try the lesson').tap()
    await expect(button(page, /^Line 4\b/)).toBeVisible()
  })

  test('offers the lesson alongside the file picker without scrolling', async ({ page }) => {
    const picker = button(page, 'Open a PDF')
    const lesson = button(page, 'Try a lesson')
    await page.evaluate(() => document.fonts.ready)
    for (const [width, height] of [[300, 550], [320, 568], [360, 740], [667, 375], [844, 390]]) {
      await page.setViewportSize({ width, height })
      await expect(picker).toBeInViewport({ ratio: 1 })
      await expect(lesson).toBeInViewport({ ratio: 1 })
      const box = (await lesson.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.y).toBeCloseTo((await picker.boundingBox())!.y)
    }
    await lesson.tap()
    await button(page, /^Line 4\b/).tap()
    await expect(button(page, 'Preview close-up 1')).toBeVisible()
  })

  test('Space advances after tapping Previous view', async ({ page }) => {
    await open(page)
    await button(page, 'Present').tap()
    await page.keyboard.press('ArrowDown')
    const presenter = page.getByRole('main', { name: 'Presentation' })
    await expect(presenter.locator('[data-page="2"] canvas').first()).toBeVisible()
    await button(page, 'Previous view').tap()
    await expect(presenter).toContainText('Slide 1 of 2, close-up')
    await page.keyboard.press('Space')
    await expect(presenter).toContainText('Slide 2 of 2, full slide')
  })

  test('each numbered box stays tappable when two close-ups overlap', async ({ page }) => {
    await open(page)
    await button(page, 'Next slide').tap()
    for (let i = 0; i < 2; i++) {
      await button(page, 'Draw close-up').tap()
      await page.getByRole('group', { name: 'Draw a close-up' }).tap()
    }
    for (const number of [1, 2]) {
      await button(page, `Preview close-up ${number}`).getByText(String(number)).tap()
      await expect(page.getByText(`Close-up ${number} of 2`, { exact: false })).toBeVisible()
      await button(page, 'Back to full slide').tap()
    }
  })

  test('displays a usable slide and supports touch navigation and drawing', async ({ page }) => {
    await open(page)
    await expect(slide(page)).toBeInViewport({ ratio: .95 })
    expect((await slide(page).boundingBox())!.width).toBeGreaterThan(250)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await button(page, 'Next slide').tap()
    await expect(page.getByText(/No selectable text/)).toBeVisible()
    await button(page, 'Draw close-up').tap()
    await page.getByRole('group', { name: 'Draw a close-up' }).tap()
    await expect(button(page, /^Close-up 1\b/)).toBeVisible()
    await expect(button(page, 'Preview close-up 1')).toBeVisible()
    await button(page, 'Remove close-up 1').tap()
    await expect(button(page, /^Close-up 1\b/)).toHaveCount(0)
  })
})
