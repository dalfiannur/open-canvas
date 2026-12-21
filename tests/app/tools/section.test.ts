import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditorStore } from '@/app/editor/session/create'

import { installCanvasDom } from '#tests/helpers/components/canvas-input'
import { uninstallDom } from '#tests/helpers/components/mount'
import { closeToolCanvases, openToolCanvas } from '#tests/helpers/components/tool-canvas'

beforeAll(installCanvasDom)
afterAll(uninstallDom)
afterEach(closeToolCanvases)

test('Shift+S draws a section, named in order and selected', async () => {
  const store = createEditorStore()
  const canvas = await openToolCanvas(store)

  canvas.draw('KeyS', 100, 100, 240, 160, { shiftKey: true })

  const [selected] = [...store.state.selectedIds]
  const section = expectDefined(store.graph.getNode(expectDefined(selected, 'selection')), 'layer')
  expect(section).toMatchObject({ type: 'SECTION', width: 240, height: 160 })
  expect(section.name).toMatch(/^Section 1\b/)
})
