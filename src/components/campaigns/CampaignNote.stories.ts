import { expect, fn, userEvent, within } from 'storybook/test'

import type { CampaignContent } from '@open-pencil/feedback/contract'

import { provideCollabPanel } from '@/components/collab-panel/context'
import ShareOrJoinRoom from '@/components/collab-panel/ShareOrJoinRoom.vue'
import { shareButton } from '@/components/collab-panel/ui'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import MediaSettingsPanel from '@/components/settings/media/MediaSettingsPanel.vue'
import ModelsPanel from '@/components/settings/models/ModelsPanel.vue'
import UsageSettingsPanel from '@/components/settings/usage/UsageSettingsPanel.vue'
import { floatingSurface } from '@/theme/overlay'

import preview from '#storybook/preview'

import CampaignNote from './CampaignNote.vue'
import type { CampaignViewArgs } from './types'

/**
 * One story per placement, with copy standing in for what the server would send. Each note sits
 * where its placement puts it, above the real panel it belongs to: the settings panels draw their
 * own page, so a note at the top of a tab is composed above it here with the page's padding.
 */
const placements = {
  donation: {
    title: 'Open Canvas is free',
    body: 'Donations keep it **free and open source** for everyone.',
    action: { label: 'Donate', url: 'https://openpencil.dev/donate' }
  },
  models: {
    title: 'Which model should I pick?',
    body: 'We compared how models design. [Read the results](https://openpencil.dev/programmable/ai-chat)',
    action: { label: 'See the comparison', url: 'https://openpencil.dev/programmable/ai-chat' }
  },
  integrations: {
    title: 'Photos in your designs',
    body: 'Add a photo service and place its pictures straight from the fill picker.',
    action: { label: 'Learn more', url: 'https://openpencil.dev/getting-started' }
  },
  usage: {
    title: 'Spend less on AI',
    body: 'A few habits keep long chats short.',
    action: { label: 'Read the tips', url: 'https://openpencil.dev/programmable/ai-chat' }
  },
  share: {
    title: 'Tell us how you work together',
    body: 'Two minutes of questions about sharing and editing together.',
    action: { label: 'Take the survey', url: 'https://openpencil.dev/getting-started' }
  }
} satisfies Record<string, CampaignContent>

type Args = CampaignViewArgs

const note = `
  <CampaignNote
    :content="args.content"
    :kind="args.kind"
    @dismiss="args.onDismiss"
    @act="args.onAct"
  />`

/** A Settings tab: the real panel, with the note in its `campaign` slot, where it scrolls with the page. */
const settingsTab = (panel: string) => `
  <div class="flex h-140 w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-panel">
    <${panel}><template #campaign>${note}</template></${panel}>
  </div>`

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Shell/Campaign Note',
  component: CampaignNote,
  tags: ['autodocs'],
  args: { content: placements.donation, kind: 'donation', onDismiss: fn(), onAct: fn() },
  render: (args) => ({
    components: { CampaignNote },
    setup: () => ({ args }),
    template: `<div class="max-w-md">${note}</div>`
  })
})

/** The note alone, as each placement draws it. */
export const Note = meta.story({
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Donate' }))
    await expect(args.onAct).toHaveBeenCalled()
    await userEvent.click(canvas.getByRole('button', { name: 'Dismiss' }))
    await expect(args.onDismiss).toHaveBeenCalled()
  }
})

/** `settings-models`: in Settings › Models, beside bringing a provider key. */
export const SettingsModels = meta.story({
  args: { content: placements.models, kind: 'guide' },
  render: (args) => ({
    components: { CampaignNote, ModelsPanel },
    setup: () => ({ args }),
    template: settingsTab('ModelsPanel')
  })
})

/** `settings-integrations`: in Settings › Integrations, beside web search. */
export const SettingsIntegrations = meta.story({
  args: { content: placements.integrations, kind: 'guide' },
  render: (args) => ({
    components: { CampaignNote, MediaSettingsPanel },
    setup: () => ({ args }),
    template: settingsTab('MediaSettingsPanel')
  })
})

/** `settings-usage`: in Settings › Usage, under its heading, above the usage history. */
export const SettingsUsage = meta.story({
  args: { content: placements.usage, kind: 'guide' },
  render: (args) => ({
    components: { CampaignNote, SettingsPage, UsageSettingsPanel },
    setup: () => ({ args }),
    template: `
      <div class="flex h-140 w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-panel">
        <SettingsPage>
          <UsageSettingsPanel><template #campaign>${note}</template></UsageSettingsPanel>
        </SettingsPage>
      </div>`
  })
})

/**
 * `share`: in the Share popover, above sharing the document live. The popover's surface is drawn
 * open here around the real popover content.
 */
export const Share = meta.story({
  args: { content: placements.share, kind: 'survey' },
  render: (args) => ({
    components: { CampaignNote, ShareOrJoinRoom },
    setup() {
      provideCollabPanel()
      return { args, shareButton: shareButton(), surface: floatingSurface }
    },
    template: `
      <div class="flex w-72 flex-col items-end gap-2">
        <button type="button" :class="shareButton">Share</button>
        <div :class="[surface, 'flex w-72 flex-col gap-3 p-3']">
          ${note}
          <div><ShareOrJoinRoom /></div>
        </div>
      </div>`
  })
})
