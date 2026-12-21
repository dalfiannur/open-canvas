import { expectDefined } from '@open-pencil/test-support/assert'

import { getTabsSnapshot } from '@/app/tabs'
import { removeTab } from '@/app/tabs/state'

import { wait } from '#tests/helpers/components/interact'

/**
 * Closes every tab the file opened. The tab list lives in a module that `captureAppState` leaves
 * alone, so a file that opens tabs puts them away itself; Home comes back once none is left.
 */
export function removeAllTabs(): void {
  for (const tab of getTabsSnapshot()) removeTab(tab)
}

/**
 * Waits until `condition` holds, checking every 2 ms; the test's own timeout ends the wait, so a
 * busy machine slows the test down instead of failing it.
 */
export async function until(condition: () => boolean): Promise<void> {
  while (!condition()) await wait(2)
}

/** The tab bar's item that holds a tab's trigger, which also holds its close button. */
export function tabItem(trigger: Element): HTMLElement {
  return expectDefined(trigger.closest<HTMLElement>('[data-slot=tab-item]'), 'tab item')
}

/** The close button of the tab whose trigger is `trigger`. */
export function tabCloseButton(trigger: Element): HTMLElement {
  return expectDefined(
    tabItem(trigger).querySelector<HTMLElement>('[data-test-id=tabbar-close]'),
    'close button'
  )
}

/** A `fetch` that answers each request with what `answer` makes, as a server would. */
export function fetchAnswering(
  answer: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
): typeof fetch {
  return Object.assign(answer, { preconnect: globalThis.fetch.preconnect })
}
