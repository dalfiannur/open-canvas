import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'

import { openNumberField, pressKey, typeIntoInput } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { propertyField } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let panel: MountedComponent | undefined
afterEach(() => {
  panel?.unmount()
  panel = undefined
})

/** The Design panel over a frame holding text, the frame selected, as the tiled preview specs begin. */
async function selectedFrame() {
  const store = createEditorStore()
  const frame = store.createShape('FRAME', 40, 40, 240, 120)
  store.graph.createNode('TEXT', frame, {
    name: 'Preview text',
    x: 20,
    y: 30,
    width: 160,
    height: 40,
    text: 'Prepared text',
    fontFamily: 'Inter',
    fontSize: 20
  })
  store.select([frame])
  panel = await mountInStore(DesignPanel, {}, store)
  return { store, frame }
}

const valueNow = (root: ParentNode, property: string) =>
  Number(propertyField(root, property).getAttribute('aria-valuenow'))

/** Presses on a field and drags it right by `dx` in four moves, as a mouse does; `up` releases. */
function scrub(field: HTMLElement, dx: number) {
  const init = { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0 }
  Object.assign(field, { setPointerCapture: () => undefined })
  field.dispatchEvent(new PointerEvent('pointerdown', { ...init, clientX: 100 }))
  for (let step = 1; step <= 4; step++)
    field.dispatchEvent(
      new PointerEvent('pointermove', { ...init, clientX: 100 + (dx * step) / 4 })
    )
  return () => field.dispatchEvent(new PointerEvent('pointerup', { ...init, clientX: 100 + dx }))
}

test.each([
  ['x', 'X Axis'],
  ['width', 'Width']
] as const)(
  'tiled %s scrubbing commits and cancels without stale pixels',
  async (property, label) => {
    const { store, frame } = await selectedFrame()
    const mounted = expectDefined(panel)
    const field = propertyField(mounted.root, property)
    const before = valueNow(mounted.root, property)
    const version = store.state.sceneVersion

    const release = scrub(field, 24)
    await mounted.settle()
    // The field follows the pointer while the scene waits for the release: the canvas previews.
    expect(valueNow(mounted.root, property)).not.toBe(before)
    expect(store.state.sceneVersion).toBe(version)
    expect(store.isInteractiveEditing()).toBe(true)
    release()
    await mounted.settle()

    const committed = valueNow(mounted.root, property)
    expect(committed).not.toBe(before)
    expect(store.graph.getNode(frame)?.[property]).toBe(committed)
    expect(store.isInteractiveEditing()).toBe(false)

    // A value typed shows on the layer as it is typed, and Escape puts the committed one back.
    const input = await openNumberField(mounted, propertyField(mounted.root, property))
    expect(input.getAttribute('aria-label')).toBe(label)
    typeIntoInput(input, String(committed + 50))
    await mounted.settle()
    expect(store.graph.getNode(frame)?.[property]).toBe(committed + 50)
    pressKey(input, 'Escape')
    await mounted.settle()
    expect(valueNow(mounted.root, property)).toBe(committed)
    expect(store.graph.getNode(frame)?.[property]).toBe(committed)
    expect(store.isInteractiveEditing()).toBe(false)
  }
)
