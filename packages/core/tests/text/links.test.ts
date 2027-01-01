import { describe, expect, test } from 'bun:test'

import { linkFromInput } from '#core/text/links'

describe('a typed link', () => {
  test('keeps web, mail, and phone links as typed', () => {
    expect(linkFromInput(' https://example.com/docs ')).toEqual({
      type: 'URL',
      value: 'https://example.com/docs'
    })
    expect(linkFromInput('mailto:hi@example.com')?.value).toBe('mailto:hi@example.com')
    expect(linkFromInput('tel:+15550100')?.value).toBe('tel:+15550100')
  })

  test('adds the scheme a bare host or address leaves out', () => {
    expect(linkFromInput('example.com/docs?a=1')?.value).toBe('https://example.com/docs?a=1')
    expect(linkFromInput('hi@example.com')?.value).toBe('mailto:hi@example.com')
    expect(linkFromInput('example.com:8080/docs')?.value).toBe('https://example.com:8080/docs')
  })

  test('removes the link when empty, and rejects what is not a link', () => {
    expect(linkFromInput('   ')).toBeNull()
    expect(linkFromInput('not a link')).toBeUndefined()
    expect(linkFromInput('data:text/html,hi')).toBeUndefined()
    expect(linkFromInput('ftp://example.com')).toBeUndefined()
  })
})
