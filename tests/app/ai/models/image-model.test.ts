import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import {
  createModelProfileDraft,
  modelSettingsSnapshot,
  parseAIModelSettings,
  replaceAIModelSettings,
  saveModelProfileDraft
} from '@/app/ai/models/store'
import type { AIModelSettings } from '@/app/ai/models/types'

let original: AIModelSettings

function settingsFixture(imageModel?: string): AIModelSettings {
  return {
    version: 1,
    connections: [
      {
        id: 'connection-local',
        providerID: 'openai-compatible',
        customBaseURL: 'http://localhost:8080/v1',
        customAPIType: 'completions',
        credentialProfileId: 'connection-local',
        imageModel
      }
    ],
    models: [
      {
        id: 'model-design',
        name: 'Local',
        connectionId: 'connection-local',
        modelID: '',
        customModelID: 'qwen',
        maxOutputTokens: 16_384,
        thinkingLevel: 'default',
        capabilities: ['tools']
      }
    ],
    assignments: { design: 'model-design', review: 'design', fast: null, vision: null }
  }
}

beforeEach(() => {
  original = modelSettingsSnapshot()
  replaceAIModelSettings(settingsFixture())
})
afterEach(() => replaceAIModelSettings(original))

describe('an OpenAI-compatible connection image model', () => {
  test('survives a reload, and a malformed stored one is dropped', () => {
    expect(parseAIModelSettings(settingsFixture('sdxl'))?.connections[0]?.imageModel).toBe('sdxl')
    const malformed = settingsFixture()
    Object.assign(malformed.connections[0] ?? {}, { imageModel: 7 })
    expect(parseAIModelSettings(malformed)?.connections[0]?.imageModel).toBeUndefined()
  })

  test('changes on the saved connection, which keeps its id and so its saved key', () => {
    const draft = createModelProfileDraft('model-design')
    expect(draft.imageModel).toBeUndefined()
    draft.imageModel = '  sdxl  '
    expect(saveModelProfileDraft(draft).connectionId).toBe('connection-local')
    expect(modelSettingsSnapshot().connections).toHaveLength(1)
    expect(modelSettingsSnapshot().connections[0]?.imageModel).toBe('sdxl')

    const cleared = createModelProfileDraft('model-design')
    expect(cleared.imageModel).toBe('sdxl')
    cleared.imageModel = ''
    saveModelProfileDraft(cleared)
    expect(modelSettingsSnapshot().connections[0]?.imageModel).toBeUndefined()
  })
})
