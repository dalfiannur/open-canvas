import {
  setImageGenerator,
  setVectorGenerator,
  type ImageGenerator,
  type VectorGenerator
} from '@open-pencil/core/tools'

import { modelConnectionCredentialStore } from '@/app/ai/models/runtime'
import type { AIModelConnection } from '@/app/ai/models/types'
import { chatGPTImageGenerator, imageGenerationFetch } from '@/app/ai/providers/chatgpt/generation'
import { googleImageGenerator } from '@/app/ai/providers/google/generation'
import { huggingFaceImageGenerator } from '@/app/ai/providers/huggingface/generation'
import { openAICompatibleImageGenerator } from '@/app/ai/providers/openai-compatible/generation'
import { openAIImageGenerator } from '@/app/ai/providers/openai/generation'
import { cloudGenerators } from '@/app/ai/providers/openpencil/generation'

import { imageGenerationAvailable } from './state'

type GeneratorConnection = Pick<
  AIModelConnection,
  'id' | 'providerID' | 'cloudWorkspaceId' | 'huggingFaceImageEndpoint'
> &
  Partial<Pick<AIModelConnection, 'customBaseURL' | 'imageModel'>>

interface Generators {
  image: ImageGenerator | null
  vector: VectorGenerator | null
}

/** What the Design model's provider generates with; nothing for a provider without generation. */
export async function generatorsFor(connection: GeneratorConnection): Promise<Generators> {
  if (connection.providerID === 'chatgpt') {
    const store = modelConnectionCredentialStore(connection.id)
    return { image: chatGPTImageGenerator(store, { fetch: imageGenerationFetch() }), vector: null }
  }
  if (connection.providerID === 'openai' || connection.providerID === 'google') {
    const store = modelConnectionCredentialStore(connection.id)
    const options = { fetch: imageGenerationFetch() }
    const image =
      connection.providerID === 'openai'
        ? openAIImageGenerator(store, options)
        : googleImageGenerator(store, options)
    return { image, vector: null }
  }
  if (connection.providerID === 'openai-compatible') {
    const { customBaseURL: baseURL, imageModel: model } = connection
    // Without an image model named, the server is only asked for chat.
    const image =
      baseURL && model
        ? openAICompatibleImageGenerator({
            baseURL,
            model,
            store: modelConnectionCredentialStore(connection.id),
            fetch: imageGenerationFetch()
          })
        : null
    return { image, vector: null }
  }
  if (connection.providerID === 'huggingface-endpoints') {
    const ref = connection.huggingFaceImageEndpoint
    const image = ref
      ? huggingFaceImageGenerator({
          store: modelConnectionCredentialStore(connection.id),
          ref,
          fetch: imageGenerationFetch()
        })
      : null
    return { image, vector: null }
  }
  return cloudGenerators(connection)
}

let refresh = 0

/**
 * Points `generate_image` and `generate_vector` at what the Design model's provider generates
 * with: Cloud's services when its catalog offers them, the person's ChatGPT plan, OpenAI or Google
 * key, OpenAI-compatible server's image model, or Hugging Face endpoint for images, and otherwise nothing, for the built-in chat and for
 * agents reaching Open Canvas's tools alike.
 */
export async function refreshGenerators(connection: GeneratorConnection | null): Promise<void> {
  const current = ++refresh
  // Until the new provider is read, nothing generates, so no call is charged to the old one.
  setImageGenerator(null)
  setVectorGenerator(null)
  imageGenerationAvailable.value = false
  const generators = connection ? await generatorsFor(connection) : null
  // A later change may have finished first; its generators stand.
  if (current !== refresh) return
  setImageGenerator(generators?.image ?? null)
  setVectorGenerator(generators?.vector ?? null)
  imageGenerationAvailable.value = Boolean(generators?.image)
}
