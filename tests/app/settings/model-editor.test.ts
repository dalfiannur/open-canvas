import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { pressKey, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  fieldLabelled,
  fill,
  installStorage,
  maybeTestId,
  openSettings,
  resetSettingsState,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'

beforeAll(async () => {
  await installDom()
  installStorage()
})
afterAll(async () => {
  uninstallStorage()
  await uninstallDom()
})

let mounted: MountedComponent | undefined
afterEach(async () => {
  mounted?.unmount()
  mounted = undefined
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
  resetSettingsState()
})

async function press(panel: MountedComponent, target: Element): Promise<void> {
  // A mouse press focuses the control it presses.
  if (target instanceof HTMLElement) {
    target.focus()
    target.click()
  }
  await settleFully(panel)
  // The editor slides in and out of view, and unmounts once it has.
  await wait(100)
  await settleFully(panel)
}

/** The elements whose own text is `text`, as Playwright's exact `getByText` finds them. */
function textElements(root: ParentNode, text: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('*')].filter(
    (element) => element.children.length === 0 && element.textContent?.trim() === text
  )
}

/** Whether nothing hides `element`: a `display: none` or inert ancestor does, as a covered list is. */
function shown(element: HTMLElement): boolean {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node.style.display === 'none' || node.hasAttribute('inert')) return false
  }
  return true
}

/** What an element is, briefly: a failed comparison of whole DOM nodes takes minutes to print. */
function describe(element: Element | null): string {
  if (!element) return 'nothing'
  return `${element.tagName.toLowerCase()} ${element.getAttribute('data-test-id') ?? element.getAttribute('data-provider') ?? element.textContent?.trim().slice(0, 30) ?? ''}`
}

function focused(): string {
  return describe(document.activeElement)
}

const alertDialogs = () =>
  [...document.querySelectorAll('[role=alertdialog]')].map((dialog) =>
    dialog.getAttribute('data-state')
  )

test('model editing keeps the Settings shell stable and isolates the form', async () => {
  const panel = (mounted = await openSettings('ai'))
  await press(panel, testId('settings-add-model'))
  const editor = testId('settings-model-editor')
  expect(editor).toBeDefined()
  const chat = textElements(testId('app-settings-dialog'), 'Chat')
  expect(chat.length).toBeGreaterThan(0)
  expect(chat.some(shown)).toBe(false)
  expect(
    [...testId('app-settings-dialog').querySelectorAll('button')].filter(
      (candidate) => candidate.textContent?.trim() === 'Back'
    )
  ).toHaveLength(0)
  expect(testId('settings-breadcrumb').textContent).toMatch(/Settings\s*Models\s*Add model/)
  expect(maybeTestId('app-settings-done') === null).toBe(true)

  // An untouched form goes back through the breadcrumb without asking.
  await press(panel, testId('settings-editor-back'))
  expect(maybeTestId('settings-model-editor') === null).toBe(true)
  expect(alertDialogs()).toEqual([])
  expect(maybeTestId('settings-breadcrumb') === null).toBe(true)
  await press(panel, testId('settings-add-model'))
  expect(maybeTestId('settings-model-editor') !== null).toBe(true)
  // So does its page, picked again in the sidebar.
  await press(panel, testId('settings-section-ai'))
  expect(maybeTestId('settings-model-editor') === null).toBe(true)
  expect(alertDialogs()).toEqual([])
  await press(panel, testId('settings-add-model'))
  const openrouter = expectDefined(
    testId('settings-model-editor').querySelector<HTMLElement>('[data-provider="openrouter"]')
  )
  await press(panel, openrouter)

  // Accidental dismissal must not throw away an in-progress profile.
  await fill(panel, fieldLabelled('Name', testId('settings-model-editor')), 'Draft profile')
  pressKey(document.body, 'Escape')
  await settleFully(panel)
  expect(alertDialogs()).toEqual(['open'])
  await press(panel, button(document.body, 'Keep editing'))
  expect(maybeTestId('settings-model-editor') !== null).toBe(true)
  await press(panel, testId('settings-section-ai'))
  expect(alertDialogs()).toEqual(['open'])
  await press(panel, button(document.body, 'Keep editing'))
  expect(maybeTestId('settings-model-editor') !== null).toBe(true)
  await press(panel, button(testId('settings-model-editor'), 'Cancel'))
  expect(maybeTestId('settings-model-editor') === null).toBe(true)
  expect(maybeTestId('app-settings-done') !== null).toBe(true)
}, 30_000)

test('model editing restores focus across repeated transitions', async () => {
  const panel = (mounted = await openSettings('ai'))
  const add = testId('settings-add-model')
  for (let attempt = 0; attempt < 3; attempt++) {
    await press(panel, add)
    const editor = testId('settings-model-editor')
    // A new model opens on its first provider choice.
    expect(focused()).toBe(describe(editor.querySelector('[data-provider]')))
    await press(panel, button(editor, 'Cancel'))
    expect(focused()).toBe(describe(add))
    expect(testId('app-settings-dialog').querySelectorAll('[role=tabpanel]')).toHaveLength(1)
  }
  await press(panel, testId('app-settings-done'))
  expect(maybeTestId('app-settings-dialog') === null).toBe(true)
}, 30_000)
