import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { automationMessageTextSchema, type AutomationMessage } from '@open-pencil/collab/automation'

describe('automation messages', () => {
  test('read each kind of message from its JSON unchanged', () => {
    const messages: AutomationMessage[] = [
      { type: 'register' },
      { type: 'request', id: 'call-1', command: 'tool', args: { name: 'get_page_tree' } },
      { type: 'cancel', id: 'call-1' },
      { type: 'queued', id: 'call-1' },
      { type: 'started', id: 'call-1' },
      { type: 'response', id: 'call-1', ok: true, result: { pages: 1 }, target: { pageId: '0:1' } },
      { type: 'response', id: 'call-2', ok: false, error: 'Node 9:9 not found' }
    ]
    for (const message of messages) {
      expect(v.parse(automationMessageTextSchema, JSON.stringify(message))).toEqual(message)
    }
  })

  test('read anything else as no message', () => {
    for (const text of [
      'not json',
      '[]',
      '{"type":"call","id":"x"}',
      '{"type":"request","id":""}'
    ]) {
      expect(v.safeParse(automationMessageTextSchema, text).success).toBe(false)
    }
  })
})
