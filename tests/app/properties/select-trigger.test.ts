import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h, ref } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import {
  installDom,
  mountInStore,
  uninstallDom,
  type MountedComponent
} from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** What a popup renders once it has opened or closed; it is not there in the key press's own tick. */
async function eventually<T>(read: () => T, done: (value: T) => boolean): Promise<T> {
  let value = read()
  for (let attempt = 0; attempt < 50; attempt++) {
    if (done(value)) break
    await Bun.sleep(10)
    value = read()
  }
  return value
}

function options(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role=option]')]
}

function press(target: HTMLElement, key: string): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true })
  )
}

test.each([false, true])(
  'Select trigger preserves keyboard selection (custom icon: %p)',
  async (custom) => {
    const value = ref('first')
    const disabled = ref(false)
    const Fixture = defineComponent({
      render: () =>
        h(
          AppSelect,
          {
            modelValue: value.value,
            disabled: disabled.value,
            'data-command': 'choose-test-style',
            'onUpdate:modelValue': (next: string) => {
              value.value = next
            },
            label: 'Choose style',
            options: [
              { value: 'first', label: 'First' },
              { value: 'second', label: 'Second' }
            ]
          },
          custom ? { trigger: () => h(IconButton, { label: 'Choose style' }) } : undefined
        )
    })
    const panel = await mountInStore(Fixture)
    mounted = panel

    const triggers = [
      ...panel.root.querySelectorAll<HTMLElement>('[role=combobox][aria-label="Choose style"]')
    ]
    expect(triggers).toHaveLength(1)
    const trigger = expectDefined(triggers[0], 'trigger')
    expect(panel.root.querySelectorAll('button button')).toHaveLength(0)

    trigger.focus()
    press(trigger, 'Enter')
    const open = await eventually(options, (found) => found.length > 0)
    const second = expectDefined(
      open.find((option) => option.textContent?.trim() === 'Second'),
      'Second option'
    )
    second.focus()
    press(second, 'Enter')
    await eventually(
      () => value.value,
      (current) => current === 'second'
    )
    expect(value.value).toBe('second')
    await eventually(options, (found) => found.length === 0)
    expect(document.activeElement).toBe(trigger)

    press(trigger, 'Enter')
    await eventually(options, (found) => found.length > 0)
    press(expectDefined(document.activeElement, 'focused option') as HTMLElement, 'Escape')
    await eventually(options, (found) => found.length === 0)
    expect(document.activeElement).toBe(trigger)
    if (!custom) expect(trigger.textContent?.trim()).toBe('Second')
    expect(trigger.getAttribute('data-command')).toBe('choose-test-style')

    disabled.value = true
    await panel.settle()
    expect(trigger.hasAttribute('disabled')).toBe(true)
    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await Bun.sleep(30)
    expect(options()).toHaveLength(0)
  }
)
