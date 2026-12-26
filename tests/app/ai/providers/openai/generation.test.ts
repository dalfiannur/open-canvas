import { describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import { GenerationRefusedError } from '@open-pencil/core/tools'

import { openAIImageGenerator } from '@/app/ai/providers/openai/generation'
import type { ModelCredentialStore } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const PNG = toUint8Array(PNG_BASE64)

const keyed = (key: string | null): ModelCredentialStore => ({
  load: async () => key,
  save: () => Promise.resolve()
})

function backend(answer: () => Response) {
  const sent: { url: string; init: RequestInit }[] = []
  const fetch: FetchFunction = async (input, init = {}) => {
    sent.push({ url: String(input), init })
    return answer()
  }
  return { fetch, sent }
}

const picture = () => Response.json({ data: [{ b64_json: PNG_BASE64 }] })

describe('OpenAI image generator', () => {
  test('draws in the size nearest the aspect ratio with the key as a bearer token', async () => {
    const { fetch, sent } = backend(picture)
    const generator = openAIImageGenerator(keyed('sk-test'), { fetch })
    const image = await generator.generate({ prompt: 'A lighthouse', aspectRatio: '3:2' })
    expect(image).toEqual(PNG)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.url).toBe('https://api.openai.com/v1/images/generations')
    expect(new Headers(sent[0]?.init.headers).get('authorization')).toBe('Bearer sk-test')
    expect(JSON.parse(String(sent[0]?.init.body))).toMatchObject({
      prompt: 'A lighthouse',
      size: '1536x1024'
    })
  })

  test('only offers the ratios the model draws in', () => {
    const generator = openAIImageGenerator(keyed('sk-test'))
    expect(generator.aspectRatios).toEqual(['1:1', '3:2', '2:3'])
  })

  test('references make an edit with each layer as an image part', async () => {
    const { fetch, sent } = backend(picture)
    const generator = openAIImageGenerator(keyed('sk-test'), { fetch })
    await generator.generate({
      prompt: 'Same style, at night',
      aspectRatio: '1:1',
      references: [PNG, PNG]
    })
    expect(sent[0]?.url).toBe('https://api.openai.com/v1/images/edits')
    const form = sent[0]?.init.body
    expect(form).toBeInstanceOf(FormData)
    expect((form as FormData).getAll('image[]')).toHaveLength(2)
    expect((form as FormData).get('prompt')).toBe('Same style, at night')
  })

  test('refuses without a key, before anything is sent', async () => {
    const { fetch, sent } = backend(picture)
    const generator = openAIImageGenerator(keyed(null), { fetch })
    await expect(generator.generate({ prompt: 'x', aspectRatio: '1:1' })).rejects.toThrow(
      GenerationRefusedError
    )
    expect(sent).toHaveLength(0)
  })

  test("passes on the provider's reason for a rejected prompt, and is not sent again", async () => {
    const { fetch, sent } = backend(() =>
      Response.json(
        { error: { message: 'Your request was rejected by the safety system.' } },
        { status: 400 }
      )
    )
    const generator = openAIImageGenerator(keyed('sk-test'), { fetch })
    await expect(generator.generate({ prompt: 'x', aspectRatio: '1:1' })).rejects.toThrow(
      'Your request was rejected by the safety system.'
    )
    expect(sent).toHaveLength(1)
  })

  test('a rejected key asks the person to check it', async () => {
    const { fetch } = backend(() =>
      Response.json({ error: { message: 'Incorrect API key' } }, { status: 401 })
    )
    const generator = openAIImageGenerator(keyed('bad'), { fetch })
    await expect(generator.generate({ prompt: 'x', aspectRatio: '1:1' })).rejects.toThrow(
      /refused the API key.*Check it in AI settings/
    )
  })

  test('a server error is a plain failure, not a refusal', async () => {
    const { fetch } = backend(() => new Response('oops', { status: 503 }))
    const generator = openAIImageGenerator(keyed('sk-test'), { fetch })
    const failure = await generator.generate({ prompt: 'x', aspectRatio: '1:1' }).catch((e) => e)
    expect(failure).toBeInstanceOf(Error)
    expect(failure).not.toBeInstanceOf(GenerationRefusedError)
  })

  test('an answer that is not an image fails', async () => {
    const { fetch } = backend(() => Response.json({ data: [{ b64_json: 'aGVsbG8=' }] }))
    const generator = openAIImageGenerator(keyed('sk-test'), { fetch })
    await expect(generator.generate({ prompt: 'x', aspectRatio: '1:1' })).rejects.toThrow(
      'returned no image'
    )
  })
})
