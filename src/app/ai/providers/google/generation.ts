/**
 * `generate_image` through the person's own Gemini key, with an image model's `generateContent`:
 * the prompt and any references go in as parts, and the picture comes back as a Base64 part.
 */

import { fromUint8Array } from 'js-base64'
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

const SERVICE = 'Google'
const MODEL = 'gemini-2.5-flash-image'
const GENERATE_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`
const ASPECT_RATIOS: readonly AspectRatio[] = ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16']

const partSchema = v.looseObject({
  text: v.optional(v.string()),
  inlineData: v.optional(v.looseObject({ data: v.optional(v.string()) }))
})
const responseSchema = v.looseObject({
  candidates: v.optional(
    v.array(
      v.looseObject({
        content: v.optional(v.looseObject({ parts: v.optional(v.array(partSchema)) }))
      })
    )
  ),
  promptFeedback: v.optional(v.looseObject({ blockReason: v.optional(v.string()) }))
})

export interface GoogleImageGeneratorOptions {
  fetch?: FetchFunction
  /** How long one generation may take; the default above, which no test waits for. */
  deadlineMs?: number
}

/** `store` holds the connection's API key, read for each image so a changed key counts at once. */
export function googleImageGenerator(
  store: ModelCredentialStore,
  {
    fetch = globalThis.fetch,
    deadlineMs = KEY_GENERATION_DEADLINE_MS
  }: GoogleImageGeneratorOptions = {}
): ImageGenerator {
  return {
    aspectRatios: ASPECT_RATIOS,
    maxReferences: MAX_IMAGE_REFERENCES,
    async generate({ prompt, aspectRatio, references = [] }: ImageGenerationRequest) {
      return withDeadline(deadlineMs, async (signal) => {
        const key = await store.load()
        if (!key) throw new GenerationRefusedError('No Google API key is saved.')
        const response = await fetch(GENERATE_URL, {
          method: 'POST',
          headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  ...references.map((reference) => ({
                    inlineData: {
                      mimeType: imageMimeType(reference),
                      data: fromUint8Array(reference)
                    }
                  })),
                  { text: prompt }
                ]
              }
            ],
            generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio } }
          }),
          signal
        })
        await assertGenerated(response, SERVICE)
        const parsed = v.safeParse(responseSchema, await response.json().catch(() => null))
        const output = parsed.success ? parsed.output : null
        const parts = output?.candidates?.[0]?.content?.parts ?? []
        const encoded = parts.find((part) => part.inlineData?.data)?.inlineData?.data
        if (!encoded) {
          // A model that will not draw says why in text, or the prompt is blocked outright.
          const reason =
            output?.promptFeedback?.blockReason ??
            parts.find((part) => part.text)?.text?.slice(0, 300)
          if (reason) throw new GenerationRefusedError(`Gemini did not draw the image: ${reason}`)
        }
        return pictureFromBase64(encoded, SERVICE)
      })
    }
  }
}
