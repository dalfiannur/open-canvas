import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { LayoutGrid } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import DesignPanel from '@/components/DesignPanel.vue'

import { chooseOption, enterNumberField } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

// Each case repeats a selection made in Figma desktop 126.

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

const COLUMNS = {
  pattern: 'COLUMNS' as const,
  count: 5,
  gutterSize: 20,
  offset: 0,
  visible: true,
  color: { r: 1, g: 0, b: 0, a: 0.1 }
} satisfies LayoutGrid

/** Frames with a guide list each, side by side, and a rectangle below them; the panel is mounted. */
async function setup(guides: LayoutGrid[][]) {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const frames = guides.map((layoutGrids, index) =>
    store.graph.createNode('FRAME', store.state.currentPageId, {
      x: 100 + index * 260,
      y: 100,
      width: 200,
      height: 150,
      layoutGrids
    })
  )
  const rect = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    x: 100,
    y: 400,
    width: 100,
    height: 100
  })
  const ids = frames.map((frame) => frame.id)
  /** Each layer's guides, as "PATTERN count sectionSize". */
  const guidesOf = () =>
    ids.map((id) =>
      store.graph
        .getNode(id)
        ?.layoutGrids.map((grid) =>
          `${grid.pattern} ${grid.count ?? ''} ${grid.sectionSize ?? ''}`.trim()
        )
    )
  const select = async (selection: string[]) => {
    store.select(selection)
    await panel.settle()
  }
  const field = (property: string) =>
    panel.root.querySelector<HTMLElement>(`[data-property=${JSON.stringify(property)}]`)
  const hasHeading = (name: string) =>
    [...panel.root.querySelectorAll('[role=heading]')].some(
      (heading) => heading.textContent?.trim() === name
    )
  return { panel, ids, rect: rect.id, guidesOf, select, field, hasHeading }
}

test('frames with the same guides list them, and an edit changes every frame in one Undo', async () => {
  const { panel, ids, guidesOf, select, field } = await setup([[COLUMNS], [COLUMNS]])
  await select(ids)
  expect(field('layout-guide-pattern')?.textContent?.trim()).toBe('5 columns')
  expectDefined(field('layout-guide-settings')).click()
  await panel.settle()
  const count = expectDefined(
    panel.root.querySelector<HTMLElement>('[role=spinbutton][aria-label="Count"]'),
    'count field'
  )
  await enterNumberField(panel, count, '8')
  expect(guidesOf()).toEqual([['COLUMNS 8'], ['COLUMNS 8']])
  panel.store.undo.undo()
  expect(guidesOf()).toEqual([['COLUMNS 5'], ['COLUMNS 5']])
})

test('frames with different guides show none, and Add gives each one 10 px grid', async () => {
  const { panel, ids, guidesOf, select, field, hasHeading } = await setup([[COLUMNS], []])
  await select(ids)
  expect(hasHeading('Layout guide')).toBe(true)
  expect(field('layout-guide-settings')).toBeNull()
  button(panel.root, 'Add layout guide').click()
  await panel.settle()
  expect(guidesOf()).toEqual([['GRID 5 10'], ['GRID 5 10']])
})

test('switching a guide to rows keeps its count and names the new pattern', async () => {
  const { panel, ids, guidesOf, select, field } = await setup([[COLUMNS]])
  await select(ids)
  await chooseOption(panel, expectDefined(field('layout-guide-pattern')), 'Rows')
  expect(guidesOf()).toEqual([['ROWS 5']])
  expect(field('layout-guide-pattern')?.textContent?.trim()).toBe('5 rows')
})

test('a selection with a layer that is not a frame has no layout guides', async () => {
  const { ids, rect, select, hasHeading } = await setup([[COLUMNS]])
  await select([expectDefined(ids[0]), rect])
  expect(hasHeading('Fill')).toBe(true)
  expect(hasHeading('Layout guide')).toBe(false)
})
