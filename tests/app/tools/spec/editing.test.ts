import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import type { EditorStore } from '@/app/editor/session'

import { modKey } from '#tests/helpers/components/canvas-input'
import { maybeProperty } from '#tests/helpers/components/design-panel'
import { chooseOption, pressMouse, settleFully } from '#tests/helpers/components/interact'
import { until } from '#tests/helpers/components/libraries'
import { uninstallDom } from '#tests/helpers/components/mount'
import {
  blockPoint,
  lastSpec,
  installSpecDom,
  openSpecCanvas,
  placeSpec,
  untilMarkdown
} from '#tests/helpers/components/spec-blocks'
import { closeToolCanvases, type ToolCanvas } from '#tests/helpers/components/tool-canvas'

beforeAll(installSpecDom)
afterAll(uninstallDom)
afterEach(closeToolCanvases)

/** The flag of the app's `Mod` key, as a key press carries it. */
function modifier(): KeyboardEventInit {
  return modKey() === 'Meta' ? { metaKey: true } : { ctrlKey: true }
}

/** Opens the text of the block `index` of the last spec, as a click and a double-click on it do. */
async function openBlock(store: EditorStore, canvas: ToolCanvas, index: number, x = 40) {
  const spec = lastSpec(store)
  const at = blockPoint(store, spec.id, index, x)
  canvas.clickAt(at.x, at.y)
  canvas.dblclickAt(at.x, at.y)
  await until(canvas, () => store.state.editingTextId !== null, 'the block to open')
}

/** Opens block `index` and puts the caret at the end of its first line. */
async function typeAtEnd(store: EditorStore, canvas: ToolCanvas, index: number) {
  await openBlock(store, canvas, index)
  await canvas.pressText('End')
}

test('D places a spec with its corner at the click, typing into its title', async () => {
  const { store, canvas } = await openSpecCanvas()

  canvas.press('KeyD')
  expect(store.state.activeTool).toBe('SPEC')
  canvas.clickAt(40, 60)
  await until(canvas, () => store.state.editingTextId !== null, 'the title to open')

  const placed = lastSpec(store)
  expect(placed).toMatchObject({ x: 40, y: 60, blocks: [{ kind: 'heading' }] })
  expect(store.state.activeTool).toBe('SELECT')
  expect([...store.state.selectedIds]).toEqual([placed.id])
  expect(store.state.editingTextId).toBe(placed.blocks[0]?.id)

  await canvas.type('Checkout')
  await canvas.pressText('Escape')
  await untilMarkdown(canvas, store, '# Checkout\n')
})

test('a block is typed into where it is double-clicked, and only its Markdown changes', async () => {
  const { store, canvas } = await openSpecCanvas()
  const before = await placeSpec(store, '# Title\n\n* star bullet\n\nPay now.\n')
  const paragraph = expectDefined(before.blocks[2], 'paragraph')

  // A click selects the spec as a whole; the paragraph sits under the title and the list.
  const at = blockPoint(store, before.id, 2)
  canvas.clickAt(at.x, at.y)
  expect([...store.state.selectedIds]).toEqual([before.id])
  expect(store.state.editingTextId).toBeNull()
  canvas.dblclickAt(at.x, at.y)
  await until(canvas, () => store.state.editingTextId !== null, 'the paragraph to open')
  expect(store.state.editingTextId).toBe(paragraph.id)
  await canvas.pressText('End')
  await canvas.type(' Or later.')
  await canvas.pressText('Escape')

  // A click on another block while typing moves into it.
  canvas.dblclickAt(at.x, at.y)
  await until(canvas, () => store.state.editingTextId === paragraph.id, 'the paragraph to reopen')
  const heading = blockPoint(store, before.id, 0)
  canvas.clickAt(heading.x, heading.y)
  expect([...store.state.selectedIds]).toEqual([before.id])
  expect(store.state.editingTextId).toBe(before.blocks[0]?.id)
  await canvas.pressText('Escape')

  await untilMarkdown(canvas, store, '# Title\n\n* star bullet\n\nPay now. Or later.\n')
  expect(lastSpec(store).blocks.map((block) => block.id)).toEqual(
    before.blocks.map((block) => block.id)
  )

  canvas.pressMod('KeyZ')
  await untilMarkdown(canvas, store, '# Title\n\n* star bullet\n\nPay now.\n')
})

