import { describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import { openAICompatibleImageGenerator } from '@/app/ai/providers/openai-compatible/generation'
import type { ModelCredentialStore } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const PNG = toUint8Array(PNG_BASE64)
const BASE_URL = 'http://localhost:8080/v1'

const keyed = (key: string | null): ModelCredentialStore => ({
  load: async () => key,
  save: () => Promise.resolve()
})

function server(answer: (url: string) => Response) {
  const sent: { url: string; init?: RequestInit }[] = []
  const fetch: FetchFunction = async (input, init) => {
    const url = String(input)
    sent.push({ url, init })
    return answer(url)
  }
  return { fetch, sent }
}

function generator(key: string | null, fetch: FetchFunction) {
  return openAICompatibleImageGenerator({
    baseURL: BASE_URL,
    model: 'sdxl',
    store: keyed(key),
    fetch
  })
}

describe('OpenAI-compatible image generator', () => {
  test("asks the connection's server for the model in a size near the ratio", async () => {
    const { fetch, sent } = server(() => Response.json({ data: [{ b64_json: PNG_BASE64 }] }))
    const image = await generator(null, fetch).generate({
      prompt: 'A lighthouse',
      aspectRatio: '16:9'
    })
    expect(image).toEqual(PNG)
    expect(sent[0]?.url).toBe(`${BASE_URL}/images/generations`)
    expect(JSON.parse(String(sent[0]?.init?.body))).toMatchObject({
      model: 'sdxl',
      prompt: 'A lighthouse',
      size: '1344x768'
    })
  })

  test('sends no authorization without a key, and a bearer token with one', async () => {
    const answer = () => Response.json({ data: [{ b64_json: PNG_BASE64 }] })
    const without = server(answer)
    await generator(null, without.fetch).generate({ prompt: 'x', aspectRatio: '1:1' })
    expect(new Headers(without.sent[0]?.init?.headers).has('authorization')).toBe(false)
    const withKey = server(answer)
    await generator('secret', withKey.fetch).generate({ prompt: 'x', aspectRatio: '1:1' })
    expect(new Headers(withKey.sent[0]?.init?.headers).get('authorization')).toBe('Bearer secret')
  })

  test('downloads the picture from the URL of a server that ignores the format asked for', async () => {
    const { fetch, sent } = server((url) =>
      url.endsWith('/images/generations')
        ? Response.json({ data: [{ url: '/files/out.png' }] })
        : new Response(PNG, { headers: { 'content-type': 'image/png' } })
    )
    const image = await generator(null, fetch).generate({ prompt: 'x', aspectRatio: '1:1' })
    expect(image).toEqual(PNG)
    expect(sent[1]?.url).toBe('http://localhost:8080/files/out.png')
  })

  test('takes no references, so the edit tool is left out', () => {
    const { fetch } = server(() => new Response('', { status: 500 }))
    expect(generator(null, fetch).maxReferences).toBeUndefined()
  })

  test('an answer without a picture fails, and a rejected prompt is passed on', async () => {
    const empty = server(() => Response.json({ data: [] }))
    await expect(
      generator(null, empty.fetch).generate({ prompt: 'x', aspectRatio: '1:1' })
    ).rejects.toThrow('returned no image')
    const rejected = server(() =>
      Response.json({ error: { message: 'Unknown model sdxl' } }, { status: 404 })
    )
    await expect(
      generator(null, rejected.fetch).generate({ prompt: 'x', aspectRatio: '1:1' })
    ).rejects.toThrow('Unknown model sdxl')
    expect(rejected.sent).toHaveLength(1)
  })
})
