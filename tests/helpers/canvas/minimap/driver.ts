import type { Page } from '@playwright/test'

import type * as MinimapScene from '#tests/helpers/canvas/minimap/scene'
import { pageScene, showView } from '#tests/helpers/canvas/page-scene'

/** Builds a row of screens for the minimap. */
export function minimapDriver(page: () => Page) {
  const scenes = pageScene<typeof MinimapScene>(page, '/tests/helpers/canvas/minimap/scene.ts')
  return {
    minimap: () => page().getByTestId('canvas-minimap'),

    /** Builds the row and shows its first screen at 100%. */
    async build() {
      await scenes.build('createScreenRow')
      await showView(page(), { zoom: 1, panX: 50, panY: 50 })
    }
  }
}
