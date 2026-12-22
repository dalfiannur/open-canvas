import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { activeTab, createHomeTab, createTab } from '@/app/tabs'

import { removeAllTabs, tabCloseButton, tabItem } from '#tests/helpers/components/app/shell'
import { HomeWindow, isHidden } from '#tests/helpers/components/home'
import { pressKey, pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { settleUntil, testId } from '#tests/helpers/components/settings-dialog'

beforeAll(installDom)
afterAll(async () => {
  await wait(50)
  await uninstallDom()
})

let mounted: MountedComponent | undefined
// Files that ran before leave their tabs behind; the counts below are of these tabs alone.
beforeEach(removeAllTabs)
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  removeAllTabs()
})

/** Home, a document tab and a New tab after it, in front, as the app has them once + is pressed. */
async function documentAndNewTab() {
  createHomeTab()
  createTab()
  const window = await mountInStore(HomeWindow)
  mounted = window
  pressMouse(testId('tabbar-new'))
  await settleFully(window)
  const tabs = () => [...window.root.querySelectorAll<HTMLElement>('[data-test-id=tabbar-tab]')]
  expect(tabs()).toHaveLength(3)
  return { window, tabs }
}

test('keyboard switches document tabs and middle-click closes an inactive tab', async () => {
  const { window, tabs } = await documentAndNewTab()
  const [first, last] = [tabs()[1], tabs()[2]]
  first.focus()
  pressKey(first, 'ArrowRight')
  await settleFully(window)
  expect(document.activeElement).toBe(last)
  expect(last.getAttribute('aria-selected')).toBe('true')

  tabItem(first).dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1 })
  )
  await settleUntil(window, () => tabs().length === 2)
  expect(tabs()).toHaveLength(2)
  expect(isHidden(testId('recent-files-home'))).toBe(false)
})

test('closing an inactive document tab does not select it', async () => {
  const { window, tabs } = await documentAndNewTab()
  expect(tabs().at(-1)?.getAttribute('aria-selected')).toBe('true')

  pressMouse(tabCloseButton(tabs()[1]))
  await settleUntil(window, () => tabs().length === 2)

  expect(tabs()).toHaveLength(2)
  expect(activeTab.value?.kind).toBe('new-file')
  expect(isHidden(testId('recent-files-home'))).toBe(false)
})
