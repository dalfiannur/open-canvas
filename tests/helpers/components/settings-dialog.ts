import { expectDefined } from '@open-pencil/test-support/assert'
import { setLocale } from '@open-pencil/vue/i18n'

import { setActiveEditorStore } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import {
  settingsDialogOpen,
  settingsDialogSection,
  type SettingsSection
} from '@/app/settings/dialog'
import SettingsDialog from '@/components/settings/SettingsDialog.vue'

import { settleFully, pressMouse, typeIntoInput, wait } from '#tests/helpers/components/interact'
import { mountInStore, type MountedComponent } from '#tests/helpers/components/mount'

/** The element marked `data-test-id` in the page, which holds the dialog's portals too. */
export function testId(id: string): HTMLElement {
  return expectDefined(maybeTestId(id), `element with data-test-id "${id}"`)
}

/** The element marked `data-test-id`, or null while the page shows none. */
export function maybeTestId(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-test-id=${JSON.stringify(id)}]`)
}

/** What names a control: its `aria-label`, the element it names as its label, or a `<label for>`. */
function names(element: HTMLElement): string[] {
  const found: string[] = []
  const label = element.getAttribute('aria-label')
  if (label) found.push(label)
  for (const id of element.getAttribute('aria-labelledby')?.split(' ') ?? []) {
    const text = document.getElementById(id)?.textContent?.trim()
    if (text) found.push(text)
  }
  if (element.id) {
    for (const labelFor of document.querySelectorAll<HTMLElement>('label'))
      if (labelFor.getAttribute('for') === element.id)
        found.push(labelFor.textContent?.trim() ?? '')
  }
  return found
}

function matches(name: string | RegExp, found: string[], exact: boolean): boolean {
  if (typeof name !== 'string') return found.some((text) => name.test(text))
  return found.some((text) => (exact ? text === name : text.includes(name)))
}

/** The control with `role` whose accessible name is `name`; `exact` is a whole match, else a substring. */
export function controlNamed(
  role: string,
  name: string | RegExp,
  within: ParentNode = document.body,
  exact = true
): HTMLElement {
  const candidates = [...within.querySelectorAll<HTMLElement>(`[role=${role}]`)]
  const found = candidates.find((element) => matches(name, names(element), exact))
  if (!found) throw new Error(`No ${role} named ${String(name)}`)
  return found
}

/** Every control with `role` whose name matches, for what must be absent. */
export function controlsNamed(
  role: string,
  name: string | RegExp,
  within: ParentNode = document.body,
  exact = true
): HTMLElement[] {
  return [...within.querySelectorAll<HTMLElement>(`[role=${role}]`)].filter((element) =>
    matches(name, names(element), exact)
  )
}

/** A text field (or switch, or any control) by the label that names it, as Playwright's `getByLabel` does. */
export function fieldLabelled<T extends HTMLElement = HTMLInputElement>(
  label: string,
  within: ParentNode = document.body,
  exact = true
): T {
  const found = [
    ...within.querySelectorAll<HTMLElement>('input, textarea, select, button, [role]')
  ].find((element) => matches(label, names(element), exact))
  if (!found) throw new Error(`No field labelled "${label}"`)
  return found as T
}

/** The text a control's `aria-describedby` points at, joined as the accessibility tree reads it. */
export function accessibleDescription(element: HTMLElement): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
    .filter((text) => text !== '')
    .join(' ')
}

/** A button whose name matches, or undefined: for what may be absent, or named by a pattern. */
export function findButton(
  name: string | RegExp,
  within: ParentNode = document.body
): HTMLButtonElement | undefined {
  return [...within.querySelectorAll<HTMLButtonElement>('button')].find((element) => {
    const text = element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''
    return typeof name === 'string' ? text === name : name.test(text)
  })
}

type FetchHandler = (request: Request) => Response | Promise<Response>

/**
 * Answers the app's requests with `handler`, as a routed browser would, and keeps what was asked;
 * `restore` gives the real `fetch` back.
 */
export function stubFetch(handler: FetchHandler): { requests: Request[]; restore(): void } {
  const original = globalThis.fetch
  const requests: Request[] = []
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      // The page's abort signals are not Bun's, which its requests refuse.
      const request = new Request(input, { ...init, signal: undefined })
      requests.push(request.clone())
      return handler(request)
    },
    { preconnect: original.preconnect }
  )
  return {
    requests,
    restore() {
      globalThis.fetch = original
    }
  }
}

/** The settings row whose label or description reads `text`: the innermost one that holds it. */
export function settingsRow(text: string): HTMLElement {
  const rows = [...document.querySelectorAll<HTMLElement>('[data-slot=settings-row]')].filter(
    (row) => row.textContent?.includes(text)
  )
  const found = rows.find((row) => !rows.some((other) => other !== row && row.contains(other)))
  if (!found) throw new Error(`No settings row for "${text}"`)
  return found
}

/** The number input of a field in `within`, which a browser exposes as a spinbutton, by its name. */
export function spinbuttonIn(within: ParentNode, name: RegExp): HTMLInputElement | undefined {
  return [...within.querySelectorAll<HTMLInputElement>('input[type=number]')].find((input) =>
    name.test(input.getAttribute('aria-label') ?? '')
  )
}

/** What the page's open dialog says, whole. */
export function dialogText(): string {
  return maybeTestId('app-settings-dialog')?.textContent ?? ''
}

/** A page clone of the whole body's text, for what may appear in a portal or an alert. */
export function pageText(): string {
  return document.body.textContent ?? ''
}

/** Whether a switch (a Reka `role=switch` control) is on. */
export function isOn(control: HTMLElement): boolean {
  return control.getAttribute('aria-checked') === 'true'
}

/** What a select trigger shows as its chosen value. */
export function chosen(trigger: HTMLElement): string {
  return trigger.textContent?.trim() ?? ''
}

/** Clicks a control as a mouse does, then lets the page settle. */
export async function click(panel: MountedComponent, target: Element): Promise<void> {
  pressMouse(target)
  await settleFully(panel)
}

/** Types into a field as a person does, then lets the page settle. */
export async function fill(
  panel: MountedComponent,
  field: HTMLInputElement,
  text: string
): Promise<void> {
  field.focus()
  typeIntoInput(field, text)
  await panel.settle()
}

/** Clicks the button named `name`, then lets the page and what it awaits settle. */
export async function pressButton(panel: MountedComponent, name: string | RegExp): Promise<void> {
  expectDefined(findButton(name), `button ${String(name)}`).click()
  await wait(20)
  await settleFully(panel)
}

/** Lets the page settle until `done` holds, for what an async save or delete ends with. */
export async function settleUntil(
  panel: MountedComponent,
  done: () => boolean,
  timeoutMs = 15_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  await settleFully(panel)
  while (!done() && Date.now() < deadline) await settleFully(panel)
}

/** Types `text` into the field labelled `label`. */
export async function typeInField(
  panel: MountedComponent,
  label: string,
  text: string
): Promise<void> {
  typeIntoInput(fieldLabelled(label), text)
  // The form checks what was typed after Vue's tick.
  await settleFully(panel)
}

/** Makes `store`, or a new one, the app's active editor store, as the front tab of a window is. */
export function activateStore(store: EditorStore = createEditorStore()): EditorStore {
  setActiveEditorStore(store)
  return store
}

/** Gives the page's storage to the globals the app reads it from; `uninstallStorage` takes it away. */
export function installStorage(): void {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    // oxlint-disable-next-line @open-pencil/runtime/no-direct-storage-access -- Hands the page's storage to the app's globals.
    value: window.localStorage
  })
}

export function uninstallStorage(): void {
  Reflect.deleteProperty(globalThis, 'localStorage')
}

/** What the page's storage keeps under `key`, for what must be kept, or kept out of, storage. */
export function storedItem(key: string): string | null {
  // oxlint-disable-next-line @open-pencil/runtime/no-direct-storage-access -- Reads the persisted bytes the app wrote.
  return window.localStorage.getItem(key)
}

/** Every value in the page's storage. */
export function storedValues(): string[] {
  // oxlint-disable-next-line @open-pencil/runtime/no-direct-storage-access -- Reads the persisted bytes the app wrote.
  return Object.values(window.localStorage)
}

/** Opens Settings on `section`, as the app does for its menu, a shortcut or a link. */
export async function openSettings(
  section: SettingsSection = 'general',
  store = activateStore()
): Promise<MountedComponent> {
  const panel = await mountInStore(SettingsDialog, {}, store)
  settingsDialogSection.value = section
  settingsDialogOpen.value = true
  await settleFully(panel)
  return panel
}

/** Picks a page in Settings' sidebar. */
export async function openSettingsSection(
  panel: MountedComponent,
  section: SettingsSection
): Promise<void> {
  pressMouse(testId(`settings-section-${section}`))
  await settleFully(panel)
}

/** Closes Settings with Done, as a person does. */
export async function closeSettings(panel: MountedComponent): Promise<void> {
  testId('app-settings-done').click()
  await settleFully(panel)
  await wait(0)
}

/** Puts the language and Settings' own state back, for the next test of the file. */
export function resetSettingsState(): void {
  settingsDialogOpen.value = false
  settingsDialogSection.value = 'general'
  setLocale('en')
  // oxlint-disable-next-line @open-pencil/runtime/no-direct-storage-access -- Starts the next test from an empty device.
  window.localStorage.clear()
}
