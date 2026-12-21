import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { defineComponent, h, ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppConfirmationDialog from '@/components/ui/dialog/AppConfirmationDialog.vue'
import { useHeldContent } from '@/components/ui/overlay/held'

import { pressMouse, settleFully } from '#tests/helpers/components/interact'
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
let animation: HTMLStyleElement | undefined
afterEach(() => {
  animation?.remove()
  animation = undefined
  mounted?.unmount()
  mounted = undefined
})

interface Removal {
  name: string
  unsaved: boolean
}

/** A confirmation whose `open` follows a target that closing clears, as a list's remove action does. */
const Removals = defineComponent({
  setup() {
    const removing = ref<Removal | null>(null)
    const shown = useHeldContent(removing)
    return () => [
      h('div', [
        h(
          AppButton,
          { onClick: () => (removing.value = { name: 'Alpha', unsaved: true }) },
          () => 'Remove Alpha'
        ),
        h(
          AppButton,
          { onClick: () => (removing.value = { name: 'Beta', unsaved: false }) },
          () => 'Remove Beta'
        )
      ]),
      h(AppConfirmationDialog, {
        open: removing.value !== null,
        tone: 'danger',
        heading: `Remove ${shown.value?.name ?? ''}`,
        description: shown.value?.unsaved
          ? 'Unsaved changes will be lost.'
          : 'This cannot be undone.',
        cancelLabel: 'Cancel',
        confirmLabel: shown.value?.unsaved ? 'Discard and remove' : 'Remove',
        'onUpdate:open': (open: boolean) => {
          if (!open) removing.value = null
        }
      })
    ]
  }
})

/** Gives a closing overlay an exit animation, which Reka keeps it mounted for until it ends. */
const ANIMATION = 'overlay-out'
function animateClosing(): void {
  animation = document.createElement('style')
  animation.textContent = `[data-state="closed"] { animation-name: ${ANIMATION}; animation-duration: 1s; }`
  document.head.append(animation)
}

/** The browser's word that the exit animation of the dialog is over. */
function endAnimation(): void {
  dialog()?.dispatchEvent(
    new AnimationEvent('animationend', { animationName: ANIMATION, bubbles: true })
  )
}

const dialog = () => document.querySelector<HTMLElement>('[role=alertdialog]')
/** What the dialog shows now: its words, spaced as read. */
const shown = () => dialog()?.textContent.replace(/\s+/g, ' ').trim()

async function open(label: string) {
  mounted = mounted ?? (await mountInStore(Removals))
  const page = mounted
  pressMouse(button(page.root, label))
  await settleFully(page)
  return page
}

test('a targeted confirmation keeps its content while it animates closed', async () => {
  animateClosing()
  const page = await open('Remove Alpha')
  const opened = shown()
  expect(opened).toContain('Remove Alpha')
  expect(opened).toContain('Unsaved changes will be lost.')

  pressMouse(button(document.body, 'Cancel'))
  await settleFully(page)

  // The target is cleared; the dialog is still leaving, and still names what it asked about.
  expect(shown()).toBe(opened)
  expect(dialog()?.getAttribute('data-state')).toBe('closed')

  // The exit animation ends, and the dialog goes.
  endAnimation()
  await settleFully(page)
  expect(dialog()).toBeNull()
})

test('a targeted confirmation names the target it was last opened for', async () => {
  animateClosing()
  const page = await open('Remove Alpha')
  pressMouse(button(document.body, 'Cancel'))
  await settleFully(page)
  endAnimation()
  await settleFully(page)

  await open('Remove Beta')

  expect(shown()).toContain('Remove Beta')
  expect(shown()).toContain('This cannot be undone.')
  expect(shown()).not.toContain('Alpha')
})
