import { defineComponent, h } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'
import { PlayIslands } from '@open-pencil/vue/canvas'
import { useEditorKeyboard } from '@open-pencil/vue/editor/keyboard'

import type { EditorStore } from '@/app/editor/session'

import { settleFully, wait } from '#tests/helpers/components/interact'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

/**
 * Preview as the app runs it: the canvas's live islands over the document, with the editor's
 * keyboard bound as the workspace binds it, so a key pressed in an island meets the shortcuts.
 */
const Preview = defineComponent({
  props: { view: { type: Object, required: true }, canvas: { type: null, default: null } },
  setup(props) {
    useEditorKeyboard()
    return () => h(PlayIslands, { view: props.view as never, canvas: null })
  }
})

/** Starts preview on `store`'s document, as the Preview button does, and mounts its islands. */
export async function startPreview(store: EditorStore): Promise<MountedComponent> {
  const preview = await mountInStore(Preview, { view: store.state }, store)
  store.togglePlay()
  await settleFully(preview)
  return preview
}

/** Whether preview is running on the store's canvas. */
export function previewing(store: EditorStore): boolean {
  return store.state.canvasView.id === 'play'
}

/** The shadow root of the live island a previewing canvas runs for a top-level layer. */
export function island(preview: MountedComponent, layerId: string): ShadowRoot {
  const host = preview.root.querySelector(`[data-island="${layerId}"]`)
  return expectDefined(host?.shadowRoot, `island of ${layerId}`)
}

/** Whether an island has been taken down, as leaving preview does. */
export function islandGone(preview: MountedComponent, layerId: string): boolean {
  return !preview.root.querySelector(`[data-island="${layerId}"]`)
}

const IMPLICIT_ROLES: Readonly<Record<string, string>> = {
  button: 'button',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
  textarea: 'textbox',
  a: 'link'
}

function roleOf(element: Element): string | undefined {
  const explicit = element.getAttribute('role')
  if (explicit) return explicit
  if (element.localName === 'input') return 'textbox'
  return IMPLICIT_ROLES[element.localName]
}

/** The accessible name of an element: its label, what labels it, or its text. */
function nameOf(element: Element): string {
  const label = element.getAttribute('aria-label')
  if (label !== null) return label
  const labelledBy = element.getAttribute('aria-labelledby')
  const scope = element.getRootNode()
  const named =
    labelledBy && (scope instanceof ShadowRoot || scope instanceof Document)
      ? scope.getElementById(labelledBy)
      : null
  return (named ?? element).textContent?.trim() ?? ''
}

/** Whether an element is shown: neither it nor a layer around it is taken out of the layout. */
export function shown(element: Element): boolean {
  for (let each: Element | null = element; each; each = each.parentElement) {
    const style = each instanceof HTMLElement ? each.style : undefined
    if (style?.display === 'none' || style?.visibility === 'hidden') return false
  }
  return true
}

/** The shown elements of `role` in `root`, by accessible name: a string is the whole name. */
export function allByRole(root: ParentNode, role: string, name?: string | RegExp): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('*')].filter(
    (element) =>
      roleOf(element) === role &&
      shown(element) &&
      (name === undefined ||
        (typeof name === 'string' ? nameOf(element) === name : name.test(nameOf(element))))
  )
}

/** The one shown element of `role` and `name` in `root`. */
export function byRole(root: ParentNode, role: string, name?: string | RegExp): HTMLElement {
  const found = allByRole(root, role, name)
  if (found.length !== 1)
    throw new Error(`Expected one ${role} named ${String(name)}, found ${found.length}`)
  return expectDefined(found[0], role)
}

/** The innermost elements whose text is `text`, shown or not. */
function withText(root: ParentNode, text: string): HTMLElement[] {
  const matching = [...root.querySelectorAll<HTMLElement>('*')].filter(
    (element) => element.textContent?.trim() === text
  )
  return matching.filter(
    (element) => !matching.some((other) => other !== element && element.contains(other))
  )
}

/** The one element whose text is `text`, shown or not. */
export function byText(root: ParentNode, text: string): HTMLElement {
  const found = withText(root, text)
  if (found.length !== 1) throw new Error(`Expected one "${text}", found ${found.length}`)
  return expectDefined(found[0], text)
}

/** Whether `text` is shown in `root`: present, and not taken out of the layout. */
export function textShown(root: ParentNode, text: string): boolean {
  const found = withText(root, text)
  return found.length > 0 && found.every(shown)
}

/** The elements of a layer by its path, the way the island marks them. */
export function layer(root: ParentNode, path: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-layer=${JSON.stringify(path)}]`)
}

/** The layers whose path ends in `suffix`. */
export function layerEndingIn(root: ParentNode, suffix: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-layer$=${JSON.stringify(suffix)}]`)
}

