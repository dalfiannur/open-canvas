import { describe, expect, test } from 'bun:test'

import { imageGeneratorFor } from '@/app/ai/generation'

describe('image generator for the Design model', () => {
  test("a ChatGPT model draws images through the person's plan", () => {
    const generator = imageGeneratorFor({ id: 'chatgpt-connection', providerID: 'chatgpt' })
    expect(generator?.maxReferences).toBe(5)
    expect(generator?.aspectRatios).toContain('16:9')
  })

  test('OpenAI and Google keys draw images with references', () => {
    const openai = imageGeneratorFor({ id: 'openai-connection', providerID: 'openai' })
    expect(openai?.aspectRatios).toEqual(['1:1', '3:2', '2:3'])
    expect(openai?.maxReferences).toBe(5)
    const google = imageGeneratorFor({ id: 'google-connection', providerID: 'google' })
    expect(google?.aspectRatios).toContain('16:9')
  })

  test('an OpenAI-compatible server draws only once an image model is named, and takes no references', () => {
    const connection = {
      id: 'local',
      providerID: 'openai-compatible',
      customBaseURL: 'http://localhost:8080/v1'
    } as const
    expect(imageGeneratorFor(connection)).toBeNull()
    const named = imageGeneratorFor({ ...connection, imageModel: 'sdxl' })
    expect(named?.aspectRatios).toContain('16:9')
    expect(named?.maxReferences).toBeUndefined()
  })

  test('a provider without generation draws nothing', () => {
    expect(imageGeneratorFor({ id: 'anthropic-connection', providerID: 'anthropic' })).toBeNull()
  })
})
