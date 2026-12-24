/**
 * `generate_image` on a text-to-image Inference Endpoint, with the request the Hub's inference
 * toolkit takes: the prompt as `inputs`, the size in `parameters`, and the picture back as bytes.
 */

import {
  type AspectRatio,
  GenerationRefusedError,
  type ImageGenerator
} from '@open-pencil/core/tools'
import { imageSize } from '@open-pencil/scene-graph/images'
import { MINUTE_MS, withDeadline } from '@open-pencil/std/timing'

import type { ModelCredentialStore } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'

import { createInferenceEndpointsClient, type EndpointRef } from './api'
import { coldStartFetch } from './cold-start'

/** Within the tool's own deadline, and long enough for a replica to start and draw. */
export const HF_IMAGE_DEADLINE_MS = 4.5 * MINUTE_MS

/** About a megapixel each, in sizes the common diffusion models are trained on. */
const SIZES: Partial<Record<AspectRatio, readonly [number, number]>> = {
  '1:1': [1024, 1024],
  '3:2': [1216, 832],
  '2:3': [832, 1216],
  '4:3': [1152, 896],
  '3:4': [896, 1152],
  '16:9': [1344, 768],
  '9:16': [768, 1344]
}

export interface HuggingFaceImageGeneratorOptions {
  store: ModelCredentialStore
  ref: EndpointRef
  fetch?: FetchFunction
  deadlineMs?: number
}

export function huggingFaceImageGenerator({
  store,
  ref,
  fetch = globalThis.fetch,
  deadlineMs = HF_IMAGE_DEADLINE_MS
}: HuggingFaceImageGeneratorOptions): ImageGenerator {
  return {
    aspectRatios: Object.keys(SIZES) as AspectRatio[],
    async generate({ prompt, aspectRatio }) {
      const size = SIZES[aspectRatio] ?? [1024, 1024]
      return withDeadline(deadlineMs, async (signal) => {
        const token = await store.load()
        if (!token) throw new GenerationRefusedError('No Hugging Face token is saved.')
        const client = createInferenceEndpointsClient(token, fetch)
        const endpoint = await client.get(ref)
        if (endpoint.state === 'paused' || endpoint.state === 'failed') {
          throw new GenerationRefusedError(
            `The image endpoint ${ref} is ${endpoint.state}. Resume it in Settings.`
          )
        }
        const response = await coldStartFetch(fetch, { client, ref, deadlineMs })(endpoint.url, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
            accept: 'image/png'
          },
          body: JSON.stringify({ inputs: prompt, parameters: { width: size[0], height: size[1] } }),
          signal
        })
        if (!response.ok) {
          const detail = (await response.text()).slice(0, 300)
          throw new GenerationRefusedError(
            `The image endpoint refused the request (HTTP ${response.status}): ${detail}`
          )
        }
        const data = new Uint8Array(await response.arrayBuffer())
        if (!imageSize(data)) throw new Error('The image endpoint returned no image')
        return data
      })
    }
  }
}
