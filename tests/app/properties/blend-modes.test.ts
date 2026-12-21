import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'
import DesignPanel from '@/components/DesignPanel.vue'

import { chooseOption } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, comboboxNamed, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** The Design panel over two rectangles with a fill, an effect, and the styles they came from. */
async function panelWithBlendNodes() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const props = {
    fills: [
      {
        type: 'SOLID' as const,
        color: { r: 0.85, g: 0.2, b: 0.15, a: 1 },
        opacity: 1,
        visible: true,
        blendMode: 'NORMAL' as const
      }
    ],
    effects: [
      {
        type: 'DROP_SHADOW' as const,
        color: { r: 0, g: 0, b: 0, a: 0.25 },
        offset: { x: 0, y: 4 },
        radius: 8,
        spread: 0,
        visible: true,
        blendMode: 'NORMAL' as const
      }
    ],
    fillStyleId: '1:10',
    effectStyleId: '1:11',
    width: 160,
    height: 100
  }
  const first = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    ...structuredClone(props),
    name: 'Blend first',
    x: 160,
    y: 160
  })
  const second = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    ...structuredClone(props),
    name: 'Blend second',
    x: 360,
    y: 160
  })
  store.select([first.id])
  await panel.settle()
  return { panel, store, firstId: first.id, secondId: second.id }
}

async function chooseBlend(panel: MountedComponent, sectionName: string, option: string) {
  await chooseOption(panel, comboboxNamed(section(panel.root, sectionName), 'Blend mode'), option)
}

function nodeState(store: EditorStore, id: string) {
  const node = expectDefined(store.graph.getNode(id), 'node')
  return {
    fillBlend: node.fills[0]?.blendMode ?? 'NORMAL',
    effectBlend: node.effects[0]?.blendMode ?? 'NORMAL',
    fillStyleId: node.fillStyleId,
    effectStyleId: node.effectStyleId
  }
}

test('edits fill and effect blend modes with style detachment and undo', async () => {
  const { panel, store, firstId } = await panelWithBlendNodes()
  await chooseBlend(panel, 'Fill', 'Multiply')
  expect(nodeState(store, firstId)).toMatchObject({ fillBlend: 'MULTIPLY', fillStyleId: null })
  store.undo.undo()
  await panel.settle()
  expect(nodeState(store, firstId)).toMatchObject({ fillBlend: 'NORMAL', fillStyleId: '1:10' })

  button(section(panel.root, 'Effects'), 'Expand effect settings').click()
  await panel.settle()
  await chooseBlend(panel, 'Effects', 'Screen')
  expect(nodeState(store, firstId)).toMatchObject({ effectBlend: 'SCREEN', effectStyleId: null })
})

test('batches fill blend modes across a compatible selection', async () => {
  const { panel, store, firstId, secondId } = await panelWithBlendNodes()
  store.select([firstId, secondId])
  await panel.settle()
  await chooseBlend(panel, 'Fill', 'Overlay')
  expect(nodeState(store, firstId)).toMatchObject({ fillBlend: 'OVERLAY' })
  expect(nodeState(store, secondId)).toMatchObject({ fillBlend: 'OVERLAY' })

  store.undo.undo()
  await panel.settle()
  expect(nodeState(store, firstId)).toMatchObject({ fillBlend: 'NORMAL' })
  expect(nodeState(store, secondId)).toMatchObject({ fillBlend: 'NORMAL' })
})
