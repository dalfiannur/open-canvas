import { joinURL } from 'ufo'

import { createOpenAICompatibleAdapter } from '@/app/ai/providers/compatible'
import type { ModelProviderAdapter } from '@/app/ai/providers/types'

import { createInferenceEndpointsClient } from './api'
import { coldStartFetch } from './cold-start'

/** An endpoint serves the OpenAI Chat Completions API under `/v1`, whatever engine runs it. */
const chat = createOpenAICompatibleAdapter({
  baseURL: (config) => joinURL(config.customBaseURL, 'v1'),
  mode: 'chat'
})

export const huggingFaceAdapter: ModelProviderAdapter = {
  create(config, runtime) {
    const fetch = runtime.fetch ?? globalThis.fetch
    if (!config.huggingFaceEndpoint) return chat.create(config, runtime)
    return chat.create(config, {
      ...runtime,
      fetch: coldStartFetch(fetch, {
        client: createInferenceEndpointsClient(config.apiKey, fetch),
        ref: config.huggingFaceEndpoint
      })
    })
  }
}
