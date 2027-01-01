import { fn } from 'storybook/test'
import { ref } from 'vue'

import preview from '#storybook/preview'

import SaveToDialog from './SaveToDialog.vue'
import type { SaveToState } from './types'

type Args = {
  destination: string
  state: SaveToState
  onSave: () => void
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Storage/Save To Dialog',
  tags: ['autodocs'],
  args: {
    destination: 'studio-designs',
    state: { kind: 'ready' },
    onSave: fn()
  },
  render: (args) => ({
    components: { SaveToDialog },
    setup: () => ({ args, name: ref('Onboarding flow') }),
    template: `
      <div class="h-170">
        <SaveToDialog :open="true" v-model:name="name" :destination="args.destination" :state="args.state" @save="args.onSave" />
      </div>`
  })
})

export const Ready = meta.story()
export const Uploading = meta.story({
  args: { state: { kind: 'saving', sentBytes: 14.2 * 1024 ** 2, totalBytes: 38.5 * 1024 ** 2 } }
})
export const Offline = meta.story({ args: { state: { kind: 'error', reason: 'offline' } } })
export const Failed = meta.story({ args: { state: { kind: 'error', reason: 'unavailable' } } })
