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
  layerHeader,
  optionMatching,
  optionTexts
} from '#tests/helpers/components/query'

// Figma desktop 126: a text layer's content binds to a text or number variable, a number shown as
// text; a component's text layer also lists the component's text properties. Detaching keeps the
// text the variable last gave.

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

async function select(panel: MountedComponent, id: string) {
  panel.store.select([id])
  await panel.settle()
}

async function click(panel: MountedComponent, target: HTMLElement) {
  target.click()
  await wait(20)
  await panel.settle()
}

test('a plain text layer shows a number variable as its text', async () => {
  const { panel, scene } = await mountScene()
  const { store } = panel
  await select(panel, scene.plainText)
  await click(panel, button(layerHeader(panel.root, 'Note'), 'Apply variable to text content'))
  const picker = expectDefined(dialogNamed('Apply variable'), 'variable picker')
  const texts = optionTexts(picker)
  expect(texts).toHaveLength(2)
  expect(texts[0]).toMatch(/state\s*yes/)
  expect(texts[1]).toMatch(/size\s*4/)
  await click(panel, optionMatching(picker, /size/))

  const bound = () => expectDefined(groupNamed(panel.root, 'Content'), 'bound content')
  expect(bound().textContent).toMatch(/size\s*4/)
  expect(layerBinding(store, scene.plainText, 'TEXT')).toMatchObject({
    text: '4',
    variable: scene.size
  })
  store.updateVariableValue(scene.size, scene.mode, 42.5)
  await panel.settle()
  expect(layerBinding(store, scene.plainText, 'TEXT').text).toBe('42.50')

  await click(panel, button(bound(), 'Detach variable'))
  expect(layerBinding(store, scene.plainText, 'TEXT')).toMatchObject({
    text: '42.50',
    variable: undefined
  })
})

test('a component text layer picks a text property or a variable, one at a time', async () => {
  const { panel, scene } = await mountScene()
  const { store } = panel
  await select(panel, scene.componentText)
  const apply = () => button(layerHeader(panel.root, 'Caption'), 'Apply variable/property')
  const picker = () => expectDefined(dialogNamed('Apply variable/property'), 'picker')

  await click(panel, apply())
  await click(panel, button(picker(), 'Create property…'))
  const { property } = layerBinding(store, scene.componentText, 'TEXT')
  expect(property).toBeDefined()

  await click(panel, apply())
  expect(groupNamed(picker(), 'Properties in Button')).toBeDefined()
  await click(panel, optionMatching(picker(), /state/))
  expect(layerBinding(store, scene.componentText, 'TEXT')).toMatchObject({
    text: 'yes',
    variable: scene.state,
    property: undefined
  })

  store.undo.undo()
  await panel.settle()
  expect(layerBinding(store, scene.componentText, 'TEXT')).toMatchObject({
    variable: undefined,
    property
  })
})
