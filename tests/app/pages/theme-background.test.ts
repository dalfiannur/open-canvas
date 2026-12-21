import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'
import { DEFAULT_THEME } from '@/app/settings/theme'
import { setAppTheme } from '@/app/shell/theme'
import { createDocumentTab, getTabsSnapshot } from '@/app/tabs'

import { removeAllTabs } from '#tests/helpers/components/app-shell'
import { wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'

// Recorded in Figma desktop 126: a page made in the dark theme is #1E1E1E, in the light one #F5F5F5.
const DARK = 0x1e / 255
const LIGHT = 0.96

beforeAll(installDom)
afterAll(uninstallDom)
afterEach(() => {
  setAppTheme(DEFAULT_THEME)
  removeAllTabs()
})

describe('the page background a new document starts with', () => {
  test('a new document and its new pages take the dark page in the dark theme', async () => {
    setAppTheme('dark')
    const store = createEditorStore()
    expect(store.state.pageColor.r).toBeCloseTo(DARK, 3)

    const pageId = store.addPage()
    await wait(20)
    expect(store.state.currentPageId).toBe(pageId)
    expect(store.state.pageColor.r).toBeCloseTo(DARK, 3)
  })

  test('the light theme starts documents and their new pages on the light page', async () => {
    setAppTheme('light')
    const store = createEditorStore()
    expect(store.state.pageColor.r).toBeCloseTo(LIGHT, 3)

    const pageId = store.addPage()
    await wait(20)
    expect(store.state.currentPageId).toBe(pageId)
    expect(store.state.pageColor.r).toBeCloseTo(LIGHT, 3)
  })

  test('a design started from Home takes the page of the theme', () => {
    setAppTheme('dark')
    createDocumentTab('design')
    expect(getTabsSnapshot().at(-1)?.store.state.pageColor.r).toBeCloseTo(DARK, 3)

    setAppTheme('light')
    createDocumentTab('design')
    expect(getTabsSnapshot().at(-1)?.store.state.pageColor.r).toBeCloseTo(LIGHT, 3)
  })
})
