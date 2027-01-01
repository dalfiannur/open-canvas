import { IS_TAURI } from '@open-pencil/core/constants'
import { setWebSearchProvider, type WebSearchProvider } from '@open-pencil/core/tools'

import { resolveExaKey } from '@/app/settings/credentials/media'

import { exaWebSearch } from './exa'

/**
 * Where `search_web` goes, for the built-in chat and for agents reaching Open Canvas's tools
 * alike: the person's own Exa key when one is saved, in the desktop app; otherwise nowhere.
 */
export async function webSearchProvider(): Promise<WebSearchProvider | null> {
  if (!IS_TAURI) return null
  try {
    return (await resolveExaKey()) ? exaWebSearch(resolveExaKey) : null
  } catch (error) {
    console.warn('Could not read the Exa key', error)
    return null
  }
}

let refresh = 0

/** Points `search_web` at the provider for the current key. */
export async function refreshWebSearchProvider(): Promise<void> {
  const current = ++refresh
  const provider = await webSearchProvider()
  // A later change may have finished first; its provider stands.
  if (current === refresh) setWebSearchProvider(provider)
}