test("a spec's instance is drilled into and edited as any instance, its Markdown following", async () => {
  const { store, canvas } = await openSpecCanvas()
  const component = store.graph.createNode('COMPONENT', store.state.currentPageId, {
    name: 'Pill',
    x: 900,
    y: 0,
    width: 120,
    height: 40,
    fills: [{ type: 'SOLID', color: { r: 0.2, g: 0.4, b: 1, a: 1 }, opacity: 1, visible: true }]
  })
  store.graph.createNode('TEXT', component.id, {
    name: 'Label',
    x: 20,
    y: 10,
    width: 80,
    height: 20,
    text: 'Pay',
    fontSize: 16
  })
  const placed = await placeSpec(store, '# Checkout\n\n::instance{component="Pill"}\n::\n')
  const instanceId = expectDefined(placed.blocks[1], 'instance block').id
  const text = expectDefined(store.graph.getChildren(instanceId)[0], 'label')
  const at = store.graph.getAbsolutePosition(text.id)
  const label = { x: at.x + 10, y: at.y + text.height / 2 }

  // A click selects the spec; each double-click goes one level in, as into any instance.
  canvas.clickAt(label.x, label.y)
  expect([...store.state.selectedIds]).toEqual([placed.id])
  canvas.dblclickAt(label.x, label.y)
  expect([...store.state.selectedIds]).toEqual([instanceId])
  canvas.dblclickAt(label.x, label.y)
  expect([...store.state.selectedIds]).toEqual([text.id])
  canvas.dblclickAt(label.x, label.y)
  await until(canvas, () => store.state.editingTextId === text.id, 'the label to open')

  await canvas.pressText('KeyA', { key: 'a', ...modifier() })
  await canvas.type('Pay now')
  await canvas.pressText('Escape')
  await until(
    canvas,
    () => lastSpec(store).markdown.includes('Label:text: Pay now'),
    'the label in the Markdown'
  )
})

/** The block kinds of the last spec, in order. */
function kinds(store: EditorStore): string[] {
  return lastSpec(store).blocks.map((block) => block.kind)
}

test('Enter, shorthand, Backspace, and arrows edit a spec block by block', async () => {
  const { store, canvas } = await openSpecCanvas()
  const placed = await placeSpec(store, '# Title\n\nFirst.\n')
  const [title, first] = placed.blocks

  // Into the paragraph, at its end.
  await typeAtEnd(store, canvas, 1)
  expect(store.state.editingTextId).toBe(first?.id)

  // Enter starts a paragraph, `## ` turns it into a heading, Enter again leaves it. Each is an
  // edit of the blocks that Comark writes after the key, so typing goes on once it is drawn.
  await canvas.pressText('Enter')
  await until(canvas, () => kinds(store).length === 3, 'the paragraph to start')
  await canvas.type('## ')
  await until(
    canvas,
    () => kinds(store)[2] === 'heading',
    'the shorthand to turn it into a heading'
  )
  await canvas.type('Next')
  await canvas.pressText('Enter')
  await until(canvas, () => kinds(store).length === 4, 'the heading to end')
  await canvas.type('Body')
  await untilMarkdown(canvas, store, '# Title\n\nFirst.\n\n## Next\n\nBody\n')
  const typed = lastSpec(store)
  expect(typed.blocks.map((block) => block.kind)).toEqual([
    'heading',
    'paragraph',
    'heading',
    'paragraph'
  ])
  expect(typed.blocks.slice(0, 2).map((block) => block.id)).toEqual([title?.id, first?.id])

  // Up from the first line goes on in the block before; Backspace at a start joins them.
  await canvas.pressText('ArrowUp')
  expect(store.state.editingTextId).toBe(typed.blocks[2]?.id)
  await canvas.pressText('ArrowDown')
  await canvas.pressText('Home')
  await canvas.pressText('Backspace')
  await until(canvas, () => kinds(store).length === 3, 'the blocks to join')
  await untilMarkdown(canvas, store, '# Title\n\nFirst.\n\n## NextBody\n')
  expect(store.state.editingTextId).toBe(typed.blocks[2]?.id)

  // Each change of blocks is one undo step.
  await canvas.pressText('Escape')
  canvas.pressMod('KeyZ')
  await untilMarkdown(canvas, store, '# Title\n\nFirst.\n\n## Next\n\nBody\n')
})

test('inline Markdown typed into a block takes its style, and typing goes on plain', async () => {
  const { store, canvas } = await openSpecCanvas()
  await placeSpec(store, '# Title\n\nStart.\n')
  await typeAtEnd(store, canvas, 1)

  await canvas.type(' **bold** then `code` and snake_case_name')
  await canvas.pressText('Escape')
  await untilMarkdown(canvas, store, '# Title\n\nStart. **bold** then `code` and snake_case_name\n')
})

