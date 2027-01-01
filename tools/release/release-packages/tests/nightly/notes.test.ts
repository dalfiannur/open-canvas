import { expect, test } from 'bun:test'

import { nightlyNotes } from '#release/nightly/notes'

test('names the nightly and the commit it builds, and how to go back', () => {
  const notes = nightlyNotes('0.17.0-nightly.20261116', 'a'.repeat(40), 'dalfiannur/open-canvas')
  expect(notes).toContain('0.17.0-nightly.20261116')
  expect(notes).toContain(`https://github.com/dalfiannur/open-canvas/commit/${'a'.repeat(40)}`)
  expect(notes).toContain('Settings → Updates → Update channel')
  expect(() => nightlyNotes('0.17.0', 'a'.repeat(40), 'dalfiannur/open-canvas')).toThrow()
})
