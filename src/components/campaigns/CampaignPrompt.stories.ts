import { expect, fn, userEvent, within } from 'storybook/test'

import type { CampaignContent } from '@open-pencil/feedback/contract'

import preview from '#storybook/preview'

import CampaignPrompt from './CampaignPrompt.vue'
import type { CampaignViewArgs } from './types'

/** Campaign copy is the server's; these stand in for what it would send. */
const donationAsk: CampaignContent = {
  title: 'Open Canvas is free',
  body: 'Donations keep it **free and open source** for everyone. [Where the money goes](https://openpencil.dev/donate)',
  action: { label: 'Donate', url: 'https://openpencil.dev/donate' }
}

const disallowedLink: CampaignContent = {
  title: 'Open Canvas is free',
  body: 'Read more on [our partner’s site](https://example.com), or at https://example.com/donate. Only [openpencil.dev](https://openpencil.dev/donate) opens as a link.',
  action: { label: 'Donate', url: 'https://openpencil.dev/donate' }
}

type Args = CampaignViewArgs

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Shell/Campaign Prompt',
  component: CampaignPrompt,
  tags: ['autodocs'],
  args: { content: donationAsk, kind: 'donation', onDismiss: fn(), onAct: fn() },
  render: (args) => ({
    components: { CampaignPrompt },
    setup: () => ({ args }),
    template: `
      <div class="h-80">
        <CampaignPrompt
          :content="args.content"
          :kind="args.kind"
          @dismiss="args.onDismiss"
          @act="args.onAct"
        />
      </div>`
  })
})

export const DonationAsk = meta.story({
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByRole('link', { name: 'Where the money goes' })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Donate' }))
    await expect(args.onAct).toHaveBeenCalled()
    await userEvent.click(canvas.getByRole('button', { name: 'Not now' }))
    await expect(args.onDismiss).toHaveBeenCalled()
  }
})

/** A campaign without an action offers only Not now. */
export const WithoutAction = meta.story({
  args: {
    content: {
      title: 'Open Canvas 2.0 is out',
      body: 'Variables, *auto layout* everywhere, and a faster canvas. Thanks for using Open Canvas.'
    },
    kind: 'release'
  }
})

/** A link off openpencil.dev, written or bare, shows as its text and opens nothing. */
export const DisallowedLink = meta.story({
  args: { content: disallowedLink },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByRole('link', { name: 'openpencil.dev' })).toBeVisible()
    await expect(canvas.getByText('our partner’s site')).toBeVisible()
    await expect(canvas.queryByRole('link', { name: 'our partner’s site' })).toBeNull()
    await expect(canvas.getAllByRole('link')).toHaveLength(1)
  }
})

/** Raw HTML, images, and inline components in a campaign stay text or draw nothing. */
export const MarkupStaysText = meta.story({
  args: {
    content: {
      title: 'Open Canvas is free',
      body: 'Plain <b>HTML</b> stays text. ![A tracking pixel](https://example.com/pixel.png) :iframe{src="https://example.com"}',
      action: { label: 'Donate', url: 'https://openpencil.dev/donate' }
    }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByText(/Plain <b>HTML<\/b> stays text/)).toBeVisible()
    await expect(canvasElement.querySelector('img, iframe, b')).toBeNull()
  }
})
