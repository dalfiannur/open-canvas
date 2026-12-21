import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import type { ExportSetting } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import ExportSection from '@/components/properties/ExportSection.vue'

import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import {
  chooseOption,
  openPopup,
  pressKey,
  pressMouse,
  settleFully,
  typeIntoInput
} from '#tests/helpers/components/interact'
import { mountInStore, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'

// The preview draws the layer with CanvasKit, which is loaded before the page exists.
beforeAll(installCanvasDom)
afterAll(uninstallDom)

let panel: MountedComponent
beforeEach(async () => {
  panel = await mountInStore(ExportSection)
})
afterEach(() => panel.unmount())

/** Selects `count` rectangles, the first of each holding `settings` in turn, and lets the panel read them. */
async function selectRectangles(
  count: number,
  settings: ExportSetting[][] = []
): Promise<string[]> {
  const { store } = panel
  const ids = Array.from(
    { length: count },
    (_, index) =>
      store.graph.createNode('RECTANGLE', store.state.currentPageId, {
        name: `Export rect ${index + 1}`,
        x: 100 + index * 140,
        y: 100,
        width: 100,
        height: 100,
        exportSettings: settings[index] ?? []
      }).id
  )
  store.select(ids)
  await settleFully(panel)
  return ids
}

const exportSection = () => section(panel.root, 'Export')
const rows = () => [...panel.root.querySelectorAll<HTMLElement>('[data-property=exportSettings]')]
const exportButton = () => panel.root.querySelector<HTMLElement>('[data-test-id=export-button]')
const formatSelect = (row: HTMLElement) =>
  expectDefined(row.querySelector<HTMLElement>('[data-property=export-format]'), 'format select')
const scaleField = (row: HTMLElement) => row.querySelector<HTMLInputElement>('input')
const settingsOf = (ids: string[]) =>
  ids.map((id) => panel.store.graph.getNode(id)?.exportSettings ?? [])

async function addExport(): Promise<void> {
  pressMouse(button(exportSection(), 'Add export'))
  await settleFully(panel)
}

describe('the Export section', () => {
  test('a new selection starts with no export rows, button or preview', async () => {
    await selectRectangles(1)

    expect(rows()).toHaveLength(0)
    expect(exportButton()).toBeNull()
    expect(panel.root.querySelector('[data-test-id=export-preview-toggle]')).toBeNull()
  })

  test('Add export adds a PNG row, names the layer on the button, and Remove drops it', async () => {
    const [id] = await selectRectangles(1)

    await addExport()
    expect(rows()).toHaveLength(1)
    expect(settingsOf([expectDefined(id)])).toEqual([[{ scale: 1, format: 'png' }]])
    expect(exportButton()?.textContent).toContain('Export rect 1')

    await addExport()
    expect(rows()).toHaveLength(2)

    pressMouse(button(expectDefined(rows()[0]), 'Remove export'))
    await settleFully(panel)
    expect(rows()).toHaveLength(1)
    expect(settingsOf([expectDefined(id)])[0]).toHaveLength(1)
  })

  test('the format select offers every export format but FIG, and changes the row', async () => {
    const [id] = await selectRectangles(1, [[{ scale: 1, format: 'png' }]])
    const trigger = formatSelect(expectDefined(rows()[0]))
    await openPopup(panel, trigger)

    const labels = [...document.querySelectorAll('[role=option]')].map((option) =>
      option.textContent?.trim()
    )
    for (const label of ['PNG', 'JPG', 'WEBP', 'SVG', 'PDF', 'PPTX', 'draw.io'])
      expect(labels).toContain(label)
    expect(labels.some((label) => label?.includes('.fig'))).toBe(false)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settleFully(panel)

    await chooseOption(panel, trigger, 'JPG')
    expect(settingsOf([expectDefined(id)])).toEqual([[{ scale: 1, format: 'jpg' }]])
    expect(trigger.textContent?.trim()).toBe('JPG')
  })

  test('formats without a scale hide the scale field', async () => {
    await selectRectangles(1, [[{ scale: 1, format: 'png' }]])
    expect(scaleField(expectDefined(rows()[0]))).not.toBeNull()

    await chooseOption(panel, formatSelect(expectDefined(rows()[0])), 'SVG')
    expect(scaleField(expectDefined(rows()[0]))).toBeNull()
    expect(rows()).toHaveLength(1)
  })

  test('each row of several keeps its own format', async () => {
    const [id] = await selectRectangles(1, [
      [
        { scale: 1, format: 'png' },
        { scale: 1, format: 'svg' }
      ]
    ])

    await chooseOption(panel, formatSelect(expectDefined(rows()[0])), 'JPG')
    await chooseOption(panel, formatSelect(expectDefined(rows()[1])), 'PDF')

    expect(settingsOf([expectDefined(id)])).toEqual([
      [
        { scale: 1, format: 'jpg' },
        { scale: 1, format: 'pdf' }
      ]
    ])
  })

  test('adding and editing with several layers selected applies to all of them', async () => {
    const ids = await selectRectangles(2)

    await addExport()
    expect(exportButton()?.textContent).toContain('Export 2 layers')
    expect(settingsOf(ids)).toEqual([[{ scale: 1, format: 'png' }], [{ scale: 1, format: 'png' }]])

    const scale = expectDefined(scaleField(expectDefined(rows()[0])), 'scale field')
    scale.focus()
    typeIntoInput(scale, '2.5x')
    pressKey(scale, 'Enter')
    await settleFully(panel)

    expect(settingsOf(ids)).toEqual([
      [{ scale: 2.5, format: 'png' }],
      [{ scale: 2.5, format: 'png' }]
    ])
  })

  test('layers whose settings differ are marked mixed', async () => {
    await selectRectangles(2, [[{ scale: 1, format: 'png' }], [{ scale: 2, format: 'jpg' }]])

    expect(exportSection().textContent).toContain('Mixed')
  })

  test('undo reverts export setting edits', async () => {
    const ids = await selectRectangles(2)

    await addExport()
    expect(settingsOf(ids)).toEqual([[{ scale: 1, format: 'png' }], [{ scale: 1, format: 'png' }]])

    panel.store.undo.undo()
    await settleFully(panel)

    expect(settingsOf(ids)).toEqual([[], []])
    expect(rows()).toHaveLength(0)
  })

  test('the preview toggle shows the exported image', async () => {
    const [id] = await selectRectangles(1, [[{ scale: 1, format: 'png' }]])
    // A layer with no fill has no visual bounds, and exports to nothing.
    panel.store.graph.updateNode(expectDefined(id), {
      fills: [{ type: 'SOLID', color: { r: 0.2, g: 0.4, b: 0.8, a: 1 }, visible: true, opacity: 1 }]
    })
    await settleFully(panel)

    const toggle = expectDefined(
      panel.root.querySelector<HTMLElement>('[data-test-id=export-preview-toggle]'),
      'preview toggle'
    )
    pressMouse(expectDefined(toggle.querySelector('button') ?? toggle))
    for (let attempt = 0; attempt < 100 && !exportSection().querySelector('img'); attempt++)
      await settleFully(panel)

    expect(exportSection().querySelector('img')?.getAttribute('src')).toMatch(/^blob:/)
  })
})
