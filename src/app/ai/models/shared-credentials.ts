/** Connections of one provider can use the same saved key, as Hugging Face's do. */

import { aiModelSettings, findModelConnectionForDraft, modelConnection } from './store'
import type { AIModelConnection, AIModelProfileDraft } from './types'

/**
 * The connection whose saved key a draft would use: its own, or for Hugging Face any saved one,
 * since choosing another endpoint does not call for the token again.
 */
export function findCredentialConnectionForDraft(
  draft: AIModelProfileDraft
): AIModelConnection | null {
  const own = findModelConnectionForDraft(draft)
  if (own || draft.providerID !== 'huggingface-endpoints') return own
  return (
    aiModelSettings.value.connections.find(
      (connection) => connection.providerID === draft.providerID
    ) ?? null
  )
}

/** Profiles whose connections use the same saved credential as `connectionId`. */
export function modelCredentialUsageCount(connectionId: string): number {
  const target = modelConnection(connectionId)
  if (!target) return 0
  return aiModelSettings.value.models.filter((profile) => {
    const connection = modelConnection(profile.connectionId)
    return (
      connection?.providerID === target.providerID &&
      connection.credentialProfileId === target.credentialProfileId
    )
  }).length
}
