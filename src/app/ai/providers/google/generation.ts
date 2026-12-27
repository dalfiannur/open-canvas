/**
 * `generate_image` through the person's own Gemini key, with an image model's `generateContent`:
 * the prompt and any references go in as parts, and the picture comes back as a Base64 part.
 */

import { fromUint8Array } from 'js-base64'
import * as v from 'valibot'

import {
  type AspectRatio,
  GenerationRefusedError,
  type ImageGenerator
} from '@open-pencil/core/tools'
import { imageMimeType } from '@open-pencil/scene-graph/images'

import {
  type ImageGeneratorOptions,
  type KeyImageProvider,
  keyImageGenerator
} from '@/app/ai/generation/key'
import type { ModelCredentialStore } from '@/app/ai/providers/types'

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

const google: KeyImageProvider = {
  service: 'Google',
  aspectRatios: ASPECT_RATIOS,
  send: ({ prompt, aspectRatio, references, key, fetch, signal }) =>
    fetch(GENERATE_URL, {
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
    }),
  picture(body) {
    const parsed = v.safeParse(responseSchema, body)
    const output = parsed.success ? parsed.output : null
    const parts = output?.candidates?.[0]?.content?.parts ?? []
    const encoded = parts.find((part) => part.inlineData?.data)?.inlineData?.data
    if (!encoded) {
      // A model that will not draw says why in text, or the prompt is blocked outright.
      const reason =
        output?.promptFeedback?.blockReason ?? parts.find((part) => part.text)?.text?.slice(0, 300)
      if (reason) throw new GenerationRefusedError(`Gemini did not draw the image: ${reason}`)
    }
    return encoded
  }
}

export function googleImageGenerator(
  store: ModelCredentialStore,
  options?: ImageGeneratorOptions
): ImageGenerator {
  return keyImageGenerator(google, store, options)
}
