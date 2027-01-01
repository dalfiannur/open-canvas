import { expect, test } from 'bun:test'

import { securityTxt } from '#docs-config/security-txt'

test('security.txt sends reports to GitHub Security Advisories, and expires within a year', () => {
  const now = new Date('2026-11-14T00:00:00.000Z')
  const fields = new Map(
    securityTxt('https://example.com', now)
      .trim()
      .split('\n')
      .map((line) => {
        const [name = '', ...value] = line.split(': ')
        return [name, value.join(': ')] as const
      })
  )
  expect(fields.get('Contact')).toBe(
    'https://github.com/dalfiannur/open-canvas/security/advisories/new'
  )
  expect(fields.get('Canonical')).toBe('https://example.com/.well-known/security.txt')
  const expires = new Date(fields.get('Expires') ?? '')
  expect(expires.getTime()).toBeGreaterThan(now.getTime())
  expect(expires.getTime() - now.getTime()).toBeLessThan(365 * 24 * 60 * 60 * 1000)
})
