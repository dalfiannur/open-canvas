import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import { useComments } from '@/app/comments/use'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { createTab } from '@/app/tabs'
import CommentDeleteDialog from '@/components/comments/CommentDeleteDialog.vue'
import CommentsPanel from '@/components/comments/CommentsPanel.vue'
import EditorToolbar from '@/components/toolbar/EditorToolbar.vue'

import { mountAppKeyboard, type AppKeyboard } from '#tests/helpers/components/app-keyboard'
import { until } from '#tests/helpers/components/app-shell'
import { stubPointerCapture } from '#tests/helpers/components/canvas-input'
import {
  mountEditorCanvas,
  releaseEditorCanvas,
  type MountedEditorCanvas
} from '#tests/helpers/components/editor-canvas'
import { pressKey, settleFully, typeIntoInput } from '#tests/helpers/components/interact'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'
import { attachCanvas } from '#tests/helpers/libraries/pixels'
import { toolbarToolTestId } from '#tests/helpers/test-ids'

/** A document on screen with what the Comment tool works through: its canvas, toolbar and list. */
export interface CommentsWorkspace {
  store: EditorStore
  canvas: MountedEditorCanvas
  keys: AppKeyboard
  /** Lets the page run until what a gesture started has settled. */
  settle(): Promise<void>
  /** Unmounts everything the workspace mounted. */
  close(): void
}

/**
 * Mounts a new document's canvas with the toolbar, the comments list, the delete confirmation
 * and the app's keyboard. The sidebar swap between the list and the properties is the properties
 * panel's, which loads a worker Bun cannot: the list is always shown here.
 */
export async function openCommentsWorkspace(): Promise<CommentsWorkspace> {
  const store = createEditorStore()
  await attachCanvas(store)
  createTab(store)
  const canvas = await mountEditorCanvas(store)
  const keys = await mountAppKeyboard(store)
  const parts: MountedComponent[] = [canvas, keys.panel]
  for (const component of [EditorToolbar, CommentsPanel, CommentDeleteDialog]) {
    parts.push(await mountInStore(component, {}, store))
  }
  await settleFully(canvas)
  // The canvas has no layout here and reports itself a pixel wide, so the view and the canvas are
  // told the size they would have on screen.
  store.setViewportSize(1400, 1000)
  canvas.canvas.getBoundingClientRect = () => new DOMRect(0, 0, 1400, 1000)
  Object.defineProperties(canvas.canvas, {
    clientWidth: { value: 1400 },
    clientHeight: { value: 1000 }
  })
  return {
    store,
    canvas,
    keys,
    settle: () => settleFully(canvas),
    close() {
      for (const part of parts) part.unmount()
      releaseEditorCanvas()
      // What the comment UI keeps for the whole app, not for a document.
      const comments = useComments()
      comments.closeCard()
      comments.listQuery.value = ''
    }
  }
}

const select = <T extends Element = HTMLElement>(selector: string) => [
  ...document.querySelectorAll<T>(selector)
]

export const commentTool = () => toolButton('COMMENT')
export const moveTool = () => toolButton('SELECT')
export const toolButton = (tool: string) =>
  expectDefined(
    document.querySelector<HTMLElement>(`[data-test-id="${toolbarToolTestId(tool)}"]`),
    `${tool} tool`
  )
export const list = () => document.querySelector<HTMLElement>('[data-slot="comments-panel"]')
export const items = () => select('[data-slot="comment-list-item"]')
/** The pins on the canvas that hold a comment, not the draft one a new comment starts with. */
export const pins = () => select('[data-slot="comment-pin"]:not([data-draft])')
export const clusters = () => select('[data-slot="comment-cluster"]')
export const thread = () => document.querySelector<HTMLElement>('[data-slot="comment-thread"]')
export const messages = () => select('[data-slot="comment-message"]')
export const composerNamed = (label: string) =>
  document.querySelector<HTMLTextAreaElement>(`textarea[aria-label=${JSON.stringify(label)}]`)

/** Whether the tool's toolbar button is pressed, as its `aria-pressed` says. */
export const pressed = (button: HTMLElement) => button.getAttribute('aria-pressed')

/** Where a canvas point is in the window, with the view as it is now. */
export function onScreen(store: EditorStore, point: Vector) {
  const { panX, panY, zoom } = store.state
  return { x: panX + point.x * zoom, y: panY + point.y * zoom }
}

/**
 * A press of the primary button on the canvas, which the Comment tool turns into a draft; the
 * point is in canvas-element pixels, as a mouse's is.
 */
export function pressCanvas(workspace: CommentsWorkspace, x: number, y: number) {
  workspace.canvas.canvas.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerType: 'mouse',
      pointerId: 1,
      clientX: x,
      clientY: y
    })
  )
}

/** Places a comment at a point of the canvas element and sends `text` with Enter. */
export async function placeComment(
  workspace: CommentsWorkspace,
  x: number,
  y: number,
  text: string
) {
  pressCanvas(workspace, x, y)
  await workspace.settle()
  const composer = expectDefined(composerNamed('Add a comment'), 'composer')
  if (document.activeElement !== composer) throw new Error('The composer is not focused')
  typeIntoInput(composer, text)
  await workspace.settle()
  pressKey(composer, 'Enter')
  // Sending reads the mentions first, so the thread opens a moment later.
  await until(() => thread() !== null)
  await workspace.settle()
}

/** A pointer event on `target` at a window point, with pointer capture stood in for. */
export function pointer(type: string, target: HTMLElement, at: Vector, init = {}) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerType: 'mouse',
      pointerId: 1,
      clientX: at.x,
      clientY: at.y,
      ...init
    })
  )
}

/** Presses `pin`, moves the pointer to `to` in steps and releases, as a drag of the pin does. */
export function dragPin(pin: HTMLElement, from: Vector, to: Vector) {
  stubPointerCapture(pin)
  pointer('pointerdown', pin, from)
  for (let step = 1; step <= 4; step++) {
    pointer('pointermove', pin, {
      x: from.x + ((to.x - from.x) * step) / 4,
      y: from.y + ((to.y - from.y) * step) / 4
    })
  }
  pointer('pointerup', pin, to)
  // The click a browser follows a release on the same element with.
  pin.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, clientX: to.x, clientY: to.y })
  )
}

/**
 * A press of a mouse button on the canvas, moved to `to` in steps and released, as the canvas
 * input hears it; `button` is 0 for the primary and 1 for the middle button, which pans.
 */
export function dragOnCanvas(canvas: HTMLElement, from: Vector, to: Vector, button: 0 | 1 = 0) {
  const buttons = button === 1 ? 4 : 1
  const mouse = (type: string, at: Vector, held: number) =>
    canvas.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button,
        buttons: held,
        clientX: at.x,
        clientY: at.y
      })
    )
  pointer('pointerdown', canvas, from, { button, buttons })
  mouse('mousedown', from, buttons)
  const steps = 4
  for (let step = 1; step <= steps; step++) {
    mouse(
      'mousemove',
      {
        x: from.x + ((to.x - from.x) * step) / steps,
        y: from.y + ((to.y - from.y) * step) / steps
      },
      buttons
    )
  }
  pointer('pointerup', canvas, to, { button, buttons: 0 })
  mouse('mouseup', to, 0)
}
