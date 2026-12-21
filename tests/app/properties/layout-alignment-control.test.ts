import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { computed, defineComponent, h, ref } from 'vue'

import type { LayoutAlign, LayoutCounterAlign } from '@open-pencil/scene-graph'

import LayoutAlignmentControl from '@/components/properties/layout/alignment/LayoutAlignmentControl.vue'

import { pressKey } from '#tests/helpers/components/interact'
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

const POSITIONS = ['MIN', 'CENTER', 'MAX'] as const
const ROWS = ['Top', 'Middle', 'Bottom']
const COLUMNS = ['left', 'center', 'right']

/** The nine cells a layout offers, the active one following what `select` is given. */
const Fixture = defineComponent({
  setup() {
    const primary = ref<LayoutAlign>('MIN')
    const counter = ref<LayoutCounterAlign>('MIN')
    const cells = computed(() =>
      POSITIONS.flatMap((y, row) =>
        POSITIONS.map((x, column) => ({
          primary: x,
          counter: y,
          label: `${ROWS[row]} ${COLUMNS[column]}`,
          active: x === primary.value && y === counter.value
        }))
      )
    )
    return () =>
      h(LayoutAlignmentControl, {
        label: 'Alignment',
        cells: cells.value,
        onSelect(x: LayoutAlign, y: LayoutCounterAlign) {
          primary.value = x
          counter.value = y
        }
      })
  }
})

async function mountGrid() {
  const panel = await mountInStore(Fixture)
  mounted = panel
  const cell = (name: string) => button(panel.root, name)
  return { panel, cell }
}

test('alignment arrows move focus spatially without applying until activation', async () => {
  const { panel, cell } = await mountGrid()
  const first = cell('Top left')
  first.focus()

  pressKey(first, 'ArrowRight')
  await panel.settle()
  expect(document.activeElement).toBe(cell('Top center'))
  expect(first.getAttribute('aria-pressed')).toBe('true')

  pressKey(cell('Top center'), 'ArrowDown')
  await panel.settle()
  const center = cell('Middle center')
  expect(document.activeElement).toBe(center)
  expect(center.getAttribute('aria-pressed')).toBe('false')

  // Space presses a button in a browser; happy-dom turns it into the click it stands for.
  center.click()
  await panel.settle()
  expect(center.getAttribute('aria-pressed')).toBe('true')
  expect(first.getAttribute('aria-pressed')).toBe('false')

  pressKey(center, 'End')
  await panel.settle()
  const last = cell('Bottom right')
  expect(document.activeElement).toBe(last)
  pressKey(last, 'ArrowRight')
  await panel.settle()
  expect(document.activeElement).toBe(last)
  pressKey(last, 'Home')
  await panel.settle()
  expect(document.activeElement).toBe(first)
})

test('the grid is the one tab stop, resting on the active cell', async () => {
  const { panel, cell } = await mountGrid()
  const stops = () =>
    [...panel.root.querySelectorAll('button')]
      .filter((item) => item.tabIndex === 0)
      .map((item) => item.getAttribute('aria-label'))
  expect(stops()).toEqual(['Top left'])

  // Focus moves the stop with it, so Shift+Tab back into the grid lands where the user left.
  cell('Middle right').focus()
  await panel.settle()
  expect(stops()).toEqual(['Middle right'])

  cell('Bottom center').click()
  await panel.settle()
  expect(cell('Bottom center').getAttribute('aria-pressed')).toBe('true')
})

test('alignment stays left to right in a mirrored interface', async () => {
  const { panel } = await mountGrid()
  const group = panel.root.querySelector('[role="group"]')
  expect(group?.getAttribute('dir')).toBe('ltr')
  expect(group?.getAttribute('aria-label')).toBe('Alignment')
})
