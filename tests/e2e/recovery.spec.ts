import { expect, test, openContext } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { loadSceneFonts } from '#tests/helpers/canvas/page-scene'
import { specDriver } from '#tests/helpers/canvas/spec-driver'
import { recoveryCards } from '#tests/helpers/recovery/page'

test('a recovered spec draws its blocks at the sizes they had, though its fonts load slowly', async ({
  browser,
  baseURL
}) => {
  const context = await openContext(browser, { baseURL })
  const page = await context.newPage()
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const spec = specDriver(() => page)
  await spec.add(
    '# Checkout\n\nPay the **total** now, *please*.\n\n> Prices from billing.\n\n- [ ] Ship\n- [x] Pay\n\n```ts\nconst x = 1\n```\n',
    0,
    0
  )
  // Text lays out once its fonts load, so the sizes to compare are the ones it settles at: every
  // face loaded, then ready on the canvas, and the sizes the same twice running.
  const textIds = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    return [...store.graph.getAllNodes()]
      .filter((node) => node.type === 'TEXT')
      .map((node) => node.id)
  })
  await loadSceneFonts(page, textIds)
  let saved: Awaited<ReturnType<typeof spec.blockSizes>> = null
  await expect
    .poll(async () => {
      const previous = saved
      saved = (await spec.fontsReady()) ? await spec.blockSizes() : null
      return saved !== null && JSON.stringify(saved) === JSON.stringify(previous)
    })
    .toBe(true)
  await page.evaluate(() => window.openPencil?.getStore?.().persistRecoveryNow())

  page.once('dialog', (dialog) => dialog.accept())
  await page.goto('/?recent-files')
  const kept = recoveryCards(page)
  await expect(kept).toHaveCount(1, { timeout: 30_000 })
  // Every font the copy asks for waits until it has opened again, as on a slow connection; Home's
  // own fonts have loaded by now.
  let fontsHeld = true
  const heldFonts: (() => Promise<void>)[] = []
  await context.route(/\.(ttf|woff2?|otf)(\?|$)/, async (route) => {
    if (fontsHeld) heldFonts.push(() => route.continue())
    else await route.continue()
  })
  await kept.locator('[data-slot="trigger"]').click()
  // The copy has opened, and its text is waiting for a face.
  await expect.poll(() => spec.blockSizes()).not.toBeNull()
  await expect.poll(() => heldFonts.length).toBeGreaterThan(0)
  fontsHeld = false
  await Promise.all(heldFonts.splice(0).map((release) => release()))
  await expect.poll(() => spec.blockSizes(), { timeout: 30_000 }).toEqual(saved)

  await context.close()
})
