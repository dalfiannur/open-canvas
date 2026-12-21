import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'
import { LayerTreeRoot } from '@open-pencil/vue/primitives/LayerTree'

import { createEditorStore } from '@/app/editor/session/create'
import LayerTreeStickyRow from '@/components/LayerTree/LayerTreeStickyRow.vue'

import {
  clickLayer,
  dblclickLayer,
  settleLayers,
  stickyRow
} from '#tests/helpers/components/layers'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'

// What the pinned row does on its own. The list pins a row from `useScroll`, which VueUse binds to
// the page's window when it loads (none in a unit test), so the pin is mounted here at a scroll
// offset, over the real tree. Scrolling the list, and what it does around the pin, stay in e2e.

beforeAll(installDom)
afterAll(uninstallDom)

let panel: MountedComponent | undefined
afterEach(() => {
  panel?.unmount()
  panel = undefined
})

const CHROME = {
  draggingId: null,
  instruction: null,
  instructionTargetId: null,
  focused: false,
  indent: 16
}

/** The height of a row at the default interface size. */
const ROW_HEIGHT = 24

interface RenameRequest {
  id: string
  name: string
  index: number
}

/** The pinned row of a frame with 60 children, expanded, with the list scrolled to `scrollTop`. */
async function pinnedFrame(scrollTop = 600) {
  const store = createEditorStore()
  const renames: RenameRequest[] = []
  const Pin = defineComponent({
    setup() {
      return () =>
        h(LayerTreeRoot, null, {
          default: () =>
            h(LayerTreeStickyRow, {
              scrollTop,
              chrome: CHROME,
              onRenameStart: (id: string, name: string, index: number) =>
                renames.push({ id, name, index })
            })
        })
    }
  })
  const mounted = await mountInStore(Pin, {}, store)
  panel = mounted
  const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
    name: 'Pinned frame',
    width: 400,
    height: 400
  })
  const children = Array.from(
    { length: 60 },
    (_, i) =>
      store.graph.createNode('RECTANGLE', frame.id, { name: `Child ${i + 1}`, x: i, y: i }).id
  )
  // A layer in front of the frame, so its row is not the first.
  store.graph.createNode('RECTANGLE', store.state.currentPageId, { name: 'In front' })
  // Selecting a child expands the frame in the layers panel.
  store.select([children[0]])
  await settleLayers(mounted)
  return { panel: mounted, store, frame: frame.id, renames }
}

const rowOf = (pinned: HTMLElement) =>
  expectDefined(pinned.querySelector('[data-slot="row"]'), 'pinned row content')

test('pins the expanded top-level frame once its children scroll beneath it', async () => {
  const { panel: mounted, frame } = await pinnedFrame()
  const pinned = expectDefined(stickyRow(mounted.root), 'pinned row')

  expect(pinned.textContent).toContain('Pinned frame')
  expect(pinned.getAttribute('data-node-id')).toBe(frame)
})

test('pins nothing before the list scrolls or while the frame row is in view', async () => {
  for (const scrollTop of [0, ROW_HEIGHT]) {
    const { panel: mounted } = await pinnedFrame(scrollTop)
    expect(stickyRow(mounted.root)).toBeUndefined()
    mounted.unmount()
    panel = undefined
  }
})

test('clicking the pinned frame row selects it', async () => {
  const { panel: mounted, store, frame } = await pinnedFrame()
  const pinned = expectDefined(stickyRow(mounted.root), 'pinned row')
  // A child was selected to open the frame, so the frame is not selected yet.
  expect(rowOf(pinned).getAttribute('data-selected')).toBeNull()

  await clickLayer(mounted, rowOf(pinned))

  expect([...store.state.selectedIds]).toEqual([frame])
  expect(rowOf(pinned).getAttribute('data-selected')).toBe('true')
})

test('double-clicking the pinned frame row asks to rename it on its own row', async () => {
  const { panel: mounted, renames, frame } = await pinnedFrame()
  const pinned = expectDefined(stickyRow(mounted.root), 'pinned row')

  await dblclickLayer(mounted, rowOf(pinned))

  // The list scrolls back to the frame's row, the second, before the rename starts there.
  expect(renames).toEqual([{ id: frame, name: 'Pinned frame', index: 1 }])
})
