/**
 * `generate_image` on the server of an OpenAI-compatible connection, such as LocalAI or a
 * Stable Diffusion server on the person's own machine, with the Images API's
 * `/images/generations`: the prompt and size go in, and a Base64 picture, or the URL of one, comes
 * back. The server's key is optional, since a local one often has none.
 */

import { joinURL } from 'ufo'
import * as v from 'valibot'

import {
  type AspectRatio,
  type ImageGenerationRequest,
  type ImageGenerator
} from '@open-pencil/core/tools'
import { imageSize } from '@open-pencil/scene-graph/images'
import { withDeadline } from '@open-pencil/std/timing'

import {
  assertGenerated,
  KEY_GENERATION_DEADLINE_MS,
  pictureFromBase64
} from '@/app/ai/generation/http'
import { DIFFUSION_SIZES } from '@/app/ai/generation/sizes'
import type { ModelCredentialStore } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'

const SERVICE = 'The image server'

const responseSchema = v.looseObject({
  data: v.optional(
    v.array(v.looseObject({ b64_json: v.optional(v.string()), url: v.optional(v.string()) }))
  )
})

export interface OpenAICompatibleImageGeneratorOptions {
  /** The connection's base URL, such as `http://localhost:8080/v1`. */
  baseURL: string
  model: string
  store: ModelCredentialStore
  fetch?: FetchFunction
  /** How long one generation may take; the default above, which no test waits for. */
  deadlineMs?: number
}

export function openAICompatibleImageGenerator({
  baseURL,
  model,
  store,
  fetch = globalThis.fetch,
  deadlineMs = KEY_GENERATION_DEADLINE_MS
}: OpenAICompatibleImageGeneratorOptions): ImageGenerator {
  return {
    aspectRatios: Object.keys(DIFFUSION_SIZES) as AspectRatio[],
    async generate({ prompt, aspectRatio }: ImageGenerationRequest) {
      const [width, height] = DIFFUSION_SIZES[aspectRatio] ?? [1024, 1024]
      return withDeadline(deadlineMs, async (signal) => {
        const key = await store.load()
        const response = await fetch(joinURL(baseURL, 'images', 'generations'), {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(key && { authorization: `Bearer ${key}` })
          },
          body: JSON.stringify({
            model,
            prompt,
            n: 1,
            size: `${width}x${height}`,
            response_format: 'b64_json'
          }),
          signal
        })
        await assertGenerated(response, SERVICE)
        const parsed = v.safeParse(responseSchema, await response.json().catch(() => null))
        const picture = parsed.success ? parsed.output.data?.[0] : undefined
        if (picture?.b64_json) return pictureFromBase64(picture.b64_json, SERVICE)
        // Some servers ignore the format asked for and keep the picture at a URL of their own.
        if (!picture?.url) throw new Error(`${SERVICE} returned no image`)
        const download = await fetch(new URL(picture.url, baseURL), { signal })
        if (!download.ok) throw new Error(`${SERVICE} returned no image (HTTP ${download.status})`)
        const data = new Uint8Array(await download.arrayBuffer())
        if (!imageSize(data)) throw new Error(`${SERVICE} returned no image`)
        return data
      })
    }
  }
}
