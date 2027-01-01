import { describe, expect, test } from 'bun:test'

import { isUnconfiguredModelSettings } from '@/app/ai/models/settings/onboarding/apply'
import { parseAIModelSettings } from '@/app/ai/models/store'
import type { AIModelSettings } from '@/app/ai/models/types'

import { freshInstallModelSettings } from '#tests/helpers/ai/settings'

/** A connection and model as versions that offered Open Canvas's own provider saved them. */
const removedConnection = {
  id: 'connection-removed',
  providerID: 'openpencil',
  customBaseURL: '',
  customAPIType: 'completions',
  credentialProfileId: 'connection-removed',
  cloudWorkspaceId: '11111111-1111-4111-8111-111111111111'
}
const removedModel = {
  id: 'model-removed',
  name: 'Claude Sonnet',
  connectionId: 'connection-removed',
  modelID: 'anthropic/claude-sonnet-5-5',
  customModelID: '',
  maxOutputTokens: 16_384,
  thinkingLevel: 'default',
  capabilities: ['tools', 'vision']
}

/** The person's own model, under the IDs the first configured model keeps when `first`. */
function ownModel({ first = false } = {}): Pick<AIModelSettings, 'connections' | 'models'> {
  const connectionId = first ? 'connection-default' : 'connection-own'
  return {
    connections: [
      {
        id: connectionId,
        providerID: 'openrouter',
        customBaseURL: '',
        customAPIType: 'completions',
        credentialProfileId: connectionId
      }
    ],
    models: [
      {
        id: first ? 'model-default' : 'model-own',
        name: 'Own model',
        connectionId,
        modelID: '',
        customModelID: 'custom/model',
        maxOutputTokens: 16_384,
        thinkingLevel: 'high',
        capabilities: ['tools', 'vision']
      }
    ]
  }
}

function stored(
  kept: Pick<AIModelSettings, 'connections' | 'models'>,
  assignments: Record<string, string | null>
) {
  return {
    version: 1,
    connections: [removedConnection, ...kept.connections],
    models: [removedModel, ...kept.models],
    assignments
  }
}

const allRemoved = {
  design: 'model-removed',
  review: 'design',
  fast: 'model-removed',
  vision: 'model-removed'
}

describe('settings saved with the removed Open Canvas provider', () => {
  test('load as a fresh install when nothing else was set up', () => {
    const parsed = parseAIModelSettings(stored({ connections: [], models: [] }, allRemoved))
    expect(parsed).toEqual(freshInstallModelSettings())
    expect(parsed && isUnconfiguredModelSettings(parsed)).toBe(true)
  })

  test('keep the other models, and reset only the roles that ran on it', () => {
    const own = ownModel()
    const optional = parseAIModelSettings(
      stored(own, {
        design: 'model-own',
        review: 'model-removed',
        fast: 'model-own',
        vision: 'model-removed'
      })
    )
    expect(optional).toMatchObject(own)
    expect(optional?.assignments).toEqual({
      design: 'model-own',
      review: 'design',
      fast: 'model-own',
      vision: null
    })

    const design = parseAIModelSettings(
      stored(own, { ...allRemoved, review: 'model-own', vision: 'model-own' })
    )
    const fresh = freshInstallModelSettings()
    expect(design).toMatchObject({
      connections: [...own.connections, ...fresh.connections],
      models: [...own.models, ...fresh.models],
      assignments: {
        design: 'model-default',
        review: 'model-own',
        fast: 'design',
        vision: 'model-own'
      }
    })
  })

  test("leave the person's model alone when it holds the fresh install's IDs", () => {
    const own = ownModel({ first: true })
    const parsed = parseAIModelSettings(stored(own, allRemoved))
    expect(parsed).toMatchObject({
      connections: [...own.connections, { providerID: 'openai-compatible', customBaseURL: '' }],
      models: [...own.models, { modelID: '', customModelID: '' }]
    })
    expect(new Set(parsed?.models.map((model) => model.id)).size).toBe(2)
    expect(new Set(parsed?.connections.map((connection) => connection.id)).size).toBe(2)
    expect(parsed?.assignments.design).toBe(parsed?.models[1]?.id)
    expect(parseAIModelSettings(parsed)).toEqual(parsed)
  })

  test('reuse the unset model still in the list', () => {
    const fresh = freshInstallModelSettings()
    expect(parseAIModelSettings(stored(fresh, allRemoved))).toEqual(fresh)
  })
})
