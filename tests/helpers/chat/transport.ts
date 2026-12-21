import type { Page } from '@playwright/test'

import { mockChatTransport } from '#tests/helpers/chat/mock-transport'

/**
 * Has the page's chats answer with the mock model. The model runs in the page, so it goes there as
 * source (the page evaluates it, which a page's content security policy does not govern).
 */
export async function injectMockChatTransport(page: Page): Promise<void> {
  await page.evaluate(`(() => {
    const setChatTransport = window.openPencil?.setChatTransport
    if (!setChatTransport) throw new Error('Transport override not available')
    setChatTransport((${mockChatTransport.toString()})({
      origin: window.location.origin,
      record: (text) => { document.documentElement.dataset.lastChatRequest = text },
      whenContinued: (resume) => window.addEventListener('mock-chat-continue', resume, { once: true })
    }))
  })()`)
}
