import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'
import { repoPath } from '@open-pencil/test-support/paths'

import { setActiveEditorStore, useActiveEditorStoreRef } from '@/app/editor/active-store'
import { createEditorStore } from '@/app/editor/session/create'
import { setAppTheme, useAppTheme } from '@/app/shell/theme'

import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

const activeStore = useActiveEditorStoreRef()
const storeBefore = activeStore.value
let ruler: HTMLStyleElement | undefined
afterEach(() => {
  activeStore.value = storeBefore
  ruler?.remove()
  ruler = undefined
  setAppTheme('auto')
})

/**
 * The canvas rulers' colours as the token stylesheet gives them: the dark ones on the root and the
 * light ones under `data-theme='light'`. A test window loads no stylesheet, and Tailwind's
 * `@theme` block, which holds the dark tokens, is no CSS a window resolves, so each value is read
 * from the tokens file, in the order it lists them: dark, then light.
 */
async function loadRulerTokens() {
  const css = await Bun.file(repoPath('packages/theme/src/tokens.css')).text()
  const values = [...css.matchAll(/--color-ruler-(?:bg|tick|text): ([^;]+);/g)].map(
    (match) => match[1]
  )
  const [darkBg, darkTick, darkText, lightBg, lightTick, lightText] = values
  ruler = document.createElement('style')
  ruler.textContent = `
    :root { --color-ruler-bg: ${darkBg}; --color-ruler-tick: ${darkTick}; --color-ruler-text: ${darkText}; }
    html[data-theme='light'] { --color-ruler-bg: ${lightBg}; --color-ruler-tick: ${lightTick}; --color-ruler-text: ${lightText}; }
  `
  document.head.append(ruler)
}

test('rulers follow the active theme', async () => {
  await loadRulerTokens()
  const store = createEditorStore()
  setActiveEditorStore(store)
  let theme: ReturnType<typeof useAppTheme> | undefined
  const Host = defineComponent({
    setup() {
      theme = useAppTheme()
      return () => h('div')
    }
  })
  const panel = await mountInStore(Host, {}, store)
  const rootTheme = () => document.documentElement.dataset.theme

  theme?.setTheme('dark')
  await panel.settle()
  expect(rootTheme()).toBe('dark')
  const dark = expectDefined(store.state.rulerTheme, 'dark ruler theme')

  // The app's own theme setting, so its watcher applies it and pushes the ruler theme to the
  // active editor.
  theme?.setTheme('light')
  await panel.settle()
  await panel.settle()
  expect(rootTheme()).toBe('light')
  expect(store.state.theme).toBe('light')
  // The canvas's ruler theme tracks the light tokens, not the dark fallback.
  const light = expectDefined(store.state.rulerTheme, 'light ruler theme')
  expect(light.background).not.toEqual(dark.background)
  expect(light.tick).not.toEqual(dark.tick)
  expect(light.text).not.toEqual(dark.text)

  panel.unmount()
})
