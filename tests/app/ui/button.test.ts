import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'

import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** The utility classes a button carries, which Tailwind turns into its `white-space` in a browser. */
function classes(element: HTMLElement): string[] {
  return element.className.split(/\s+/)
}

test('action buttons keep labels on one line unless a caller asks to wrap them', async () => {
  const Fixture = defineComponent({
    render: () =>
      h('div', [
        h(AppButton, { variant: 'outline', ui: { base: 'w-16' } }, () => '保存设置'),
        h(
          AppButton,
          { variant: 'outline', ui: { base: 'h-auto w-32 whitespace-normal py-2' } },
          () => 'A deliberately wrapping action label'
        )
      ])
  })
  const panel = await mountInStore(Fixture)
  mounted = panel

  const single = classes(button(panel.root, '保存设置'))
  expect(single).toContain('whitespace-nowrap')
  expect(single).toContain('w-16')

  // The caller's class replaces the button's own rather than sitting beside it, where either could win.
  const wrapping = classes(button(panel.root, 'A deliberately wrapping action label'))
  expect(wrapping).toContain('whitespace-normal')
  expect(wrapping).not.toContain('whitespace-nowrap')
})
