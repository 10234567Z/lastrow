import { createCanvas, loadImage } from '@napi-rs/canvas'
import { expect, test, type Page } from '@playwright/test'
import jsQR from 'jsqr'

const button = (tab: Page, name: string) => tab.getByRole('button', { name, exact: true })

// Observe the real data channel on each device. Keep the pairing secret out of reports.
async function observeMessages(tab: Page) {
  await tab.addInitScript(() => {
    const messages: string[] = []
    const send = RTCDataChannel.prototype.send
    RTCDataChannel.prototype.send = function (this: RTCDataChannel, data: unknown) {
      Reflect.apply(send, this, [data])
      if (typeof data !== 'string') messages.push('binary')
      else messages.push(/^[0-9a-f]{32}$/.test(data) ? 'pairing token' : data)
    }
    Object.defineProperty(window, 'sentMessages', { value: messages })
  })
  return () => tab.evaluate(() => Reflect.get(window, 'sentMessages') as string[])
}

// Opt in because this uses PeerJS signaling, Cloudflare STUN and real WebRTC.
if (process.env.LASTROW_E2E_PHONE === '1') {
  test('a separate mobile browser pairs from the QR code and controls the live lesson', async ({ page, browser }) => {
    test.setTimeout(80_000)
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    try {
      const projectorSent = await observeMessages(page)
      const phoneSent = await observeMessages(phone)
      await page.goto('./')
      await page.getByLabel('Choose PDF file').setInputFiles('docs/shortest-paths.pdf')
      await button(page, 'Pair phone').click()

      const qr = page.getByRole('img', { name: 'Scan to pair a phone' })
      const image = await loadImage(await qr.screenshot({ timeout: 25_000 }))
      const context = createCanvas(image.width, image.height).getContext('2d')
      context.drawImage(image, 0, 0)
      const pixels = context.getImageData(0, 0, image.width, image.height)
      const url = jsQR(pixels.data, pixels.width, pixels.height)?.data
      if (!url?.startsWith(`${page.url()}#remote=`)) throw new Error('Expected a QR link to this installation')
      await phone.goto(url)
      await expect(button(page, 'Phone connected')).toBeVisible({ timeout: 25_000 })
      await expect(phone).toHaveURL(page.url())
      await button(phone, '4').tap()
      await expect(page.getByRole('button', { name: /Reading size.*Line 4/ })).toBeVisible()
      await expect(button(page, 'Preview close-up 1')).toBeVisible()
      await button(phone, 'Present').tap()
      const status = page.getByRole('main', { name: 'Presentation' }).getByRole('status').filter({ hasText: /^Slide / })
      await expect(status).toHaveText('Slide 1 of 2, full slide')
      await button(phone, 'Next').tap()
      await expect(status).toHaveText('Slide 1 of 2, close-up 1 of 1')
      await expect(page.locator('[data-page="1"] .paint-detail canvas')).toBeVisible()
      await button(phone, 'Next').tap()
      await expect(status).toHaveText('Slide 2 of 2, full slide')
      await expect(page.locator('[data-page="2"] .paint-base canvas')).toBeVisible()
      await button(phone, 'Next').tap()
      await expect(status).toHaveText('Slide 2 of 2, close-up 1 of 1')
      await expect(page.locator('[data-page="2"] .paint-detail canvas')).toBeVisible()
      await button(phone, 'Full slide').tap()
      await expect(status).toHaveText('Slide 2 of 2, full slide')
      await expect(page.locator('.paint-detail canvas')).toHaveCount(0)
      await button(phone, 'End presentation').tap()
      await expect(button(phone, 'Present')).toBeVisible()
      await button(phone, 'Disconnect').tap()
      await expect(phone.getByRole('heading', { name: 'Phone disconnected' })).toBeVisible()
      await expect(button(page, 'Pair phone')).toBeVisible()
      expect(await projectorSent()).toEqual(['calibrate', 'review', 'present', 'review'])
      expect(await phoneSent()).toEqual(['pairing token', 'size:3', 'present', 'next', 'next', 'next', 'overview', 'exit'])
    } finally {
      await phone.close()
    }
  })
}
