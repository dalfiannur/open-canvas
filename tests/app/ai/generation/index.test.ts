import { describe, expect, test } from 'bun:test'

import { generatorsFor } from '@/app/ai/generation'

describe('generators for the Design model', () => {
  test("a ChatGPT model draws images through the person's plan, and no vectors", async () => {
    const generators = await generatorsFor({ id: 'chatgpt-connection', providerID: 'chatgpt' })
    expect(generators.image?.maxReferences).toBe(5)
    expect(generators.image?.aspectRatios).toContain('16:9')
    expect(generators.vector).toBeNull()
  })

  test('OpenAI and Google keys draw images with references, and no vectors', async () => {
    const openai = await generatorsFor({ id: 'openai-connection', providerID: 'openai' })
    expect(openai.image?.aspectRatios).toEqual(['1:1', '3:2', '2:3'])
    expect(openai.image?.maxReferences).toBe(5)
    expect(openai.vector).toBeNull()
    const google = await generatorsFor({ id: 'google-connection', providerID: 'google' })
    expect(google.image?.aspectRatios).toContain('16:9')
    expect(google.vector).toBeNull()
  })

  test('an OpenAI-compatible server draws only once an image model is named, and takes no references', async () => {
    const connection = {
      id: 'local',
      providerID: 'openai-compatible',
      customBaseURL: 'http://localhost:8080/v1'
    } as const
    expect(await generatorsFor(connection)).toEqual({ image: null, vector: null })
    const named = await generatorsFor({ ...connection, imageModel: 'sdxl' })
    expect(named.image?.aspectRatios).toContain('16:9')
    expect(named.image?.maxReferences).toBeUndefined()
    expect(named.vector).toBeNull()
  })

  test('a provider without generation offers neither', async () => {
    expect(await generatorsFor({ id: 'anthropic-connection', providerID: 'anthropic' })).toEqual({
      image: null,
      vector: null
    })
  })
})
