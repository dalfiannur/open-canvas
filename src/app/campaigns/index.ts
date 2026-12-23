import { computed, shallowRef, toRaw } from 'vue'

import type { Campaign, CampaignContent, CampaignPlacement } from '@open-pencil/feedback/contract'

import { officialCloudSignedIn } from '@/app/cloud/integration'
import { appPreferences, updateCampaignPreferences } from '@/app/settings/preferences/store'
import { openExternalLink } from '@/app/shell/ui'
import { trackUsage } from '@/app/telemetry'
import { currentBuild } from '@/app/telemetry/build'

import { campaignActionURL, dueCampaign, type CampaignContext } from './schedule'
import { servedCampaigns } from './served'

/**
 * This install's campaigns, served by the daily ping and shown only while it is on, as the privacy
 * page promises: turning it off drops what earlier pings brought.
 */
export const campaigns = computed<readonly Campaign[]>(() =>
  appPreferences.value.sharing.dailyPing ? servedCampaigns.value : []
)

/** The campaign the corner prompt shows, while it shows. */
export const promptCampaign = shallowRef<Campaign | null>(null)
/** Whether this launch showed a prompt, which it does once at most. */
export const promptedThisLaunch = shallowRef(false)

/** Starts the clock on the first run, which campaigns count their days after install from. */
export function startCampaignClock(now = Date.now()): void {
  if (appPreferences.value.campaigns.installedAt === null) {
    updateCampaignPreferences({ installedAt: now })
  }
}

async function campaignContext(now: number): Promise<CampaignContext> {
  startCampaignClock(now)
  const { installedAt, lastPromptAt, records } = appPreferences.value.campaigns
  return {
    now,
    installedAt: installedAt ?? now,
    build: await currentBuild(),
    cloud: officialCloudSignedIn.value ? 'signed-in' : 'signed-out',
    records,
    lastPromptAt,
    promptedThisLaunch: promptedThisLaunch.value
  }
}

function record(id: string, change: { dismissedAt?: number; actedAt?: number }): void {
  const records = toRaw(appPreferences.value.campaigns.records)
  updateCampaignPreferences({ records: { ...records, [id]: { ...records[id], ...change } } })
}

/** Shows the prompt's due campaign, if any, and counts it; once a launch at most. */
export async function offerCampaignPrompt(
  now = Date.now(),
  available: readonly Campaign[] = campaigns.value
): Promise<void> {
  const context = await campaignContext(now)
  // Read after the wait, and set in the same step as choosing, so two offers at once show one.
  if (promptedThisLaunch.value) return
  const due = dueCampaign(available, 'prompt', { ...context, promptedThisLaunch: false })
  if (!due) return
  promptedThisLaunch.value = true
  updateCampaignPreferences({ lastPromptAt: now })
  promptCampaign.value = due
  trackUsage({ name: 'campaign_shown', campaign: due.id, placement: 'prompt' })
}

/** The notes shown this launch, by campaign and placement, so reopening a tab counts once. */
const notesShown = new Set<string>()

/** The campaign a note in `placement` shows now, if any, counted the first time this launch. */
export async function campaignNote(
  placement: Exclude<CampaignPlacement, 'prompt'>,
  now = Date.now(),
  available: readonly Campaign[] = campaigns.value
): Promise<Campaign | null> {
  const due = dueCampaign(available, placement, await campaignContext(now))
  if (!due) return null
  const key = `${due.id}\n${placement}`
  if (!notesShown.has(key)) {
    notesShown.add(key)
    trackUsage({ name: 'campaign_shown', campaign: due.id, placement })
  }
  return due
}

/** Not now, or closed: the campaign comes back as its timing says. */
export function dismissCampaign(
  campaign: Campaign,
  placement: CampaignPlacement,
  now = Date.now()
): void {
  record(campaign.id, { dismissedAt: now })
  if (promptCampaign.value?.id === campaign.id) promptCampaign.value = null
  trackUsage({ name: 'campaign_dismissed', campaign: campaign.id, placement })
}

/** Follows the campaign's action: its link, named by the campaign. */
export function actOnCampaign(
  campaign: Campaign,
  placement: CampaignPlacement,
  content: CampaignContent,
  now = Date.now()
): void {
  const url = campaignActionURL(campaign, content)
  record(campaign.id, { actedAt: now })
  if (promptCampaign.value?.id === campaign.id) promptCampaign.value = null
  trackUsage({ name: 'campaign_acted', campaign: campaign.id, placement })
  if (url) void openExternalLink(url)
}
