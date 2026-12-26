/**
 * `generate_image` through the person's own OpenAI key, with the Images API: a generation without
 * references, an edit with them, each answered by one Base64 picture inside JSON.
 */

import * as v from 'valibot'

import {
  type AspectRatio,
  GenerationRefusedError,
  type ImageGenerationRequest,
  type ImageGenerator,
  MAX_IMAGE_REFERENCES
} from '@open-pencil/core/tools'
import { imageMimeType } from '@open-pencil/scene-graph/images'
import { withDeadline } from '@open-pencil/std/timing'

import {
  assertGenerated,
  KEY_GENERATION_DEADLINE_MS,
  pictureFromBase64
} from '@/app/ai/generation/http'
import type { ModelCredentialStore } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'

const SERVICE = 'OpenAI'
const IMAGES_URL = 'https://api.openai.com/v1/images'
const MODEL = 'gpt-image-1'

/** The only sizes the model draws in. */
const SIZES: Partial<Record<AspectRatio, string>> = {
  '1:1': '1024x1024',
  '3:2': '1536x1024',
  '2:3': '1024x1536'
}

const responseSchema = v.looseObject({
  data: v.optional(v.array(v.looseObject({ b64_json: v.optional(v.string()) })))
})

export interface OpenAIImageGeneratorOptions {
  fetch?: FetchFunction
  /** How long one generation may take; the default above, which no test waits for. */
  deadlineMs?: number
}

/** `store` holds the connection's API key, read for each image so a changed key counts at once. */
export function openAIImageGenerator(
  store: ModelCredentialStore,
  {
    fetch = globalThis.fetch,
    deadlineMs = KEY_GENERATION_DEADLINE_MS
  }: OpenAIImageGeneratorOptions = {}
): ImageGenerator {
  return {
    aspectRatios: Object.keys(SIZES) as AspectRatio[],
    maxReferences: MAX_IMAGE_REFERENCES,
    async generate({ prompt, aspectRatio, references = [] }: ImageGenerationRequest) {
      const size = SIZES[aspectRatio] ?? '1024x1024'
      return withDeadline(deadlineMs, async (signal) => {
        const key = await store.load()
        if (!key) throw new GenerationRefusedError('No OpenAI API key is saved.')
        const headers = { authorization: `Bearer ${key}` }
        let response: Response
        if (references.length === 0) {
          response = await fetch(`${IMAGES_URL}/generations`, {
            method: 'POST',
            headers: { ...headers, 'content-type': 'application/json' },
            body: JSON.stringify({ model: MODEL, prompt, size, n: 1 }),
            signal
          })
        } else {
          const form = new FormData()
          form.set('model', MODEL)
          form.set('prompt', prompt)
          form.set('size', size)
          form.set('n', '1')
          references.forEach((reference, index) => {
            const type = imageMimeType(reference)
            form.append(
              'image[]',
              new Blob([reference as Uint8Array<ArrayBuffer>], { type }),
              `reference-${index}.${type.split('/')[1]}`
            )
          })
          // The boundary in the content type is the form's own, so it is left to the transport.
          response = await fetch(`${IMAGES_URL}/edits`, {
            method: 'POST',
            headers,
            body: form,
            signal
          })
        }
        await assertGenerated(response, SERVICE)
        const parsed = v.safeParse(responseSchema, await response.json().catch(() => null))
        return pictureFromBase64(
          parsed.success ? parsed.output.data?.[0]?.b64_json : undefined,
          SERVICE
        )
      })
    }
  }
}
