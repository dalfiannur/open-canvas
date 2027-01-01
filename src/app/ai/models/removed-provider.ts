import * as v from 'valibot'

import { freshModelSettings, restoreFreshModel } from '@/app/ai/models/fresh'
import type { AIModelConnection, AIModelProfile, AIModelProfileId } from '@/app/ai/models/types'

/** A provider earlier versions offered, whose saved connections and models no longer load. */
const REMOVED_PROVIDER_ID = 'openpencil'

const removedConnectionSchema = v.object({
  id: v.string(),
  providerID: v.literal(REMOVED_PROVIDER_ID)
})
const savedModelSchema = v.object({
  id: v.custom<AIModelProfileId>((id) => typeof id === 'string' && id.startsWith('model-')),
  connectionId: v.string()
})

interface SavedModels {
  connections: readonly unknown[]
  models: readonly unknown[]
  assignments: Record<string, unknown>
}

/** The saved models that ran on the removed provider. */
function removedModels({ connections, models }: SavedModels) {
  const removed = new Set(
    connections
      .filter((connection) => v.is(removedConnectionSchema, connection))
      .map((connection) => connection.id)
  )
  return models
    .filter((model) => v.is(savedModelSchema, model))
    .filter((model) => removed.has(model.connectionId))
}

/**
 * The saved roles with those whose model ran on the removed provider as a fresh install has them,
 * while the rest stay; an unset Design model joins `connections` and `models`, the ones that
 * loaded, where the roles need it.
 */
export function assignmentsWithoutRemovedProvider(
  saved: SavedModels,
  connections: AIModelConnection[],
  models: AIModelProfile[]
): Record<string, unknown> {
  const removed = removedModels(saved)
  if (!removed.length) return saved.assignments
  const assignments = { ...saved.assignments }
  const fresh = freshModelSettings().assignments
  for (const role of ['review', 'fast', 'vision'] as const) {
    if (removed.some((model) => model.id === assignments[role])) assignments[role] = fresh[role]
  }
  const design =
    removed.find((model) => model.id === assignments.design) ??
    (models.length ? undefined : removed[0])
  if (design) assignments.design = restoreFreshModel(connections, models, design)
  return assignments
}
