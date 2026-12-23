import { invoke } from '@tauri-apps/api/core'
import * as v from 'valibot'

import { openExternalLink } from '@/app/shell/ui'

import type { SignInCallback } from './attempt'

/** What `oauth_wait` returns once the redirect arrives, the wait ends, or it is cancelled. */
const loopbackOutcomeSchema = v.variant('kind', [
  v.object({ kind: v.literal('code'), code: v.string() }),
  v.object({ kind: v.picklist(['denied', 'expired', 'cancelled']) })
])

/** What the browser tab shows after the redirect, in the app's language. */
export interface CallbackPages {
  signedIn: string
  cancelled: string
  stale: string
}

/**
 * Takes the loopback port the redirect returns to before the page opens; the desktop shell
 * checks the state and answers the browser.
 */
export async function loopbackCallback(
  provider: 'chatgpt' | 'openrouter',
  state: string,
  pages: CallbackPages
): Promise<SignInCallback & { redirectURL: string }> {
  const redirectURL = v.parse(v.string(), await invoke('oauth_listen', { provider, state, pages }))
  return {
    redirectURL,
    open: openExternalLink,
    wait: async () => v.parse(loopbackOutcomeSchema, await invoke('oauth_wait', { provider })),
    // Frees the port; the state keeps a late cancel from ending a newer attempt.
    close: () => void invoke('oauth_cancel', { provider, state }).catch(() => undefined)
  }
}