test('Enter over a selection replaces it and starts a block', async () => {
  const { store, canvas } = await openSpecCanvas()
  canvas.press('KeyD')
  canvas.clickAt(40, 60)
  await until(canvas, () => store.state.editingTextId !== null, 'the title to open')

  // The new spec's title is selected, ready to type over.
  await canvas.pressText('Enter')
  await until(canvas, () => kinds(store).length === 2, 'the block to start')
  await canvas.type('Body')
  await canvas.pressText('Escape')
  expect(lastSpec(store).blocks.map((block) => [block.kind, block.text])).toEqual([
    ['heading', ''],
    ['paragraph', 'Body']
  ])
})

test('the Design panel formats the block being typed into with Markdown’s marks and types', async () => {
  const { store, canvas } = await openSpecCanvas()
  await placeSpec(store, '# Title\n\nPay the total now\n')
  await typeAtEnd(store, canvas, 1)
  // The word before the caret: back a word, then select it.
  await canvas.pressText('ArrowLeft', { altKey: true })
  await canvas.pressText('ArrowLeft', { altKey: true, shiftKey: true })
  await canvas.settle()

  const bold = expectDefined(maybeProperty(document, 'spec-bold'), 'Bold button')
  pressMouse(bold)
  await settleFully(canvas)
  expect(bold.getAttribute('aria-pressed')).toBe('true')
  await untilMarkdown(canvas, store, '# Title\n\nPay the **total** now\n')

  await chooseOption(
    canvas,
    expectDefined(maybeProperty(document, 'spec-block-type'), 'Block field'),
    'Heading 2'
  )
  await untilMarkdown(canvas, store, '# Title\n\n## Pay the **total** now\n')
})

/** The menu a `/` opens, or null while closed. */
function insertMenu(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-test-id=spec-insert-menu]')
}

/** The option named `name` of the open `/` menu, or null when it lists none. */
function menuOption(name: string): HTMLElement | null {
  return (
    [...(insertMenu()?.querySelectorAll<HTMLElement>('[role=option]') ?? [])].find(
      (option) => option.textContent?.trim() === name
    ) ?? null
  )
}

/** Opens a block after the last one with Enter, once the new block is there to type into. */
async function startBlock(store: EditorStore, canvas: ToolCanvas) {
  const count = kinds(store).length
  await canvas.pressText('Enter')
  await until(canvas, () => kinds(store).length === count + 1, 'the block to start')
}

test('/ opens a menu of blocks that typing filters, the keys or a click picking one', async () => {
  const { store, canvas } = await openSpecCanvas()
  await placeSpec(store, '# Title\n\nFirst\n')
  await typeAtEnd(store, canvas, 1)
  await startBlock(store, canvas)
  await canvas.type('/')
  await until(canvas, () => menuOption('Quote') !== null, 'the menu to list Quote')

  await canvas.type('hea')
  await until(canvas, () => menuOption('Quote') === null, 'the menu to filter Quote out')
  expect(menuOption('Heading 1')?.hasAttribute('data-highlighted')).toBe(true)
  await canvas.pressText('ArrowDown')
  await canvas.pressText('Enter')
  await until(canvas, () => insertMenu() === null, 'the menu to close')
  await until(canvas, () => kinds(store)[2] === 'heading', 'the heading to be inserted')
  await canvas.type('Sub')
  await untilMarkdown(canvas, store, '# Title\n\nFirst\n\n## Sub\n')

  await startBlock(store, canvas)
  await canvas.type('/')
  await until(canvas, () => menuOption('Divider') !== null, 'the menu to list Divider')
  const divider = expectDefined(menuOption('Divider'), 'Divider option')
  divider.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
  divider.click()
  await until(canvas, () => kinds(store).includes('rule'), 'the divider to be inserted')
  await canvas.type('After')
  await canvas.pressText('Escape')
  await untilMarkdown(canvas, store, '# Title\n\nFirst\n\n## Sub\n\n---\n\nAfter\n')
})