const FOCUSABLE = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

/** What a key press reaches: the element in focus, down through the shadow roots, or the page. */
function focusedElement(): Element {
  let active: Element | null = document.activeElement
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
  return active ?? document.body
}

/** An element and what holds it, up through the shadow roots: where a pointer over it is. */
function ancestry(element: Element | null): Element[] {
  if (!element) return []
  const path: Element[] = []
  for (let each: Element | null = element; each;) {
    path.push(each)
    const parent: Element | null = each.parentElement
    const root = each.getRootNode()
    each = parent ?? (root instanceof ShadowRoot ? root.host : null)
  }
  return path
}

let pointerOver: Element | null = null

function pointer(type: string, target: Element, bubbles = false) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles,
      composed: bubbles,
      cancelable: bubbles,
      button: 0,
      pointerType: 'mouse',
      pointerId: 1,
      isPrimary: true
    })
  )
}

/** Moves the pointer onto `target`, or off the page: layers it leaves and enters hear it. */
export function hover(target: Element | null): void {
  const before = ancestry(pointerOver)
  const after = ancestry(target)
  for (const left of before) if (!after.includes(left)) pointer('pointerleave', left)
  if (target) pointer('pointermove', target, true)
  for (const entered of after.toReversed())
    if (!before.includes(entered)) pointer('pointerenter', entered)
  pointerOver = target
}

/** Forgets where the pointer was, as a new page does. */
export function resetPointer(): void {
  pointerOver = null
}

function mouse(type: string, target: Element) {
  const init = { bubbles: true, composed: true, cancelable: true, button: 0 }
  target.dispatchEvent(
    type.startsWith('pointer')
      ? new PointerEvent(type, { ...init, pointerType: 'mouse', pointerId: 1, isPrimary: true })
      : new MouseEvent(type, init)
  )
}

/** Holds the mouse down on `target`, moving the pointer there first. */
export function mouseDown(target: Element): void {
  hover(target)
  mouse('pointerdown', target)
  mouse('mousedown', target)
  const focusable = target.closest<HTMLElement>(FOCUSABLE)
  if (focusable) focusable.focus()
  else if (focusedElement() !== document.body) (focusedElement() as HTMLElement).blur()
}

/** Lets the mouse up where it is, on `target`. */
export function mouseUp(target: Element): void {
  mouse('pointerup', target)
  mouse('mouseup', target)
}

/** A click: the pointer moves to `target`, presses and releases there. */
export async function click(preview: MountedComponent, target: Element): Promise<void> {
  mouseDown(target)
  mouseUp(target)
  mouse('click', target)
  await preview.settle()
}

/**
 * Presses `key` in what has focus, or in `target` when it is given, as a keyboard does; it
 * activates a button as Enter and Space do when the page leaves the press alone.
 */
export async function press(
  preview: MountedComponent,
  key: string,
  target: Element = focusedElement(),
  init: KeyboardEventInit = {}
): Promise<void> {
  const event = {
    key,
    code: key === ' ' ? 'Space' : key,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...init
  }
  const down = new KeyboardEvent('keydown', event)
  target.dispatchEvent(down)
  if (!down.defaultPrevented && key === 'Enter' && target.localName === 'button')
    mouse('click', target)
  const up = new KeyboardEvent('keyup', event)
  target.dispatchEvent(up)
  if (!up.defaultPrevented && key === ' ' && target.localName === 'button') mouse('click', target)
  await preview.settle()
}

/**
 * Types into a field as a person does: each character is a key press, and a character the page
 * leaves alone goes into the value, replacing the selection.
 */
export async function typeInto(
  preview: MountedComponent,
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string
): Promise<void> {
  for (const character of text) {
    const key = character === '\n' ? 'Enter' : character
    const down = new KeyboardEvent('keydown', {
      key,
      code: key,
      bubbles: true,
      composed: true,
      cancelable: true
    })
    field.dispatchEvent(down)
    if (!down.defaultPrevented) {
      const start = field.selectionStart ?? field.value.length
      const end = field.selectionEnd ?? start
      field.setRangeText(character, start, end, 'end')
      field.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    }
    field.dispatchEvent(
      new KeyboardEvent('keyup', { key, code: key, bubbles: true, composed: true })
    )
  }
  await preview.settle()
}

/** Lets `ms` pass, for what an island defers: a tooltip's delay, a hover card's grace. */
export async function elapse(preview: MountedComponent, ms: number): Promise<void> {
  await wait(ms)
  await preview.settle()
}

/** The fill an element paints, as the island writes it: a hex code. */
export function backgroundOf(element: Element): string {
  return getComputedStyle(element).backgroundColor
}
