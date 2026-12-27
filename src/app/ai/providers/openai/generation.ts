/**
 * `generate_image` through the person's own OpenAI key, with the Images API: a generation without
 * references, an edit with them, each answered by one Base64 picture inside JSON.
 */

import * as v from 'valibot'

import type { AspectRatio, ImageGenerator } from '@open-pencil/core/tools'
import { imageMimeType } from '@open-pencil/scene-graph/images'

import {
  type ImageGeneratorOptions,
  type KeyImageProvider,
  type KeyImageRequest,
  keyImageGenerator
} from '@/app/ai/generation/key'
import type { ModelCredentialStore } from '@/app/ai/providers/types'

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

function send({ prompt, aspectRatio, references, key, fetch, signal }: KeyImageRequest) {
  const size = SIZES[aspectRatio] ?? '1024x1024'
  const headers = { authorization: `Bearer ${key}` }
  if (references.length === 0) {
    return fetch(`${IMAGES_URL}/generations`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, prompt, size, n: 1 }),
      signal
    })
  }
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
  return fetch(`${IMAGES_URL}/edits`, { method: 'POST', headers, body: form, signal })
}

const openAI: KeyImageProvider = {
  service: 'OpenAI',
  aspectRatios: Object.keys(SIZES) as AspectRatio[],
  send,
  picture(body) {
    const parsed = v.safeParse(responseSchema, body)
    return parsed.success ? parsed.output.data?.[0]?.b64_json : undefined
  }
}

export function openAIImageGenerator(
  store: ModelCredentialStore,
  options?: ImageGeneratorOptions
): ImageGenerator {
  return keyImageGenerator(openAI, store, options)
}
