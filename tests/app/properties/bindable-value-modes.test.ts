import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import * as v from 'valibot'

import { expectDefined } from '@open-pencil/test-support/assert'

import ModeEdit from '#vue/primitives/BindableValue/examples/ModeEdit.vue'

import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const modeValuesSchema = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.number()))

async function mountModes() {
  const panel = await mountInStore(ModeEdit)
  mounted = panel
  const output = (label: string) =>
    expectDefined(panel.root.querySelector(`output[aria-label="${label}"]`), label)
  return {
    // A press, then the patch Vue makes of what it changed.
    async press(name: string) {
      button(panel.root, name).click()
      await panel.settle()
    },
    state: () => output('Binding state').textContent,
    identity: () => output('Binding identity').textContent,
    raw: () => output('Mode values').textContent,
    values: () => v.parse(modeValuesSchema, output('Mode values').textContent)
  }
}

const sorted = (values: Record<string, number>) => Object.values(values).sort((a, b) => a - b)

test('missing definitions retain identity and remain explicitly detachable', async () => {
  const modes = await mountModes()
  const identity = modes.identity()
  expect(identity).not.toBe('')
  expect(modes.state()).toBe('bound')

  await modes.press('Remove variable definition')
  expect(modes.state()).toBe('unresolved')
  expect(modes.identity()).toBe(identity)

  // With no definition there is nothing to edit: the edit does not take, and nothing is written.
  await modes.press('Begin edit')
  await modes.press('Set 12')
  expect(modes.state()).toBe('unresolved')
  expect(modes.raw()).toBe('null')

  await modes.press('Detach')
  expect(modes.state()).toBe('unbound')
})

test.each(['Cancel', 'Commit'])(
  'captured variable modes survive target changes: %s',
  async (outcome) => {
    const modes = await mountModes()
    const before = modes.values()

    await modes.press('Begin edit')
    await modes.press('Set 12')
    expect(sorted(modes.values())).toEqual([12, 12, 40])

    // The selection moves to a layer in another mode; the edit keeps writing the modes it began with.
    await modes.press('Change selection and mode')
    await modes.press('Set 20')
    expect(sorted(modes.values())).toEqual([20, 20, 40])

    await modes.press(outcome)
    // A commit keeps the edit; a cancel puts every captured mode back.
    if (outcome === 'Commit') {
      expect(sorted(modes.values())).toEqual([20, 20, 40])
      await modes.press('Undo')
    }
    expect(modes.values()).toEqual(before)
  }
)
