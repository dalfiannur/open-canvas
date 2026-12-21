import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { SceneNode } from '@open-pencil/scene-graph'

import DesignPanel from '@/components/DesignPanel.vue'

import { enterNumberField } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button, section, spinbutton } from '#tests/helpers/components/query'

// Figma desktop: a polygon's or star's corners share one radius, shown and edited in the panel
// with smoothing but without independent corners.

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** Mounts the Design panel over one selected 160 × 160 polygon or star. */
async function panelWith(type: 'POLYGON' | 'STAR', props: Partial<SceneNode>) {
  const panel = await mountInStore(DesignPanel)
  mounted = panel
  const { store } = panel
  const node = store.graph.createNode(type, store.state.currentPageId, {
    width: 160,
    height: 160,
    ...props
  })
  store.select([node.id])
  await panel.settle()
  const appearance = () => section(panel.root, 'Appearance')
  return { store, id: node.id, panel, appearance }
}

for (const type of ['POLYGON', 'STAR'] as const) {
  test(`a ${type.toLowerCase()} edits its one radius in the panel`, async () => {
    const { store, id, panel, appearance } = await panelWith(type, {
      pointCount: 5,
      cornerRadius: 12
    })
    const radius = spinbutton(appearance(), 'Radius')
    expect(radius.textContent?.trim()).toBe('12')
    expect(() => button(appearance(), 'Independent corner radii')).toThrow()
    expect(panel.root.querySelector('[data-property="corner-smoothing"]')).not.toBeNull()

    await enterNumberField(panel, radius, '20')
    expect(store.graph.getNode(id)?.cornerRadius).toBe(20)
  })
}

test('a star edits its point count and inner ratio, which Figma keeps between 3 and 60', async () => {
  const { store, id, panel, appearance } = await panelWith('STAR', {
    pointCount: 5,
    starInnerRadius: 0.382
  })
  const field = (name: string) => spinbutton(appearance(), name)
  expect(field('Count').textContent?.trim()).toBe('5')
  expect(field('Ratio').textContent).toMatch(/38\.2/)

  await enterNumberField(panel, field('Count'), '7')
  await enterNumberField(panel, field('Ratio'), '50')
  const points = () => ({
    count: store.graph.getNode(id)?.pointCount,
    ratio: store.graph.getNode(id)?.starInnerRadius
  })
  expect(points()).toEqual({ count: 7, ratio: 0.5 })

  await enterNumberField(panel, field('Count'), '100')
  expect(points().count).toBe(60)
})

test('a polygon has a point count but no inner ratio', async () => {
  const { appearance } = await panelWith('POLYGON', { pointCount: 3 })
  expect(spinbutton(appearance(), 'Count').textContent?.trim()).toBe('3')
  expect(() => spinbutton(appearance(), 'Ratio')).toThrow()
})
