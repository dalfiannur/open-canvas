import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { aiModelSettings, designModelProfile } from '@/app/ai/models'
import { settingsDialogOpen } from '@/app/settings/dialog'

import { mountChat, unmountChat, type MountedChat } from '#tests/helpers/components/chat/panel'
import { settleFully } from '#tests/helpers/components/interact'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  click,
  closeSettings,
  fill,
  openSettings,
  testId
} from '#tests/helpers/components/settings-dialog'

beforeAll(installDom)
afterAll(uninstallDom)

let chat: MountedChat | undefined
afterEach(() => {
  if (chat) unmountChat(chat)
  chat = undefined
  settingsDialogOpen.value = false
})

function designModelRow(): HTMLElement {
  const row = document.querySelector<HTMLElement>(
    `[data-model-id=${JSON.stringify(designModelProfile.value?.id)}]`
  )
  if (!row) throw new Error('The Design model is not listed in Settings')
  return row
}

test('an OpenAI-compatible connection offers an image model, saved on the connection', async () => {
  chat = await mountChat()
  const connection = aiModelSettings.value.connections.find(
    (candidate) => candidate.id === designModelProfile.value?.connectionId
  )
  if (!connection) throw new Error('No Design connection')
  connection.providerID = 'openai-compatible'
  connection.customBaseURL = 'http://localhost:8080/v1'
  await settleFully(chat)

  const reopened = await openSettings('ai', chat.store)
  await click(reopened, designModelRow())
  const field = testId('provider-settings-image-model') as HTMLInputElement
  expect(field.value).toBe('')
  await fill(reopened, field, 'sdxl')
  await click(reopened, button(document.body, 'Save model'))
  expect(
    aiModelSettings.value.connections.find((candidate) => candidate.id === connection.id)
      ?.imageModel
  ).toBe('sdxl')
  await closeSettings(reopened)
  reopened.unmount()
})
