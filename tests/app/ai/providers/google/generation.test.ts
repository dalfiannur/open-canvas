import { describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import { GenerationRefusedError } from '@open-pencil/core/tools'

import { googleImageGenerator } from '@/app/ai/providers/google/generation'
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

const candidate = (parts: unknown[]) => Response.json({ candidates: [{ content: { parts } }] })
const picture = () => candidate([{ inlineData: { mimeType: 'image/png', data: PNG_BASE64 } }])

describe('Google image generator', () => {
  test('asks for the aspect ratio with the key in a header, never in the URL', async () => {
    const { fetch, sent } = backend(picture)
    const generator = googleImageGenerator(keyed('g-key'), { fetch })
    const image = await generator.generate({ prompt: 'A lighthouse', aspectRatio: '16:9' })
    expect(image).toEqual(PNG)
    expect(sent[0]?.url).not.toContain('g-key')
    expect(new Headers(sent[0]?.init.headers).get('x-goog-api-key')).toBe('g-key')
    expect(JSON.parse(String(sent[0]?.init.body))).toMatchObject({
      contents: [{ parts: [{ text: 'A lighthouse' }] }],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '16:9' } }
    })
  })

  test('sends each reference as an inline image before the prompt', async () => {
    const { fetch, sent } = backend(picture)
    const generator = googleImageGenerator(keyed('g-key'), { fetch })
    await generator.generate({ prompt: 'Like this', aspectRatio: '1:1', references: [PNG] })
    const body = JSON.parse(String(sent[0]?.init.body))
    expect(body.contents[0].parts).toEqual([
      { inlineData: { mimeType: 'image/png', data: PNG_BASE64 } },
      { text: 'Like this' }
    ])
  })

  test('a model that answers in text instead of drawing has its reason passed on', async () => {
    const { fetch } = backend(() => candidate([{ text: 'I cannot draw that.' }]))
    const generator = googleImageGenerator(keyed('g-key'), { fetch })
    const failure = await generator.generate({ prompt: 'x', aspectRatio: '1:1' }).catch((e) => e)
    expect(failure).toBeInstanceOf(GenerationRefusedError)
    expect(failure.message).toContain('I cannot draw that.')
  })

  test('a blocked prompt is a refusal with the block reason', async () => {
    const { fetch } = backend(() => Response.json({ promptFeedback: { blockReason: 'SAFETY' } }))
    const generator = googleImageGenerator(keyed('g-key'), { fetch })
    await expect(generator.generate({ prompt: 'x', aspectRatio: '1:1' })).rejects.toThrow('SAFETY')
  })

  test('refuses without a key, before anything is sent', async () => {
    const { fetch, sent } = backend(picture)
    const generator = googleImageGenerator(keyed(null), { fetch })
    await expect(generator.generate({ prompt: 'x', aspectRatio: '1:1' })).rejects.toThrow(
      GenerationRefusedError
    )
    expect(sent).toHaveLength(0)
  })

  test('an empty answer fails without being a refusal', async () => {
    const { fetch } = backend(() => Response.json({ candidates: [] }))
    const generator = googleImageGenerator(keyed('g-key'), { fetch })
    const failure = await generator.generate({ prompt: 'x', aspectRatio: '1:1' }).catch((e) => e)
    expect(failure).not.toBeInstanceOf(GenerationRefusedError)
    expect(failure.message).toContain('returned no image')
  })
})
