import { AI_PROVIDERS, DEFAULT_AI_PROVIDER } from '@open-pencil/core/constants'

import { profileModelID } from '@/app/ai/models/language-model'
import type {
  AIModelConnection,
  AIModelProfile,
  AIModelProfileId,
  AIModelSettings
} from '@/app/ai/models/types'

const FRESH_CONNECTION_ID = 'connection-default'
/** The profile a fresh install starts with before anything is configured. */
const FRESH_MODEL_ID: AIModelProfileId = 'model-default'
export const DEFAULT_MAX_OUTPUT_TOKENS = 16_384

/** What a fresh install starts with: an unset Design model, which the other text roles follow. */
export function freshModelSettings() {
  const provider = AI_PROVIDERS.find((definition) => definition.id === DEFAULT_AI_PROVIDER)
  const connection: AIModelConnection = {
    id: FRESH_CONNECTION_ID,
    providerID: DEFAULT_AI_PROVIDER,
    customBaseURL: '',
    customAPIType: 'completions',
    credentialProfileId: 'default'
  }
  const model: AIModelProfile = {
    id: FRESH_MODEL_ID,
    name: 'Design model',
    connectionId: FRESH_CONNECTION_ID,
    modelID: provider?.defaultModel ?? '',
    customModelID: '',
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    thinkingLevel: 'default',
    capabilities: ['tools']
  }
  const assignments: AIModelSettings['assignments'] = {
    design: FRESH_MODEL_ID,
    review: 'design',
    fast: 'design',
    vision: null
  }
  return { connection, model, assignments }
}

/** Whether `profile` is the one a fresh install starts with, still unset. */
export function isFreshModel(
  connections: readonly AIModelConnection[],
  profile: AIModelProfile
): boolean {
  if (profile.id !== FRESH_MODEL_ID || profileModelID(profile)) return false
  const connection = connections.find((candidate) => candidate.id === profile.connectionId)
  return connection?.providerID === DEFAULT_AI_PROVIDER && !connection.customBaseURL
}

/**
 * Adds a fresh install's Design model in place of `dropped`, a saved one that no longer loads,
 * and returns its ID; one still in the list is used as it is. It takes the dropped IDs where the
 * person's own models hold the fresh ones, so it is the same model on every load.
 */
export function restoreFreshModel(
  connections: AIModelConnection[],
  models: AIModelProfile[],
  dropped: Pick<AIModelProfile, 'id' | 'connectionId'>
): AIModelProfileId {
  const kept = models.find((profile) => isFreshModel(connections, profile))
  if (kept) return kept.id
  const { connection, model } = freshModelSettings()
  if (connections.some((candidate) => candidate.id === connection.id)) {
    connection.id = dropped.connectionId
    connection.credentialProfileId = dropped.connectionId
  }
  if (models.some((candidate) => candidate.id === model.id)) model.id = dropped.id
  connections.push(connection)
  models.push({ ...model, connectionId: connection.id })
  return model.id
}
