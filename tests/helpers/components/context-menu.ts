import { ContextMenuPortal } from 'reka-ui'
import { defineComponent, h, ref, type PropType } from 'vue'

import { createCanvasContextSelection } from '@/app/editor/canvas/context-selection'
import type { EditorStore } from '@/app/editor/session'
import CanvasMenu from '@/components/canvas/CanvasMenu.vue'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'

import { pressMouse, settleFully } from '#tests/helpers/components/interact'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

/**
 * The canvas's right-click wiring, as `EditorCanvas` lays it out: a context-menu trigger over a
 * canvas element that selects what is under the press, and the canvas menu it opens. The renderer
 * `attachCanvas(store)` gave the document hits layers.
 */
const CanvasWithMenu = defineComponent({
  props: { store: { type: Object as PropType<EditorStore>, required: true } },
  setup(props) {
    const canvas = ref<HTMLCanvasElement | null>(null)
    const { selectAtContextPoint, contextTarget } = createCanvasContextSelection(
      canvas,
      props.store,
      () => props.store.renderer ?? null
    )
    return () =>
      h(AppContextMenuRoot, { modal: false }, () => [
        h(
          AppContextMenuTrigger,
          { asChild: true, onContextmenuCapture: selectAtContextPoint },
          () => h('canvas', { ref: canvas })
        ),
        h(ContextMenuPortal, () => h(CanvasMenu, { target: contextTarget.value }))
      ])
  }
})

export interface CanvasMenuHarness {
  panel: MountedComponent
  /** Right-clicks the canvas at its pixels `x`, `y` (the canvas has no offset) and waits for the menu. */
  rightClick(x: number, y: number): Promise<void>
  /** The open menu, or null. */
  menu(): HTMLElement | null
  /** The open menu's item by test ID. */
  item(testId: string): HTMLElement | null
  /** Clicks the item `testId` as a mouse does. */
  choose(testId: string): Promise<void>
  /** Closes the menu with Escape. */
  close(): Promise<void>
}

/** Mounts the canvas and its menu over `store`. */
export async function mountCanvasMenu(store: EditorStore): Promise<CanvasMenuHarness> {
  const panel = await mountInStore(CanvasWithMenu, { store }, store)
  const canvas = panel.root.querySelector('canvas')
  if (!canvas) throw new Error('The canvas did not mount')
  const menu = () => document.querySelector<HTMLElement>('[role=menu]')
  const item = (testId: string) =>
    document.querySelector<HTMLElement>(`[data-test-id=${JSON.stringify(testId)}]`)
  return {
    panel,
    menu,
    item,
    async rightClick(x, y) {
      canvas.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: x,
          clientY: y
        })
      )
      await settleFully(panel)
    },
    async choose(testId) {
      // The menu opens on a timer, which a busy machine delays past the settle that follows the click.
      const deadline = Date.now() + 15_000
      while (!item(testId) && Date.now() < deadline) await settleFully(panel)
      const target = item(testId)
      if (!target) throw new Error(`No menu item "${testId}"`)
      pressMouse(target)
      await settleFully(panel)
    },
    async close() {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })
      )
      await settleFully(panel)
    }
  }
}
