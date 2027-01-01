import { beforeEach, describe, expect, test } from 'bun:test'

import * as v from 'valibot'
import { toRaw } from 'vue'

import { campaignSchema, type Campaign } from '@open-pencil/feedback/contract'

import {
  actOnCampaign,
  campaignNote,
  campaigns,
  dismissCampaign,
  offerCampaignPrompt,
  promptCampaign,
  promptedThisLaunch,
  startCampaignClock
} from '@/app/campaigns'
import { campaignContent } from '@/app/campaigns/schedule'
import { receiveCampaigns } from '@/app/campaigns/served'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'

const DAY = 24 * 60 * 60 * 1000
const FIRST_RUN = Date.UTC(2026, 10, 3)

/** A new launch: the prompt has not shown, and nothing is on screen. */
function launch() {
  promptedThisLaunch.value = false
  promptCampaign.value = null
}

async function promptAt(now: number, available: Campaign[]) {
  launch()
  await offerCampaignPrompt(now, available)
  return promptCampaign.value?.id ?? null
}

function served(fields: Partial<v.InferInput<typeof campaignSchema>>): Campaign {
  return v.parse(campaignSchema, {
    id: 'donate',
    kind: 'donation',
    placement: 'prompt',
    content: { en: { title: 'Donate', body: 'Keep it free.' } },
    timing: { repeatAfterDays: 30, afterActionDays: null },
    ...fields
  })
}

beforeEach(() => {
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  launch()
})

describe('campaigns in the app', () => {
  test('Not now keeps a campaign away until it repeats, and its action for longer', async () => {
    startCampaignClock(FIRST_RUN)
    const offer = served({ timing: { repeatAfterDays: 14, afterActionDays: 365 } })
    const shown = FIRST_RUN + 3 * DAY
    await promptAt(shown, [offer])
    dismissCampaign(offer, 'prompt', shown)
    expect(promptCampaign.value).toBeNull()
    expect(await promptAt(shown + 14 * DAY - 1, [offer])).toBeNull()
    expect(await promptAt(shown + 14 * DAY, [offer])).toBe('donate')

    const acted = shown + 14 * DAY
    actOnCampaign(offer, 'prompt', campaignContent(offer, 'en'), acted)
    expect(promptCampaign.value).toBeNull()
    expect(await promptAt(acted + 364 * DAY, [offer])).toBeNull()
    expect(await promptAt(acted + 365 * DAY, [offer])).toBe('donate')
  })

  test('shows one prompt a launch, and a week passes between prompts', async () => {
    startCampaignClock(FIRST_RUN)
    const donation = served({ priority: 1 })
    const release = served({ id: 'release', kind: 'release' })
    const both = [release, donation]
    const now = FIRST_RUN + 10 * DAY
    expect(await promptAt(now, both)).toBe('donate')
    // The same launch shows nothing more.
    await offerCampaignPrompt(now, both)
    expect(promptCampaign.value?.id).toBe('donate')
    expect(await promptAt(now + 7 * DAY - 1, [release])).toBeNull()
    expect(await promptAt(now + 7 * DAY, [release])).toBe('release')
  })

  test('shows served campaigns only while the daily ping is on', () => {
    const donation = served({})
    receiveCampaigns({ campaigns: [donation] })
    expect(campaigns.value.map((campaign) => campaign.id)).toContain('donate')
    appPreferences.value.sharing.dailyPing = false
    expect(campaigns.value.map((campaign) => campaign.id)).not.toContain('donate')
  })

  test('two offers at once show one prompt', async () => {
    startCampaignClock(FIRST_RUN)
    const now = FIRST_RUN + 10 * DAY
    await Promise.all([
      offerCampaignPrompt(now, [served({})]),
      offerCampaignPrompt(now, [served({ id: 'release', kind: 'release' })])
    ])
    expect(promptCampaign.value?.id).toBe('donate')
  })

  test('keeps the preferences plain, so they can be cloned and saved', async () => {
    startCampaignClock(FIRST_RUN)
    const shown = FIRST_RUN + 3 * DAY
    const offer = served({})
    await promptAt(shown, [offer])
    dismissCampaign(offer, 'prompt', shown)
    dismissCampaign(served({ id: 'release', kind: 'release' }), 'prompt', shown)
    await promptAt(shown + 30 * DAY, [offer])
    expect(() => structuredClone(toRaw(appPreferences.value))).not.toThrow()
  })

  test("a note shows its placement's served campaign, beside a prompt, until dismissed", async () => {
    startCampaignClock(FIRST_RUN)
    const now = FIRST_RUN + 10 * DAY
    const note = served({ id: 'models-note', placement: 'settings-models' })
    const available = [served({}), note]
    await offerCampaignPrompt(now, available)
    expect(promptCampaign.value?.id).toBe('donate')

    expect((await campaignNote('settings-models', now, available))?.id).toBe('models-note')
    expect(await campaignNote('settings-usage', now, available)).toBeNull()
    dismissCampaign(note, 'settings-models', now)
    expect(await campaignNote('settings-models', now + DAY, available)).toBeNull()
    expect((await campaignNote('settings-models', now + 31 * DAY, available))?.id).toBe(
      'models-note'
    )
  })
})
