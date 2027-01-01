import { describe, expect, test } from 'bun:test'

import { movedSection } from '#docs-config/theme/moved-sections'

describe('moved sections', () => {
  // `_redirects` keeps the browser's `#section`, which the page it lands on may not have.
  test('sends a redirected section on to the page it moved to', () => {
    expect(movedSection('/de/developers/', '#url-scheme')).toBe('/de/developers/url-scheme')
    expect(movedSection('/user-guide/exporting', '#saving-files')).toBe('/user-guide/files#save')
    expect(movedSection('/user-guide/collaboration/', '#follow-mode')).toBe(
      '/user-guide/collaboration#follow-someone'
    )
  })

  test('leaves sections that stayed, and other pages, alone', () => {
    expect(movedSection('/user-guide/exporting/', '#copy-into-another-app')).toBeNull()
    expect(movedSection('/user-guide/exporting/', '')).toBeNull()
    expect(movedSection('/overview/features', '#follow-mode')).toBeNull()
  })
})
