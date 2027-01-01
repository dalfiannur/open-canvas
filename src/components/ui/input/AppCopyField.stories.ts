import preview from '#storybook/preview'

import AppCopyField from './AppCopyField.vue'

interface Args {
  value: string
  copyLabel: string
  copiedLabel: string
  look?: 'command' | 'plain'
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'Design System/Inputs/Copy Field',
  args: {
    value: 'npm i -g @open-pencil/mcp@0.15.1',
    copyLabel: 'Copy',
    copiedLabel: 'Copied'
  },
  render: (args) => ({
    components: { AppCopyField },
    setup: () => ({ args }),
    template: '<div class="w-96 bg-panel p-6"><AppCopyField v-bind="args" /></div>'
  })
})

export const Command = meta.story()
export const Plain = meta.story({
  args: { value: 'http://127.0.0.1:7650/mcp', look: 'plain' }
})
