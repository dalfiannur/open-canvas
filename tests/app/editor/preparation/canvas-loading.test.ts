import { afterAll, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h } from 'vue'

import { useEditorStore } from '@/app/editor/active-store'
import { createEditorStore } from '@/app/editor/session/create'
import { setAppTheme } from '@/app/shell/theme'
import PreparationOverlay from '@/components/preparation/canvas/PreparationOverlay.vue'

import { settleFully } from '#tests/helpers/components/interact'
import { byTestId } from '#tests/helpers/components/libraries'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

/** The overlay as the canvas shows it: while the store has a preparation, apart from a font retry. */
const Overlay = defineComponent({
  setup() {
    const store = useEditorStore()
    return () =>
      store.state.preparation && store.state.preparation.kind !== 'font-retry'
        ? h(PreparationOverlay, { preparation: store.state.preparation })
        : null
  }
})

test('shows staged and determinate document loading progress in the existing canvas overlay', async () => {
  const store = createEditorStore()
  const canvas = await mountInStore(Overlay, {}, store)
  try {
    const load = store.preparationController.begin({
      kind: 'document-open',
      phase: 'resolving-fonts',
      subject: 'example.fig'
    })
    load.update({
      phase: 'resolving-fonts',
      detail: 'Geist SemiBold',
      completed: 7,
      total: 12,
      unit: 'fonts'
    })
    await settleFully(canvas)

    const loader = byTestId('canvas-loading', canvas.root)
    expect(loader.getAttribute('role')).toBe('status')
    expect(loader.textContent).toContain('Resolving fonts')
    expect(loader.textContent).toContain('Geist SemiBold')
    expect(loader.textContent).toContain('7 of 12')
    expect(loader.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('58')
    for (const appearance of ['light', 'dark'] as const) {
      setAppTheme(appearance)
      await settleFully(canvas)
      const mark = loader.querySelector('img')
      expect(mark?.getAttribute('src')).toBe('/brand/app-icon.svg')
      expect(mark?.getAttribute('alt')).toBe('')
    }

    store.preparationController.dispose()
    await settleFully(canvas)
    expect(canvas.root.querySelector('[data-test-id="canvas-loading"]')).toBeNull()
  } finally {
    canvas.unmount()
  }
})
