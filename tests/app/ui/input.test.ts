import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h, ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'

import { typeIntoInput } from '#tests/helpers/components/interact'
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

type SearchHandle = { focus: () => void; select: () => void }

/** A search field with a clear action that appears once it holds text, beside a plain and a disabled one. */
const Search = defineComponent({
  setup() {
    const search = ref<SearchHandle | null>(null)
    const query = ref('')
    const text = ref('Editable text')
    function clear() {
      query.value = ''
      search.value?.focus()
    }
    return () =>
      h('div', [
        h(AppInput, {
          modelValue: text.value,
          'onUpdate:modelValue': (next: string) => (text.value = next),
          ariaLabel: 'Plain input'
        }),
        h(
          AppInput,
          {
            ref: search,
            modelValue: query.value,
            'onUpdate:modelValue': (next: string) => (query.value = next),
            type: 'search',
            name: 'search',
            ariaLabel: 'Search files',
            density: 'comfortable'
          },
          {
            leading: () => h('span', 'icon'),
            trailing: query.value
              ? () => h(IconButton, { label: 'Clear search', onClick: clear })
              : undefined
          }
        ),
        h(AppButton, { onClick: () => search.value?.focus() }, () => 'Focus search'),
        h(AppButton, { onClick: () => search.value?.select() }, () => 'Select search text'),
        h(AppInput, { modelValue: text.value, ariaLabel: 'Disabled input', disabled: true })
      ])
  }
})

function field(root: ParentNode, name: string): HTMLInputElement {
  const found = root.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)
  if (!found) throw new Error(`No input named "${name}"`)
  return found
}

test('adorned search takes text, clears through its trailing action, and forwards native attributes', async () => {
  const panel = await mountInStore(Search)
  mounted = panel
  const search = field(panel.root, 'Search files')
  expect(search.getAttribute('name')).toBe('search')
  expect(search.type).toBe('search')
  expect(panel.root.querySelector('[aria-label="Clear search"]')).toBeNull()

  typeIntoInput(search, 'Design system')
  await panel.settle()
  expect(search.value).toBe('Design system')

  button(panel.root, 'Clear search').click()
  await panel.settle()
  expect(search.value).toBe('')
  expect(document.activeElement).toBe(search)
  // The action leaves with the text it cleared.
  expect(panel.root.querySelector('[aria-label="Clear search"]')).toBeNull()

  typeIntoInput(search, 'Second search')
  await panel.settle()
  expect(search.value).toBe('Second search')

  search.blur()
  button(panel.root, 'Focus search').click()
  await panel.settle()
  expect(document.activeElement).toBe(search)

  button(panel.root, 'Select search text').click()
  await panel.settle()
  expect([search.selectionStart, search.selectionEnd]).toEqual([0, 'Second search'.length])

  expect(field(panel.root, 'Disabled input').disabled).toBe(true)
  const plain = field(panel.root, 'Plain input')
  typeIntoInput(plain, 'Updated')
  await panel.settle()
  expect(plain.value).toBe('Updated')
})

test('conditional trailing content keeps the input focused and its text while typing', async () => {
  const Conditional = defineComponent({
    setup() {
      const value = ref('')
      return () =>
        h(
          AppInput,
          {
            modelValue: value.value,
            'onUpdate:modelValue': (next: string) => (value.value = next),
            ariaLabel: 'Conditional trailing input'
          },
          value.value
            ? {
                trailing: () => h(IconButton, { label: 'Clear', onClick: () => (value.value = '') })
              }
            : {}
        )
    }
  })
  const panel = await mountInStore(Conditional)
  mounted = panel
  const first = field(panel.root, 'Conditional trailing input')
  first.focus()
  let typed = ''
  for (const character of 'Continuous typing') {
    typed += character
    const input = field(panel.root, 'Conditional trailing input')
    typeIntoInput(input, typed)
    await panel.settle()
    // Adding the trailing action wraps the input; the same element must survive and keep focus.
    expect(field(panel.root, 'Conditional trailing input')).toBe(first)
    expect(document.activeElement).toBe(first)
  }
  expect(first.value).toBe('Continuous typing')
  expect(panel.root.querySelector('[aria-label="Clear"]')).not.toBeNull()
})
