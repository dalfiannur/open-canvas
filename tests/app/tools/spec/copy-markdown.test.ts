import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import {
  chooseFromCopyPasteAs,
  installTauriClipboard,
  type TauriClipboard
} from '#tests/helpers/components/clipboard'
import { mountCanvasMenu } from '#tests/helpers/components/context-menu'
import { until } from '#tests/helpers/components/libraries'
import { uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { blockPoint, installSpecDom, placeSpec } from '#tests/helpers/components/spec-blocks'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installSpecDom)
afterAll(uninstallDom)

let clipboard: TauriClipboard
let store: EditorStore
let panel: MountedComponent | undefined
beforeEach(async () => {
  clipboard = installTauriClipboard()
  store = createEditorStore()
  await attachCanvas(store)
})
afterEach(() => {
  panel?.unmount()
  panel = undefined
  store.dispose()
  clipboard.uninstall()
})

test('Copy/Paste as copies a selected spec as its Markdown', async () => {
  const placed = await placeSpec(store, '# Title\n\nWords with **bold**.\n')
  const menu = await mountCanvasMenu(store)
  panel = menu.panel
  const at = blockPoint(store, placed.id, 1)

  await menu.rightClick(at.x, at.y)
  expect([...store.state.selectedIds]).toEqual([placed.id])
  await chooseFromCopyPasteAs(menu, 'context-copy-as-markdown')

  await until(
    menu.panel,
    () => clipboard.snapshot().text === '# Title\n\nWords with **bold**.\n',
    'the Markdown to be copied'
  )
})
