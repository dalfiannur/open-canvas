import { isValid, toUint8Array } from 'js-base64'
import * as v from 'valibot'

import { GenerationRefusedError } from '@open-pencil/core/tools'
import { imageSize } from '@open-pencil/scene-graph/images'
import { MINUTE_MS } from '@open-pencil/std/timing'

/**
 * How long one generation with a person's own key may take, from reading the key to the picture.
 * Past it the call fails and is never retried, since each one is billed to the key.
 */
export const KEY_GENERATION_DEADLINE_MS = 3 * MINUTE_MS

const errorBodySchema = v.looseObject({
  error: v.optional(v.looseObject({ message: v.optional(v.string()) }))
})

/** The provider's own reason in a failed answer's JSON, or null when the body gives none. */
async function failureReason(response: Response): Promise<string | null> {
  const parsed = v.safeParse(
    v.pipe(v.string(), v.parseJson(), errorBodySchema),
    await response.text().catch(() => '')
  )
  return (parsed.success && parsed.output.error?.message?.slice(0, 300)) || null
}

/**
 * Passes a successful answer and turns a failed one into what the model should hear: a refusal
 * with the provider's reason for a rejected request or key, and a plain failure for a server error.
 * `service` names the provider.
 */
export async function assertGenerated(response: Response, service: string): Promise<void> {
  if (response.ok) return
  const reason = await failureReason(response)
  if (response.status === 401 || response.status === 403) {
    throw new GenerationRefusedError(
      `${service} refused the API key${reason ? `: ${reason}` : ''}. Check it in AI settings.`
    )
  }
  if (response.status >= 400 && response.status < 500) {
    throw new GenerationRefusedError(
      reason ?? `${service} refused the request (HTTP ${response.status})`
    )
  }
  throw new Error(`${service} image generation failed (HTTP ${response.status})`)
}

/** The picture a provider sent as Base64 inside JSON; fails when it is missing or not an image. */
export function pictureFromBase64(encoded: string | undefined, service: string): Uint8Array {
  if (!encoded || !isValid(encoded)) throw new Error(`${service} returned no image`)
  const data = toUint8Array(encoded)
  if (!imageSize(data)) throw new Error(`${service} returned no image`)
  return data
}