test("/ offers the document's components, inserting an instance block", async () => {
  const { store, canvas } = await openSpecCanvas()
  store.graph.createNode('COMPONENT', store.state.currentPageId, {
    name: 'Badge',
    x: 900,
    y: 0,
    width: 60,
    height: 24
  })
  await placeSpec(store, '# Title\n\nFirst\n')
  await typeAtEnd(store, canvas, 1)
  await startBlock(store, canvas)
  await canvas.type('/bad')
  await until(canvas, () => menuOption('Badge') !== null, 'the menu to list Badge')
  expect(menuOption('Badge')?.hasAttribute('data-highlighted')).toBe(true)

  await canvas.pressText('Enter')
  await until(canvas, () => kinds(store).includes('instance'), 'the instance to be inserted')
  await canvas.pressText('Escape')
  await until(
    canvas,
    () => kinds(store).join(',') === 'heading,paragraph,instance,paragraph',
    'the blocks to settle'
  )
  expect(lastSpec(store).markdown).toContain('::instance{component="Badge"}')
})

test('Escape closes the / menu and typing goes on in the block', async () => {
  const { store, canvas } = await openSpecCanvas()
  await placeSpec(store, '# Title\n\nPay\n')
  await typeAtEnd(store, canvas, 1)

  await canvas.type(' a/b')
  expect(insertMenu()).toBeNull()
  await canvas.type(' /')
  await until(canvas, () => insertMenu() !== null, 'the menu to open')
  await canvas.pressText('Escape')
  await until(canvas, () => insertMenu() === null, 'the menu to close')
  await canvas.type('x')
  await canvas.pressText('Escape')
  await untilMarkdown(canvas, store, '# Title\n\nPay a/b /x\n')
})

test('Tab nests a spec list item and Shift+Tab takes it back out', async () => {
  const { store, canvas } = await openSpecCanvas()
  await placeSpec(store, '# List\n\n- one\n')
  await typeAtEnd(store, canvas, 1)

  await canvas.pressText('Enter')
  await canvas.pressText('Tab')
  await canvas.type('two')
  await canvas.pressText('Enter')
  await canvas.pressText('Tab', { shiftKey: true })
  await canvas.type('three')
  await canvas.pressText('Escape')
  await untilMarkdown(canvas, store, '# List\n\n- one\n  - two\n- three\n')
})

test('Enter in a to-do list starts another to-do', async () => {
  const { store, canvas } = await openSpecCanvas()
  await placeSpec(store, '# Tasks\n\n- [ ] Pay\n')
  await typeAtEnd(store, canvas, 1)

  await canvas.pressText('Enter')
  await canvas.type('Ship')
  await canvas.pressText('Escape')
  await untilMarkdown(canvas, store, '# Tasks\n\n- [ ] Pay\n- [ ] Ship\n')
})

test('a click on a to-do box ticks it, and its Markdown follows', async () => {
  const { store, canvas } = await openSpecCanvas()
  const placed = await placeSpec(store, '# Tasks\n\n- [ ] Pay\n- [ ] Ship\n')
  // The first item's box, half an indent in from the block's left, on its first line.
  const box = blockPoint(store, placed.id, 1, 12)

  canvas.clickAt(box.x, box.y)
  await untilMarkdown(canvas, store, '# Tasks\n\n- [x] Pay\n- [ ] Ship\n')
  canvas.clickAt(box.x, box.y)
  await untilMarkdown(canvas, store, '# Tasks\n\n- [ ] Pay\n- [ ] Ship\n')
})

test('quick clicks on a to-do box tick it each time and start no typing', async () => {
  const { store, canvas } = await openSpecCanvas()
  const placed = await placeSpec(store, '# Tasks\n\n- [ ] Pay\n')
  const at = blockPoint(store, placed.id, 1, 12)

  canvas.dblclickAt(at.x, at.y)
  await canvas.settle()
  expect(store.state.editingTextId).toBeNull()
  // Two ticks leave it as it was.
  await untilMarkdown(canvas, store, '# Tasks\n\n- [ ] Pay\n')
  for (let click = 0; click < 3; click++) canvas.clickAt(at.x, at.y)
  await canvas.settle()
  expect(store.state.editingTextId).toBeNull()
  await untilMarkdown(canvas, store, '# Tasks\n\n- [x] Pay\n')

  // While its words are typed into, quick clicks on the box tick it too and select no word.
  canvas.dblclickAt(at.x + 40, at.y)
  await until(canvas, () => store.state.editingTextId !== null, 'the item to open')
  const editing = store.state.editingTextId
  canvas.dblclickAt(at.x, at.y)
  await canvas.settle()
  expect(store.state.editingTextId).toBe(editing)
  await untilMarkdown(canvas, store, '# Tasks\n\n- [x] Pay\n')
  await canvas.pressText('Escape')
})
