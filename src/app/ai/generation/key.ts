/**
 * `generate_image` through a key of the person's own: one request to the provider, which answers
 * with the picture as Base64 inside JSON.
 */

import {
  type AspectRatio,
  GenerationRefusedError,
  type ImageGenerationRequest,
  type ImageGenerator,
  MAX_IMAGE_REFERENCES
} from '@open-pencil/core/tools'
import { withDeadline } from '@open-pencil/std/timing'

import type { ModelCredentialStore } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'

import { assertGenerated, KEY_GENERATION_DEADLINE_MS, pictureFromBase64 } from './http'

export interface ImageGeneratorOptions {
  fetch?: FetchFunction
  /** How long one generation may take; the provider's default, which no test waits for. */
  deadlineMs?: number
}

/** What one request to a provider carries. */
export interface KeyImageRequest extends Required<ImageGenerationRequest> {
  key: string
  fetch: FetchFunction
  signal: AbortSignal
}

export interface KeyImageProvider {
  /** The provider's name, as refusals give it. */
  service: string
  aspectRatios: readonly AspectRatio[]
  send: (request: KeyImageRequest) => Promise<Response>
  /**
   * The Base64 picture in the answer's JSON, or undefined when it holds none. Throws
   * `GenerationRefusedError` when the answer says why it holds none.
   */
  picture: (body: unknown) => string | undefined
}

/** `store` holds the connection's API key, read for each image so a changed key counts at once. */
export function keyImageGenerator(
  { service, aspectRatios, send, picture }: KeyImageProvider,
  store: ModelCredentialStore,
  { fetch = globalThis.fetch, deadlineMs = KEY_GENERATION_DEADLINE_MS }: ImageGeneratorOptions = {}
): ImageGenerator {
  return {
    aspectRatios,
    maxReferences: MAX_IMAGE_REFERENCES,
    async generate({ prompt, aspectRatio, references = [] }: ImageGenerationRequest) {
      return withDeadline(deadlineMs, async (signal) => {
        const key = await store.load()
        if (!key) throw new GenerationRefusedError(`No ${service} API key is saved.`)
        const response = await send({ prompt, aspectRatio, references, key, fetch, signal })
        await assertGenerated(response, service)
        return pictureFromBase64(picture(await response.json().catch(() => null)), service)
      })
    }
  }
}
