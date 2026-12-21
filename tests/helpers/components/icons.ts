import { createIconifyProvider } from '@open-pencil/core/icons'

import { appIcons } from '@/app/editor/icons/provider'

/** A small icon set served in place of the Iconify API, so the workflow needs no network. */
const SET = {
  prefix: 'test',
  width: 24,
  height: 24,
  icons: {
    square: { body: '<path fill="currentColor" d="M2 2h20v20H2z"/>' },
    ring: { body: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor"/>' }
  }
}

/** What the app asked the icon source: requests per endpoint, and the set each search was limited to. */
export interface IconRequests {
  search: number
  sets: number
  searchPrefixes: (string | null)[]
}

/**
 * Has the app's icons come from a one-set source, which counts what it is asked. The provider the
 * editor holds is replaced in place, as the editor reads it from there; `restore` puts it back.
 */
export function stubIconSource(): { requests: IconRequests; restore(): void } {
  const requests: IconRequests = { search: 0, sets: 0, searchPrefixes: [] }
  const original = { ...appIcons }
  const stub = createIconifyProvider({
    async fetchCollection() {
      requests.sets++
      return SET
    },
    async collections() {
      return [
        {
          prefix: 'test',
          name: 'Test Icons',
          total: 2,
          category: null,
          license: 'MIT',
          multicolor: false
        }
      ]
    },
    async collectionIcons() {
      return ['test:square', 'test:ring']
    },
    async search(_query, options) {
      requests.search++
      requests.searchPrefixes.push(options?.prefix ?? null)
      return {
        icons: ['test:square', 'test:ring'],
        total: 2,
        collections: { test: { name: 'Test Icons', total: 2 } }
      }
    }
  })
  Object.assign(appIcons, stub)
  return {
    requests,
    restore() {
      Object.assign(appIcons, original)
    }
  }
}
