import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'

// Run with LASTROW_E2E_OFFLINE=1 and LASTROW_E2E_URL pointing at a production build.
if (process.env.LASTROW_E2E_OFFLINE === '1' && process.env.LASTROW_E2E_URL) {
  test('downloads only on request, works offline and removes just this installation', async ({ page, context }) => {
    test.setTimeout(90000)
    const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true })
    await page.goto('./')
    await button('Use offline').click()
    await expect(button('Download app')).toBeVisible()
    expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then(list => list.length))).toBe(0)
    await page.evaluate(async () => { await caches.open('lastrow:other:build') })
    await button('Download app').click()
    await expect(page.getByText(/Ready offline/)).toBeVisible({ timeout: 45000 })

    await context.setOffline(true)
    expect((await page.reload())?.fromServiceWorker()).toBe(true)
    const pdf = await PDFDocument.create()
    pdf.addPage([960, 540]).drawText('Offline', { x: 70, y: 400, size: 56 })
    const picker = page.waitForEvent('filechooser')
    await button('Open a PDF').click()
    await (await picker).setFiles({ name: 'Private.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) })
    await button(/^Line 4\b/).click()
    await button('Draw close-up').click()
    const overlay = page.getByRole('group', { name: 'Draw a close-up' })
    await expect(overlay).toBeVisible()
    const { x, y, width, height } = (await overlay.boundingBox())!
    await page.mouse.move(x + width * .05, y + height * .1)
    await page.mouse.down()
    await page.mouse.move(x + width * .4, y + height * .4, { steps: 5 })
    await page.mouse.up()
    await expect(button('Preview close-up 1')).toBeVisible()
    await button('Present').click()
    await expect(page.getByRole('main', { name: 'Presentation' })).toBeVisible()
    await page.keyboard.press('Escape')
    await button('Save PDF').click()
    const pending = page.waitForEvent('download')
    await button('Create PDF').click()
    const saved = await readFile(await (await pending).path())
    expect((await PDFDocument.load(saved)).getPageCount()).toBe(2)

    const paths = await page.evaluate(async () => {
      const key = (await caches.keys()).find(name => name !== 'lastrow:other:build')!
      return (await (await caches.open(key)).keys()).map(request => request.url)
    })
    expect(paths.some(path => path.includes('pdf.worker'))).toBe(true)
    expect(paths.some(path => path.endsWith('/third-party-licenses.txt'))).toBe(true)
    for (const url of paths) {
      expect(url.startsWith(page.url())).toBe(true)
      expect(url).toMatch(/(?:\/third-party-licenses\.txt|\.(?:html|css|m?js|woff2?|ttf|svg|bcmap|icc|pfb|wasm))$/)
    }
    await page.reload()
    await button('Use offline').click()
    await button('Remove offline files').click()
    await expect(page.getByText('Offline files removed.')).toBeVisible()
    expect(await page.evaluate(() => caches.keys())).toEqual(['lastrow:other:build'])
    expect(await page.evaluate(() => navigator.serviceWorker.getRegistration())).toBeUndefined()
  })
}
