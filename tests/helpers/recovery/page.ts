import type { Page } from '@playwright/test'

/** The cards of the copies Home lists under Unsaved work. */
export function recoveryCards(page: Page) {
  return page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
}
