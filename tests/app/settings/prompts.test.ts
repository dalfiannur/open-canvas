import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { cursorToEnd, editorViewNamed, typeText } from '#tests/helpers/components/code-editor'
import { pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  installStorage,
  openSettings,
  resetSettingsState,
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

async function openTitlePrompt() {
  const panel = (mounted = await openSettings('prompts'))
  const editor = editorViewNamed('Chat titles')
  cursorToEnd(editor.view)
  // Enter starts a new line, where the template is typed.
  editor.view.dispatch(editor.view.state.replaceSelection('\n'), { userEvent: 'input' })
  return { panel, ...editor }
}

/** The completion list's entries, which the editor draws as a listbox. */
function completionOptions(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role=listbox] [role=option]')]
}

async function optionFor(panel: MountedComponent, label: string): Promise<HTMLElement> {
  // Completion reads Knap's tokenizer, which loads on first use.
  for (let attempt = 0; attempt < 50; attempt++) {
    const found = completionOptions().find((option) => option.textContent?.includes(label))
    if (found) return found
    await wait(20)
    await panel.settle()
  }
  throw new Error(`No completion offered "${label}"`)
}

/** Picks a completion as a mouse does: the list applies it on the press. */
function pick(option: HTMLElement): void {
  option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
}

test('a template completes the variables its prompt offers, and filters after a pipe', async () => {
  const { panel, view } = await openTitlePrompt()

  typeText(view, '{{ re')
  pick(await optionFor(panel, 'request'))
  expect(view.state.doc.toString()).toContain('{{ request}}')

  typeText(view, ' | uppe')
  pick(await optionFor(panel, 'upper'))
  expect(view.state.doc.toString()).toContain('{{ request | upper}}')
})

test('a prompt lists what its variables hold and the text they fill, and a click writes one in', async () => {
  const { panel, view, content } = await openTitlePrompt()
  // The Chat titles prompt's section.
  const region = expectDefined(document.querySelector<HTMLElement>('[data-prompt="title"]'))

  pressMouse(button(region, 'Variables and preview'))
  await settleFully(panel)
  const request = expectDefined(
    [...region.querySelectorAll<HTMLButtonElement>('button')].find((candidate) =>
      candidate.textContent?.trim().startsWith('request')
    )
  )
  const sample = /"(.+)"$/.exec(request.textContent?.trim() ?? '')?.[1] ?? ''
  expect(sample).toBeTruthy()
  // The preview fills the template once Knap has loaded.
  const preview = expectDefined(region.querySelector('[data-test-id=settings-prompt-preview]'))
  const filled = () => preview.textContent?.includes(sample)
  for (let attempt = 0; attempt < 50 && !filled(); attempt++) {
    await wait(20)
    await panel.settle()
  }
  expect(preview.textContent).toContain(sample)
  request.click()
  await settleFully(panel)

  expect(document.activeElement === content).toBe(true)
  expect(view.state.doc.toString()).toMatch(/\{\{ request \}\}\s*$/)
})
