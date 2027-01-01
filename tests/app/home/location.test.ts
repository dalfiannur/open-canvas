import { afterEach, expect, test } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import { homeLocation, type HomeLocation } from '@/app/home/location'

afterEach(() => {
  homeLocation.value = { kind: 'recent' }
})

test('a place an older version saved that Home no longer has reads as Recent', () => {
  homeLocation.value = { kind: 'storage' }
  expect(homeLocation.value).toEqual({ kind: 'storage' })
  for (const place of [{ kind: 'workspace', id: 'design' }, { kind: 'trash' }]) {
    homeLocation.value = asDouble<HomeLocation>(place)
    expect(homeLocation.value).toEqual({ kind: 'recent' })
  }
})
