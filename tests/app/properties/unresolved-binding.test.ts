import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, dialogNamed, optionMatching, section } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

async function click(panel: MountedComponent, target: HTMLElement) {
  target.click()
  await wait(20)
  await panel.settle()
}

const pills = (root: ParentNode) => root.querySelectorAll<HTMLElement>('[data-slot="pill"]')

test('unresolved number binding remains recoverable', async () => {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const id = store.createShape('TEXT', 100, 100, 240, 80)
  store.updateNode(id, {
    text: 'Unavailable variable',
    fontSize: 24,
    letterSpacing: { value: 2, unit: 'PIXELS' }
  })
  const collection = store.graph.createCollection('Typography')
  const variable = store.graph.createVariable('Tracking/Missing alias', 'FLOAT', collection.id, 2)
  store.graph.createVariable('Tracking/Replacement', 'FLOAT', collection.id, 6)
  store.bindVariable(id, 'letterSpacing', variable.id)
  store.updateVariableValue(variable.id, collection.defaultModeId, { aliasId: 'missing' })
  const color = store.graph.createVariable('Paint/Unavailable', 'COLOR', collection.id, {
    r: 1,
    g: 0,
    b: 0,
    a: 1
  })
  store.graph.createVariable('Paint/Replacement', 'COLOR', collection.id, {
    r: 0,
    g: 1,
    b: 0,
    a: 1
  })
  store.updateNode(id, {
    strokes: [
      {
        type: 'SOLID',
        color: { r: 0, g: 0, b: 0, a: 1 },
        weight: 1,
        opacity: 1,
        visible: true,
        align: 'CENTER'
      }
    ]
  })
  store.bindVariable(id, 'fills/0/color', color.id)
  store.bindVariable(id, 'strokes/0/color', color.id)
  store.updateVariableValue(color.id, collection.defaultModeId, { aliasId: 'missing-color' })
  store.select([id])
  await panel.settle()

  const typography = section(panel.root, 'Typography')
  const field = () =>
    expectDefined(
      typography.querySelector<HTMLElement>('[data-property="letterSpacing"]'),
      'letter spacing'
    )
  const unresolved = (root: ParentNode) =>
    expectDefined(pills(root)[0], 'binding pill').hasAttribute('data-unresolved')

  expect(unresolved(field())).toBe(true)
  expect(field().textContent).toContain('Tracking/Missing alias')

  for (const name of ['Fill', 'Stroke']) {
    const paint = () => section(panel.root, name)
    expect(paint().querySelector('[data-slot="pill"][data-unresolved]')).not.toBeNull()
    expect(paint().querySelector('[data-property="opacity"]')?.textContent).toContain('100')
    await click(panel, button(paint(), 'Apply variable'))
    await click(
      panel,
      button(expectDefined(dialogNamed('Apply variable'), 'picker'), 'Detach variable')
    )
    expect(pills(paint())).toHaveLength(0)
    store.undo.undo()
    await panel.settle()
    expect(unresolved(paint())).toBe(true)
    await click(panel, button(paint(), 'Apply variable'))
    await click(
      panel,
      optionMatching(expectDefined(dialogNamed('Apply variable'), 'picker'), /Paint\/Replacement/)
    )
    // A closed picker stays in the page while it animates out; the next field's must be the only one.
    expect(dialogNamed('Apply variable')).toBeUndefined()
    expect(paint().textContent).toContain('Paint/Replacement')
    expect(unresolved(paint())).toBe(false)
  }

  await click(panel, button(field(), 'Apply variable'))
  await click(
    panel,
    button(expectDefined(dialogNamed('Apply variable'), 'picker'), 'Detach variable')
  )
  expect(pills(field())).toHaveLength(0)
  store.undo.undo()
  await panel.settle()
  expect(unresolved(field())).toBe(true)
  await click(panel, button(field(), 'Apply variable'))
  await click(
    panel,
    optionMatching(expectDefined(dialogNamed('Apply variable'), 'picker'), /Tracking\/Replacement/)
  )
  // A resolved number shows its value, so the unresolved pill is gone.
  expect(field().hasAttribute('data-bound')).toBe(true)
  expect(field().textContent).toContain('6')
  expect(pills(field())).toHaveLength(0)
})
