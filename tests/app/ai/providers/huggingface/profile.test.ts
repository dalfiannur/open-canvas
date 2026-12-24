import { afterEach, describe, expect, test } from 'bun:test'

import { until } from '@vueuse/core'
import { effectScope, reactive, ref, toRaw } from 'vue'

import { useHuggingFaceEndpoints } from '@/app/ai/models/settings/profile-editor/hugging-face'
import {
  findCredentialConnectionForDraft,
  modelCredentialUsageCount
} from '@/app/ai/models/shared-credentials'
import {
  aiModelSettings,
  createModelProfileDraft,
  saveModelProfileDraft
} from '@/app/ai/models/store'
import { createInferenceEndpointsClient } from '@/app/ai/providers/huggingface/api'

import { endpointURL, fakeHuggingFace } from '#tests/helpers/ai/hugging-face'

const original = structuredClone(toRaw(aiModelSettings.value))
afterEach(() => {
  aiModelSettings.value = structuredClone(original)
})

function draftFor(endpoint: string) {
  const draft = createModelProfileDraft()
  draft.providerID = 'huggingface-endpoints'
  draft.sourceConnectionId = null
  draft.huggingFaceEndpoint = `me/${endpoint}`
  draft.customBaseURL = endpointURL(endpoint)
  draft.customModelID = `org/${endpoint}`
  draft.name = endpoint
  return draft
}

describe('Hugging Face model profiles', () => {
  test('use one saved token whichever endpoint they run on', () => {
    const first = saveModelProfileDraft(draftFor('chat'))
    const next = draftFor('other')

    expect(findCredentialConnectionForDraft(next)?.id).toBe(first.connectionId)

    const second = saveModelProfileDraft(next)

    expect(second.connectionId).not.toBe(first.connectionId)
    // Removing either profile must leave the token for the other.
    expect(modelCredentialUsageCount(first.connectionId)).toBe(2)
  })

  test('take the URL and the served model from the endpoint chosen', async () => {
    const hub = fakeHuggingFace({
      namespaces: {
        me: [
          { name: 'chat', repository: 'org/chat', task: 'image-text-to-text', state: 'running' },
          { name: 'draw', repository: 'org/draw', task: 'text-to-image', state: 'running' }
        ]
      },
      serve: () => Response.json({ data: [{ id: '/repository' }] })
    })
    const scope = effectScope()
    // As the editor holds it.
    const draft = reactive(createModelProfileDraft())
    draft.providerID = 'huggingface-endpoints'
    draft.name = ''
    const picker = scope.run(() =>
      useHuggingFaceEndpoints({
        draft,
        keyInput: ref('hf_token'),
        keyCleared: ref(false),
        defaultName: ref('Hugging Face'),
        createClient: (token) => createInferenceEndpointsClient(token, hub.fetch)
      })
    )
    if (!picker) throw new Error('The picker runs')
    await until(picker.status).toBe('ready')

    expect(picker.chatEndpoints.value.map((item) => item.ref)).toEqual(['me/chat'])
    expect(picker.imageEndpoints.value.map((item) => item.ref)).toEqual(['me/draw'])

    picker.select('me/chat')
    await until(() => draft.customModelID).toBe('/repository')

    expect(toRaw(draft)).toMatchObject({
      huggingFaceEndpoint: 'me/chat',
      customBaseURL: endpointURL('chat'),
      name: 'org/chat',
      capabilities: ['tools', 'vision']
    })
    scope.stop()
  })
})
