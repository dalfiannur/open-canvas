import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'

import {
  addBehaviour,
  bindValue,
  behaviourSection
} from '#tests/helpers/components/behaviour/panel'
import { enterNumberField } from '#tests/helpers/components/interact'
import { byText, island, layer, startPreview } from '#tests/helpers/components/island/islands'
import { createSwitch } from '#tests/helpers/components/island/scenes'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, spinbutton } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let preview: MountedComponent | undefined
afterEach(() => {
  preview?.unmount()
  preview = undefined
})

/** The transition a layer of the island plays, as its inline style declares it. */
function layerTransition(root: ParentNode, path: string) {
  const { style } = expectDefined(layer(root, path), path)
  return { duration: style.transitionDuration, easing: style.transitionTimingFunction }
}

test('a transition added in the Behaviour section eases the switch’s states in preview', async () => {
  const store = createEditorStore()
  const ids = createSwitch(store)
  const panel = await mountInStore(DesignPanel, {}, store)
  await addBehaviour(panel, /Switch/)
  await bindValue(panel, 'Checked', 'State')
  expect(byText(behaviourSection(panel), 'Ready')).toBeDefined()
  const section = behaviourSection(panel)
  const duration = () => section.querySelector('[data-test-id="behaviour-transition-duration"]')
  button(section, 'Animate state changes').click()
  await panel.settle()
  expect(duration()?.textContent).toContain('300')
  await enterNumberField(panel, spinbutton(section, 'Duration'), '250')
  expect(duration()?.textContent).toContain('250')
  panel.unmount()

  preview = await startPreview(store)
  expect(layerTransition(island(preview, ids.instanceId), 'Knob')).toEqual({
    duration: '250ms',
    easing: 'ease-out'
  })
})

test('a transition follows its variables in the mode the instance is in', async () => {
  const store = createEditorStore()
  const ids = createSwitch(store)
  const motion = store.graph.createCollection('Motion')
  const reduced = expectDefined(store.graph.createMode(motion.id, 'Reduced'), 'Reduced mode')
  const fast = store.graph.createVariable('Duration/Fast', 'TIMING', motion.id, 0.15)
  fast.valuesByMode[reduced] = 0
  store.setBehaviour(ids.setId, {
    kind: 'switch',
    booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } },
    texts: {},
    numbers: {},
    parts: {},
    transition: { duration: 0.15, easing: { easing: 'LINEAR' }, durationVariableId: fast.id }
  })

  const running = await startPreview(store)
  preview = running
  const knob = () => layerTransition(island(running, ids.instanceId), 'Knob')
  expect(knob()).toEqual({ duration: '150ms', easing: 'linear' })

  store.graph.updateNode(ids.instanceId, { variableModes: { [motion.id]: reduced } })
  store.state.sceneVersion++
  await running.settle()
  expect(knob()).toMatchObject({ duration: '0ms' })
})
