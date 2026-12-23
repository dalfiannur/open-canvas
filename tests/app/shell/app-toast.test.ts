import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { ToastProvider, ToastViewport } from 'reka-ui'
import { computed, defineComponent, h, ref } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import AppToast from '@/components/ui/feedback/AppToast.vue'
import type { ProgressAmount } from '@/components/ui/feedback/progress'
import type { ToastProps } from '@/components/ui/feedback/toast'

import { settleFully } from '#tests/helpers/components/interact'
import { installDom, mountInStore, uninstallDom } from '#tests/helpers/components/mount'
import type { MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'

beforeAll(installDom)
afterAll(uninstallDom)

let mounted: MountedComponent | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

/** A toast in its provider, which a toast needs to render and where the viewport receives it. */
function inProvider(toast: () => ReturnType<typeof h>) {
  return defineComponent({
    setup: () => () => h(ToastProvider, { swipeDirection: 'up' }, () => [toast(), h(ToastViewport)])
  })
}

async function showToast(props: ToastProps): Promise<HTMLElement> {
  mounted = await mountInStore(inProvider(() => h(AppToast, props)))
  await settleFully(mounted)
  return slot()
}

function slot(): HTMLElement {
  return expectDefined(document.querySelector<HTMLElement>('[data-slot="toast"]'), 'toast')
}

const label = (toast: HTMLElement) =>
  toast.querySelector('[data-slot="progress-label"]')?.textContent?.trim()
const bar = (toast: HTMLElement) => toast.querySelector('[role=progressbar]')

test('determinate progress exposes its value and bar width', async () => {
  const toast = await showToast({
    message: 'Downloading Open Canvas 0.15.2',
    progress: { value: 10_100_000, max: 24_000_000 },
    progressLabel: '42% · 9.6 MiB of 22.9 MiB',
    duration: 0
  })

  expect(toast.getAttribute('data-progress')).toBe('determinate')
  expect(label(toast)).toBe('42% · 9.6 MiB of 22.9 MiB')
  const progressbar = expectDefined(bar(toast), 'progressbar')
  expect(progressbar.getAttribute('aria-valuenow')).toBe('42')
  expect(progressbar.getAttribute('aria-valuemin')).toBe('0')
  expect(progressbar.getAttribute('aria-valuemax')).toBe('100')
  expect(toast.querySelector('[data-slot="progress-fill"]')?.getAttribute('style') ?? '').toMatch(
    /width: 42%/
  )
})

test('progress without a known total stays indeterminate', async () => {
  const toast = await showToast({
    message: 'Downloading Open Canvas 0.15.2',
    progress: { value: 4_400_000 },
    progressLabel: '4.2 MiB downloaded',
    duration: 0
  })

  expect(toast.getAttribute('data-progress')).toBe('indeterminate')
  expect(bar(toast)?.getAttribute('aria-valuenow') ?? '').not.toMatch(/\d/)
  expect(label(toast)).toBe('4.2 MiB downloaded')
})

test('an action toast renders its action and reports its press', async () => {
  let pressed = 0
  mounted = await mountInStore(
    inProvider(() =>
      h(AppToast, {
        message: 'Design file moved to Trash.',
        actionLabel: 'Undo',
        duration: 0,
        onAction: () => (pressed += 1)
      })
    )
  )
  await settleFully(mounted)

  expect(slot().textContent).toContain('Design file moved to Trash.')
  button(slot(), 'Undo').click()
  expect(pressed).toBe(1)
})

/** The story's lifecycle: a download that reports progress, loses its total, then stops reporting. */
function lifecycle() {
  const downloaded = ref(0)
  const totalBytes = ref<number | null>(100)
  const reporting = ref(true)
  const progress = computed<ProgressAmount | null>(() => {
    if (!reporting.value) return null
    return totalBytes.value === null
      ? { value: downloaded.value }
      : { value: downloaded.value, max: totalBytes.value }
  })
  const component = inProvider(() =>
    h(AppToast, {
      message: 'Downloading Open Canvas 0.15.2',
      progress: progress.value,
      progressLabel: `${downloaded.value}`,
      duration: 0
    })
  )
  return { downloaded, totalBytes, reporting, component }
}

// The auto-dismissal timer is Reka UI's and does not run here (it reads `window` once, at load,
// and Bun has none); what the toast shows for each state of the reported work is checked here,
// and `toastDuration` (tests/app/shell/toast.test.ts) pins when the app lets a toast expire.
test('a reported total flips between determinate, indeterminate, and cleared', async () => {
  const run = lifecycle()
  mounted = await mountInStore(run.component)
  await settleFully(mounted)
  const toast = slot()
  expect(toast.getAttribute('data-progress')).toBe('determinate')
  expect(bar(toast)?.getAttribute('aria-valuenow')).toBe('0')

  run.downloaded.value = 13
  await settleFully(mounted)
  expect(bar(toast)?.getAttribute('aria-valuenow')).toBe('13')
  expect(label(toast)).toBe('13')

  // Losing the total must drop the value rather than pinning the bar at 13%.
  run.totalBytes.value = null
  await settleFully(mounted)
  expect(toast.getAttribute('data-progress')).toBe('indeterminate')
  expect(bar(toast)?.getAttribute('aria-valuenow') ?? '').not.toMatch(/\d/)

  // Clearing progress removes the bar.
  run.reporting.value = false
  await settleFully(mounted)
  expect(toast.getAttribute('data-progress')).toBe('none')
  expect(bar(toast)).toBeNull()

  // Resuming progress brings it back with the work reported so far.
  run.totalBytes.value = 100
  run.reporting.value = true
  await settleFully(mounted)
  expect(toast.getAttribute('data-progress')).toBe('determinate')
  expect(bar(toast)?.getAttribute('aria-valuenow')).toBe('13')
})
