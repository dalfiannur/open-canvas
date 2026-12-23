import type { Page } from '@playwright/test'

import type * as GradientScene from '#tests/helpers/canvas/gradient/scene'
import { pageScene, showScene } from '#tests/helpers/canvas/page-scene'

type GradientType = Parameters<typeof GradientScene.createGradientScene>[2]

/** Builds a gradient scene and shows its handles. */
export function gradientDriver(page: () => Page) {
  const scenes = pageScene<typeof GradientScene>(page, '/tests/helpers/canvas/gradient/scene.ts')
  return {
    /** The gradient rectangle, selected, at 200% with its top-left 100 px into the canvas. */
    show(type: GradientType) {
      return showScene(page(), () => scenes.build('createGradientScene', type))
    },

    /** Shows the handles without the picker, as when its fill picker is open. */
    edit(nodeId: string) {
      return page().evaluate((nodeId) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Open Canvas store not initialized')
        store.state.gradientEdit = { nodeId, paint: 'fills', index: 0, stop: 1 }
        store.requestRender()
      }, nodeId)
    }
  }
}
