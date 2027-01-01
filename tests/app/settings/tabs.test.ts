import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h, provide } from 'vue'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'

import { expectDefined } from '@open-pencil/test-support/assert'

import { settingsDialogOpen, settingsDialogSection } from '@/app/settings/dialog'
import SettingsDialog from '@/components/settings/SettingsDialog.vue'

import { pressKey, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import type { MountedComponent } from '#tests/helpers/components/mount'
import { testId } from '#tests/helpers/components/settings-dialog'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(async () => {
  mounted?.unmount()
  mounted = undefined
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
  settingsDialogOpen.value = false
  settingsDialogSection.value = 'general'
})

/** The Storage page, one of the tabs the keyboard walks through, navigates through the app's router. */
const SettingsWithRouter = defineComponent({
  setup() {
    provide(
      routerKey,
      createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:rest(.*)*', component: { render: () => null } }]
      })
    )
    return () => h(SettingsDialog)
  }
})

/** The test id of the focused element: a failed comparison of whole DOM nodes takes minutes to print. */
function focusedTestId(): string | null {
  return document.activeElement?.getAttribute('data-test-id') ?? null
}

test('settings tabs associate panels and support vertical keyboard navigation', async () => {
  settingsDialogOpen.value = true
  const panel = (mounted = await mountInStore(SettingsWithRouter))
  await settleFully(panel)
  const dialog = testId('app-settings-dialog')
  const general = testId('settings-section-general')
  expect(general.getAttribute('aria-selected')).toBe('true')
  general.focus()
  pressKey(general, 'ArrowDown')
  await settleFully(panel)
  const editor = testId('settings-section-editor')
  expect(focusedTestId()).toBe(editor.getAttribute('data-test-id'))
  expect(testId('settings-editor-panel')).toBeDefined()

  // Group headings sit between the tabs without taking a stop.
  // Each press is on the tab named, as a person's is on the tab that has focus.
  for (const [from, next] of [
    ['editor', 'fonts'],
    ['fonts', 'storage'],
    ['storage', 'notifications'],
    ['notifications', 'ai']
  ] as const) {
    pressKey(testId(`settings-section-${from}`), 'ArrowDown')
    await settleFully(panel)
    expect(focusedTestId()).toBe(`settings-section-${next}`)
  }
  const ai = testId('settings-section-ai')
  expect(ai.getAttribute('aria-selected')).toBe('true')
  const panels = dialog.querySelectorAll('[role=tabpanel]')
  expect(panels).toHaveLength(1)
  expect(testId('settings-ai-panel')).toBeDefined()
  expect(expectDefined(panels[0]).getAttribute('aria-labelledby')).toBe(ai.getAttribute('id'))

  pressKey(ai, 'Home')
  await settleFully(panel)
  expect(focusedTestId()).toBe(general.getAttribute('data-test-id'))
  expect(testId('settings-general-panel')).toBeDefined()
  pressKey(general, 'End')
  await settleFully(panel)
  expect(focusedTestId()).toBe(testId('settings-section-diagnostics').getAttribute('data-test-id'))
})
