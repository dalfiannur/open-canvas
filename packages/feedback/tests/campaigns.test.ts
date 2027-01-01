import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { createTestService, type TestService } from '#feedback-tests/harness'
import { CAMPAIGNS } from '#feedback/campaigns/catalog'
import {
  campaignSchema,
  isCampaignLink,
  pingAnswerSchema,
  readCampaigns,
  type Campaign,
  type Ping
} from '#feedback/contract'
import * as v from 'valibot'

const BUILD: Ping = {
  version: '0.17.0',
  platform: 'macos',
  arch: 'arm64',
  app: 'desktop',
  browser: 'unknown',
  usageStats: 'unset'
}

const RELEASE: Campaign = v.parse(campaignSchema, {
  id: 'new-release',
  kind: 'release',
  placement: 'settings-models',
  content: {
    en: {
      title: 'A new version is out',
      body: 'See what **changed** in this release.',
      action: { label: 'Read more', url: 'https://openpencil.dev/download' }
    }
  },
  timing: { repeatAfterDays: 30, afterActionDays: null }
})

let service: TestService

beforeAll(async () => {
  service = await createTestService()
})

afterAll(async () => {
  await service.dispose()
})

describe('campaigns', () => {
  test('a ping answers with the campaigns the app can read', async () => {
    service.services.campaigns = [RELEASE]
    try {
      const response = await service.client.ping.$post({ json: BUILD })
      expect(response.status).toBe(200)
      const answer = v.parse(pingAnswerSchema, await response.json())
      expect(readCampaigns(answer)).toEqual([RELEASE])
    } finally {
      service.services.campaigns = undefined
    }
  })

  test('the shipped catalog reads through the contract', () => {
    expect(v.parse(v.array(campaignSchema), CAMPAIGNS)).toEqual([...CAMPAIGNS])
  })

  test('the app keeps the campaigns it can read and drops the rest', () => {
    const answer = {
      campaigns: [
        RELEASE,
        { ...RELEASE, id: 'later', placement: 'a-placement-from-a-later-build' },
        { ...RELEASE, id: 'broken', content: { de: RELEASE.content.en } },
        'not a campaign'
      ]
    }
    expect(readCampaigns(answer).map((campaign) => campaign.id)).toEqual(['new-release'])
  })

  test('campaigns link only to openpencil.dev over HTTPS', () => {
    expect(isCampaignLink('https://openpencil.dev/download')).toBe(true)
    expect(isCampaignLink('https://feedback.openpencil.dev/')).toBe(true)
    expect(isCampaignLink('http://openpencil.dev/')).toBe(false)
    expect(isCampaignLink('https://openpencil.dev.evil.test/')).toBe(false)
    expect(isCampaignLink('ftp://openpencil.dev/')).toBe(false)
    const elsewhere = {
      ...RELEASE,
      content: { en: { ...RELEASE.content.en, action: { label: 'Go', url: 'https://evil.test/' } } }
    }
    expect(v.safeParse(campaignSchema, elsewhere).success).toBe(false)
  })
})
