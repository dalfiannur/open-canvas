import { expectDefined } from '@open-pencil/test-support/assert'

import { pressKey } from '#tests/helpers/components/interact'
import type { MountedComponent } from '#tests/helpers/components/mount'

/** What a button is called: its label, else its text. */
function nameOf(element: Element): string {
  return element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''
}

/** The button whose name matches, such as a list row named by its property and what it holds. */
export function buttonMatching(root: ParentNode, name: RegExp): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find((element) =>
    name.test(nameOf(element))
  )
  if (!found) throw new Error(`No button matching ${String(name)}`)
  return found
}

/** The popup entry whose text matches, such as a `role=menuitem` of a menu in the page's popups. */
export function popupEntryMatching(role: string, name: RegExp): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>(`[role=${role}]`)].find((element) =>
    name.test(element.textContent?.trim() ?? '')
  )
  if (!found) throw new Error(`No ${role} matching ${String(name)}`)
  return found
}

/** A text field by its accessible name. */
export function textbox(root: ParentNode, name: string): HTMLInputElement {
  const found = [...root.querySelectorAll<HTMLInputElement>('input')].find(
    (element) => element.getAttribute('aria-label') === name
  )
  if (!found) throw new Error(`No text field named "${name}"`)
  return found
}

/** A checkbox by its accessible name. */
export function checkbox(root: ParentNode, name: string): HTMLElement {
  const found = [...root.querySelectorAll<HTMLElement>('[role=checkbox]')].find(
    (element) => element.getAttribute('aria-label') === name
  )
  if (!found) throw new Error(`No checkbox named "${name}"`)
  return found
}

/** Types `text` into a field as `fill` does: its draft is replaced and the field hears it. */
export async function fillInput(
  panel: MountedComponent,
  input: HTMLInputElement | HTMLTextAreaElement,
  text: string
): Promise<void> {
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await panel.settle()
}

/** Fills a field and commits it with Enter. */
export async function fillAndEnter(
  panel: MountedComponent,
  input: HTMLInputElement,
  text: string
): Promise<void> {
  await fillInput(panel, input, text)
  pressKey(input, 'Enter')
  await panel.settle()
}

/** Closes the open popover or menu with Escape, as the keyboard does. */
export async function pressEscape(panel: MountedComponent): Promise<void> {
  const target = expectDefined(document.activeElement ?? document.body, 'focused element')
  pressKey(target, 'Escape')
  await panel.settle()
}

/** Types `text` into a field and leaves it, which is when a `change` event commits it. */
export async function fillAndBlur(
  panel: MountedComponent,
  input: HTMLInputElement,
  text: string
): Promise<void> {
  await fillInput(panel, input, text)
  input.dispatchEvent(new Event('change', { bubbles: true }))
  input.blur()
  await panel.settle()
}

/** Whether a checkbox is checked. */
export function isChecked(box: Element): boolean {
  return box.getAttribute('aria-checked') === 'true'
}
