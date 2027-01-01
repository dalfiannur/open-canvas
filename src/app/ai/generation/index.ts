import { setImageGenerator, type ImageGenerator } from '@open-pencil/core/tools'

import { modelConnectionCredentialStore } from '@/app/ai/models/runtime'
import type { AIModelConnection } from '@/app/ai/models/types'
import { chatGPTImageGenerator, imageGenerationFetch } from '@/app/ai/providers/chatgpt/generation'
import { googleImageGenerator } from '@/app/ai/providers/google/generation'
import { huggingFaceImageGenerator } from '@/app/ai/providers/huggingface/generation'
import { openAICompatibleImageGenerator } from '@/app/ai/providers/openai-compatible/generation'
import { openAIImageGenerator } from '@/app/ai/providers/openai/generation'

import { imageGenerationAvailable } from './state'

type GeneratorConnection = Pick<
  AIModelConnection,
  'id' | 'providerID' | 'huggingFaceImageEndpoint'
> &
  Partial<Pick<AIModelConnection, 'customBaseURL' | 'imageModel'>>

/** What the Design model's provider draws images with; `null` for a provider without generation. */
export function imageGeneratorFor(connection: GeneratorConnection): ImageGenerator | null {
  const store = modelConnectionCredentialStore(connection.id)
  const fetch = imageGenerationFetch()
  switch (connection.providerID) {
    case 'chatgpt':
      return chatGPTImageGenerator(store, { fetch })
    case 'openai':
      return openAIImageGenerator(store, { fetch })
    case 'google':
      return googleImageGenerator(store, { fetch })
    case 'openai-compatible': {
      const { customBaseURL: baseURL, imageModel: model } = connection
      // Without an image model named, the server is only asked for chat.
      return baseURL && model
        ? openAICompatibleImageGenerator({ baseURL, model, store, fetch })
        : null
    }
    case 'huggingface-endpoints': {
      const ref = connection.huggingFaceImageEndpoint
      return ref ? huggingFaceImageGenerator({ store, ref, fetch }) : null
    }
    default:
      return null
  }
}

/**
 * Points `generate_image` at what the Design model's provider generates with: the person's
 * ChatGPT plan, OpenAI or Google key, OpenAI-compatible server's image model, or Hugging Face
 * endpoint, and otherwise nothing, for the built-in chat and for agents reaching Open Canvas's
 * tools alike.
 */
export function refreshImageGenerator(connection: GeneratorConnection | null): void {
  const generator = connection && imageGeneratorFor(connection)
  setImageGenerator(generator)
  imageGenerationAvailable.value = generator !== null
}
