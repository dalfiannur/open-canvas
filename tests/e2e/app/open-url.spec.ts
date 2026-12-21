import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { Page } from '@playwright/test'

import { FIXTURES } from '@open-pencil/test-support/paths'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { getPageChildren, getPageColor, getPageTexts } from '#tests/helpers/store'

const SITE = 'https://site.example.test'
/** Lets the app's own origin read the fake site, as a site that allows other sites does. */
const OPEN = { 'access-control-allow-origin': '*' }
// The dialog's validation, refusals and picture opens are in tests/app/document/open-url.test.ts.

async function openFromURL(page: Page, address: string) {
  await page.getByTestId('menubar-file').click()
  await page.getByRole('menuitem', { name: 'Open from URL…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Open from URL' })
  await dialog.getByRole('textbox', { name: 'Address' }).fill(address)
  await dialog.getByRole('button', { name: 'Open', exact: true }).click()
  return dialog
}

/** The notices on screen that report a failure. */
const failureNotices = (page: Page) => page.locator('[data-slot="toast"][data-tone="error"]')

test('a web page opens as layers with the stylesheet and pictures it links', async ({ page }) => {
  const png = await readFile(join(FIXTURES, 'absolute-constraint-figma.png'))
  const font = await readFile(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf'))
  await page.route(`${SITE}/**`, (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/') {
      return route.fulfill({
        headers: { ...OPEN, 'content-type': 'text/html' },
        body: '<link rel="stylesheet" href="/site.css"><div class="box"></div><div class="hero"></div><img src="img/photo.png"><img src="img/logo.svg" style="display:block;width:40px;height:20px"><p>Set in the site font</p>'
      })
    }
    if (pathname === '/site.css') {
      return route.fulfill({
        headers: { ...OPEN, 'content-type': 'text/css' },
        body: "@font-face { font-family: 'Site Sans'; src: url(fonts/site.ttf) format('truetype') } .box { width: 120px; height: 40px; background: #2563eb } .hero { width: 80px; height: 40px; background: url(img/photo.png) center / cover } p { font-family: 'Site Sans', sans-serif; margin: 0 } body { background: #f0f4f8 }"
      })
    }
    if (pathname === '/img/photo.png') {
      return route.fulfill({ headers: { ...OPEN, 'content-type': 'image/png' }, body: png })
    }
    if (pathname === '/fonts/site.ttf') {
      return route.fulfill({ headers: { ...OPEN, 'content-type': 'font/ttf' }, body: font })
    }
    if (pathname === '/img/logo.svg') {
      return route.fulfill({
        headers: { ...OPEN, 'content-type': 'image/svg+xml' },
        body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10" fill="#0969da"/></svg>'
      })
    }
    return route.fulfill({ status: 404, headers: OPEN })
  })
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const tabs = page.getByRole('tablist').filter({ has: page.getByTestId('tabbar-tab') })

  const dialog = await openFromURL(page, 'site.example.test')

  await expect(dialog).toHaveCount(0)
  await expect(tabs.getByRole('tab').last()).toContainText('site.example.test')
  // The page sits in a frame the size of the window it was laid out in.
  await expect
    .poll(async () => (await getPageChildren(page)).map(({ type, width }) => ({ type, width })))
    .toEqual([{ type: 'FRAME', width: 1440 }])
  await expect
    .poll(async () =>
      (await getPageChildren(page, { inFrame: true })).map(({ width, fillTypes, childIds }) => ({
        width,
        image: fillTypes.includes('IMAGE'),
        artwork: childIds.length > 0
      }))
    )
    .toEqual([
      { width: 120, image: false, artwork: false },
      // A CSS background picture fills its box as the page shows it.
      { width: 80, image: true, artwork: false },
      expect.objectContaining({ image: true }),
      // The SVG picture becomes the vector layers it draws, at the size the page shows it.
      { width: 40, image: false, artwork: true },
      // The paragraph, which holds only text, is a text layer of its own.
      expect.objectContaining({ image: false, artwork: false })
    ])
  // The page behind the layers is the site's own background.
  expect(await getPageColor(page)).toMatchObject({ r: 0xf0 / 255, g: 0xf4 / 255, b: 0xf8 / 255 })
  // Text in the page's own web font is set in it, loaded from the site.
  expect(await getPageTexts(page)).toContainEqual(
    expect.objectContaining({ text: 'Set in the site font', fontFamily: 'Site Sans' })
  )
})

test('a page opens in the window size the dialog chose', async ({ page }) => {
  await page.route(`${SITE}/**`, (route) =>
    route.fulfill({
      headers: { ...OPEN, 'content-type': 'text/html' },
      body: '<style>body { margin: 0 } main { height: 50px; background: #2563eb }</style><main></main>'
    })
  )
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()

  await page.getByTestId('menubar-file').click()
  await page.getByRole('menuitem', { name: 'Open from URL…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Open from URL' })
  await dialog.getByRole('button', { name: 'Mobile' }).click()
  await page.keyboard.press('Escape')
  await openFromURL(page, SITE)

  await expect
    .poll(async () => (await getPageChildren(page)).map(({ type, width }) => ({ type, width })))
    .toEqual([{ type: 'FRAME', width: 390 }])
})

test('the tab shows the page loading its files, and closing it cancels the open', async ({
  page
}) => {
  let releasePicture: () => void = () => undefined
  const released = new Promise<void>((resolve) => {
    releasePicture = resolve
  })
  let pictureRequested: () => void = () => undefined
  const requested = new Promise<void>((resolve) => {
    pictureRequested = resolve
  })
  let pictureAnswered: () => void = () => undefined
  const answered = new Promise<void>((resolve) => {
    pictureAnswered = resolve
  })
  await page.route(`${SITE}/**`, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/') {
      return route.fulfill({
        headers: { ...OPEN, 'content-type': 'text/html' },
        body: '<p>Slow page</p><img src="/slow.png">'
      })
    }
    // The picture holds the import open until the dialog has closed.
    pictureRequested()
    await released
    await route.fulfill({ status: 404, headers: OPEN })
    pictureAnswered()
  })
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()

  const dialog = await openFromURL(page, SITE)
  await requested
  // The page was read, so the dialog closed and its tab shows the open going on.
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.().state.preparation?.phase))
    .toBe('loading-files')
  const tab = page.getByTestId('tabbar-tab').filter({ hasText: 'site.example.test' })
  await expect(tab).toHaveCount(1)

  await page
    .getByTestId('tabbar-close')
    .and(page.getByLabel(/site\.example\.test/))
    .click()
  releasePicture()
  // Once the held picture is answered, a cancelled import that went on would finish or fail now.
  await answered
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve())
      })
  )

  // The import stopped with its tab, which is gone, and a cancelled open is no failure.
  await expect(tab).toHaveCount(0)
  expect(await getPageTexts(page)).not.toContainEqual(
    expect.objectContaining({ text: 'Slow page' })
  )
  await expect(failureNotices(page)).toHaveCount(0)
})
