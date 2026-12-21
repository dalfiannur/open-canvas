import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { repoPath } from '@open-pencil/test-support/paths'

import { clearInMemoryClipboardHTML } from '@/app/editor/clipboard/memory'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { mountClipboardEvents, pasteData } from '#tests/helpers/components/clipboard'
import { until } from '#tests/helpers/components/libraries'
import { uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { installSpecDom, pageSpecs } from '#tests/helpers/components/spec-blocks'
import { attachCanvas } from '#tests/helpers/libraries/pixels'

beforeAll(installSpecDom)
afterAll(uninstallDom)

let panel: MountedComponent
let store: EditorStore
beforeEach(async () => {
  store = createEditorStore()
  await attachCanvas(store)
  panel = await mountClipboardEvents(store)
})
afterEach(() => {
  panel.unmount()
  store.dispose()
  clearInMemoryClipboardHTML()
})

test('blocks copied from a Figma Spec paste as a spec of their Markdown', async () => {
  // Recorded from a real copy in Figma Specs: HTML marked as its blocks, and their Markdown.
  const html = readFileSync(repoPath('tests/fixtures/clipboard/figma-spec.html'), 'utf8')
  const markdown = readFileSync(repoPath('tests/fixtures/clipboard/figma-spec.md'), 'utf8')

  pasteData({ 'text/html': html, 'text/plain': markdown })

  await until(panel, () => pageSpecs(store).length === 1, 'the pasted spec')
  const [pasted] = pageSpecs(store)
  expect(pasted?.blocks.map((block) => block.kind)).toEqual([
    'heading',
    'paragraph',
    'list',
    'list',
    'list',
    'quote',
    'code',
    'rule',
    'raw',
    'heading',
    'paragraph'
  ])
  expect(pasted?.blocks[1]?.text).toBe('Pay the total now, please, with cash card or a link.')
})
