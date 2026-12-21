import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { Effect } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { chooseOption } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const SHADOW = {
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offset: { x: 0, y: 4 },
  radius: 4,
  spread: 0,
  visible: true
} satisfies Effect

test('a layer’s Shader effects are rows of their own, after its other effects', async () => {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const card = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    name: 'Card',
    width: 120,
    height: 80,
    effects: [SHADOW, { ...SHADOW }, { ...SHADOW }]
  })
  store.select([card.id])
  await panel.settle()
  const effects = () => section(panel.root, 'Effects')
  const shaders = () => effects().querySelector<HTMLElement>('[data-test-id="shader-effect-rows"]')
  const types = () => store.graph.getNode(card.id)?.effects.map((effect) => effect.type)
  expect(shaders()).toBeNull()

  // Each row switched to Shader moves under the Shader effects heading as a row of its own.
  for (const remaining of [2, 1]) {
    const first = expectDefined(
      effects().querySelector<HTMLElement>('[data-property="effect-type"]'),
      'effect type menu'
    )
    await chooseOption(panel, first, 'Shader')
    expect(effects().querySelectorAll('[data-property="effect-type"]')).toHaveLength(remaining)
  }
  expect(shaders()?.querySelectorAll('[data-shader-effect]')).toHaveLength(2)
  expect(types()).toEqual(['SHADER', 'SHADER', 'DROP_SHADOW'])

  const group = expectDefined(
    shaders()?.querySelector<HTMLElement>('[data-effect-group]'),
    'shader effect row'
  )
  button(group, 'Remove effect').click()
  await panel.settle()
  expect(shaders()?.querySelectorAll('[data-shader-effect]')).toHaveLength(1)
  expect(types()).toEqual(['SHADER', 'DROP_SHADOW'])
})
