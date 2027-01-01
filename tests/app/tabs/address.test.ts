import { describe, expect, test } from 'bun:test'

import { tabPathFor } from '@/app/tabs/address'

const roomId = 'abcdefghijklmnopqrstuvwxyz012345'

describe('tab address', () => {
  test('shows a room as its link', () => {
    expect(tabPathFor(roomId, '/')).toBe(`/rooms/${roomId}`)
  })

  test('leaves a room for the home address when the tab has none', () => {
    expect(tabPathFor(null, `/rooms/${roomId}`)).toBe('/')
    expect(tabPathFor(null, '/demo')).toBe('/demo')
  })
})
