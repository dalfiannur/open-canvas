import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import {
  createSwitch,
  island,
  setSwitchBehaviour,
  startPreview
} from '#tests/helpers/components/behaviour/behaviours'

const editor = useEditorSetupWithClear('/?test&no-rulers')

/** The transition a layer of the island plays, as its inline style declares it. */
function layerTransition(islandId: string, path: string) {
  return island(editor.page, islandId)
    .locator(`[data-layer="${path}"]`)
    .evaluate((element: HTMLElement) => ({
      duration: element.style.transitionDuration,
      easing: element.style.transitionTimingFunction
    }))
}

// The page's `data-motion` is watched by the window, which only a real page gives its observer.
test('with motion turned off, preview changes state at once', async () => {
  const ids = await createSwitch(editor.page)
  await editor.canvas.waitForRender()
  await setSwitchBehaviour(editor.page, ids.setId, {
    transition: { duration: 0.15, easing: { easing: 'LINEAR' } }
  })

  await startPreview(editor.page)
  await expect
    .poll(() => layerTransition(ids.instanceId, 'Knob'))
    .toEqual({ duration: '150ms', easing: 'linear' })

  await editor.page.evaluate(() => (document.documentElement.dataset.motion = 'off'))
  await expect
    .poll(() => layerTransition(ids.instanceId, 'Knob'))
    .toEqual({ duration: '', easing: '' })
  await editor.page.evaluate(() => delete document.documentElement.dataset.motion)
})
