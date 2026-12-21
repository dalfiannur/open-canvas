import { expectDefined } from '@open-pencil/test-support/assert'

import type { MountedComponent } from '#tests/helpers/components/mount'
import { popupEntry } from '#tests/helpers/components/query'

const MOUSE = { button: 0, ctrlKey: false, pointerType: 'mouse', bubbles: true, cancelable: true }

/** Resolves after `ms` of real time, for what runs on a timer: an opened input, a tooltip's delay. */
export function wait(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })
}

/** Lets Vue patch, then the timers Reka UI's popups defer to, such as a menu's focus handoff. */
export async function settleFully(panel: Pick<MountedComponent, 'settle'>): Promise<void> {
  await panel.settle()
  await wait(20)
  await panel.settle()
}

/** Types `text` into an input or text area as a person does: its value changes and an `input` event follows. */
export function typeIntoInput(input: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/**
 * Presses `code` on `target`, as a keyboard does: `code` is the physical key the app's fields
 * read, `init` adds modifiers or overrides the event's `key`. Returns the key's press, whose
 * `defaultPrevented` says whether a handler took it.
 */
export function pressKey(
  target: Element,
  code: string,
  init: KeyboardEventInit = {}
): KeyboardEvent {
  const event = { code, key: code, bubbles: true, cancelable: true, ...init }
  const down = new KeyboardEvent('keydown', event)
  target.dispatchEvent(down)
  target.dispatchEvent(new KeyboardEvent('keyup', event))
  return down
}

/**
 * A full press of the mouse on `target`: pointer and mouse events, then the click. Reka's tabs
 * switch on the mouse press and its triggers on the click, so `.click()` alone reaches only some.
 */
export function pressMouse(target: Element): void {
  const init = { bubbles: true, cancelable: true, button: 0, pointerId: 1, isPrimary: true }
  target.dispatchEvent(new PointerEvent('pointerdown', init))
  target.dispatchEvent(new MouseEvent('mousedown', init))
  target.dispatchEvent(new PointerEvent('pointerup', init))
  target.dispatchEvent(new MouseEvent('mouseup', init))
  target.dispatchEvent(new MouseEvent('click', init))
}

/** Opens a number field the way focusing it does, and returns the input it shows. */
export async function openNumberField(
  panel: Pick<MountedComponent, 'settle'>,
  field: HTMLElement
): Promise<HTMLInputElement> {
  if (!field.querySelector('input')) {
    field.focus()
    await panel.settle()
  }
  return expectDefined(field.querySelector('input'), 'number field input')
}

/** Types `text` into an open number field without committing it. */
export async function typeNumberField(
  panel: Pick<MountedComponent, 'settle'>,
  field: HTMLElement,
  text: string
): Promise<HTMLInputElement> {
  const input = await openNumberField(panel, field)
  typeIntoInput(input, text)
  await panel.settle()
  return input
}

/** Types `text` into a number field and ends the edit with `key`: Enter commits, Escape reverts. */
export async function enterNumberField(
  panel: Pick<MountedComponent, 'settle'>,
  field: HTMLElement,
  text: string,
  key: 'Enter' | 'Escape' = 'Enter'
): Promise<void> {
  const input = await typeNumberField(panel, field, text)
  pressKey(input, key)
  await panel.settle()
}

/** Leaves the open input as a click elsewhere does. */
export async function blurInput(panel: MountedComponent, input: HTMLInputElement): Promise<void> {
  input.blur()
  await panel.settle()
}

/**
 * Opens a Reka UI select, menu or popover trigger as a mouse does: a select or dropdown menu opens
 * on the press, a popover or plain menu button on the click that follows.
 */
export async function openPopup(
  panel: Pick<MountedComponent, 'settle'>,
  trigger: HTMLElement
): Promise<void> {
  trigger.dispatchEvent(new PointerEvent('pointerdown', MOUSE))
  await panel.settle()
  if (trigger.getAttribute('aria-expanded') !== 'true')
    trigger.dispatchEvent(new MouseEvent('click', MOUSE))
  await settleFully(panel)
}

/** Chooses the option `name` of a select as a mouse does: press its trigger, release on the option. */
export async function chooseOption(
  panel: Pick<MountedComponent, 'settle'>,
  trigger: HTMLElement,
  name: string
): Promise<void> {
  await openPopup(panel, trigger)
  const option = popupEntry('option', name)
  for (const type of ['pointerdown', 'pointerup', 'click'])
    option.dispatchEvent(new PointerEvent(type, MOUSE))
  await settleFully(panel)
}
