import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { buildBoundFieldScene, layerBinding } from '#tests/helpers/components/bound-fields'
import { wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import {
  button,
  dialogNamed,
  groupNamed,
  optionMatching,
  optionTexts,
  section
} from '#tests/helpers/components/query'

// Figma desktop 126: right-clicking the Appearance eye binds visibility to a boolean or text
// variable; a component layer's own button also lists its boolean properties. While a variable
// decides visibility the eye is disabled, and detaching keeps the visibility it last gave.

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

async function mountScene() {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const scene = buildBoundFieldScene(panel.store)
  await panel.settle()
  return { panel, scene }
}

const appearance = (panel: MountedComponent) => section(panel.root, 'Appearance')

async function click(panel: MountedComponent, target: HTMLElement) {
  target.click()
  await wait(20)
  await panel.settle()
}

test('right-clicking the eye binds visibility to a text variable that decides it', async () => {
  const { panel, scene } = await mountScene()
  const { store } = panel
  const eye = () => button(appearance(panel), 'Toggle visibility')
  expect(
    [...appearance(panel).querySelectorAll('button')].some(
      (element) => element.getAttribute('aria-label') === 'Apply variable/property'
    )
  ).toBe(false)

  eye().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  await wait(20)
  await panel.settle()
  const picker = expectDefined(dialogNamed('Apply variable'), 'variable picker')
  const texts = optionTexts(picker)
  expect(texts).toHaveLength(2)
  expect(texts[0]).toMatch(/show-icon\s*true/)
  expect(texts[1]).toMatch(/state\s*yes/)
  await click(panel, optionMatching(picker, /state/))

  const bound = () => expectDefined(groupNamed(appearance(panel), 'Visibility'), 'bound visibility')
  expect(eye().disabled).toBe(true)
  expect(bound().textContent).toMatch(/state\s*yes/)
  for (const [text, visible] of [
    ['no', false],
    ['On', true],
    ['', false]
  ] as const) {
    store.updateVariableValue(scene.state, scene.mode, text)
    await panel.settle()
    expect(layerBinding(store, scene.plain, 'VISIBLE')).toMatchObject({
      visible,
      variable: scene.state
    })
  }

  await click(panel, button(bound(), 'Detach variable'))
  expect(layerBinding(store, scene.plain, 'VISIBLE')).toMatchObject({
    visible: false,
    variable: undefined,
    property: undefined
  })
  expect(eye().disabled).toBe(false)
})

test('a component layer picks a property or a variable, one at a time', async () => {
  const { panel, scene } = await mountScene()
  const { store } = panel
  store.select([scene.componentLayer])
  await panel.settle()
  const apply = () => button(appearance(panel), 'Apply variable/property')
  const picker = () => expectDefined(dialogNamed('Apply variable/property'), 'picker')

  await click(panel, apply())
  await click(panel, optionMatching(picker(), /show-icon/))
  expect(layerBinding(store, scene.componentLayer, 'VISIBLE').variable).toBe(scene.flag)

  await click(panel, apply())
  await click(panel, button(picker(), 'Create property…'))
  const { property, variable } = layerBinding(store, scene.componentLayer, 'VISIBLE')
  expect(property).toBeDefined()
  expect(variable).toBeUndefined()

  await click(panel, apply())
  expect(groupNamed(picker(), 'Properties in Button')).toBeDefined()
  await click(panel, optionMatching(picker(), /show-icon/))
  expect(layerBinding(store, scene.componentLayer, 'VISIBLE')).toMatchObject({
    variable: scene.flag,
    property: undefined
  })

  store.undo.undo()
  await panel.settle()
  expect(layerBinding(store, scene.componentLayer, 'VISIBLE')).toMatchObject({
    variable: undefined,
    property
  })
})
