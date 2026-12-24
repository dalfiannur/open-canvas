import { describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import { GenerationRefusedError } from '@open-pencil/core/tools'

import { testProviderConnection } from '@/app/ai/models/connection-test'
import { createInferenceEndpointsClient } from '@/app/ai/providers/huggingface/api'
import { coldStartFetch } from '@/app/ai/providers/huggingface/cold-start'
import { huggingFaceImageGenerator } from '@/app/ai/providers/huggingface/generation'

import {
  chatReply,
  endpointURL,
  fakeHuggingFace,
  type FakeEndpoint
} from '#tests/helpers/ai/hugging-face'

const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
)

const chat = (state = 'running'): FakeEndpoint => ({
  name: 'chat',
  repository: 'org/chat-model',
  task: 'text-generation',
  state
})

const draw = (state = 'running'): FakeEndpoint => ({
  name: 'draw',
  repository: 'org/image-model',
  task: 'text-to-image',
  state
})

/** An endpoint that answers 503 to its first `failures` requests, as one starting does. */
function starting(failures: number) {
  let calls = 0
  return () => (calls++ < failures ? new Response('loading', { status: 503 }) : chatReply())
}

describe('Inference Endpoints API', () => {
  test('lists the account’s endpoints and those of organizations it may read', async () => {
    const hub = fakeHuggingFace({
      namespaces: { me: [chat()], team: [draw('paused')], locked: [] },
      forbidden: ['locked']
    })

    const listed = await createInferenceEndpointsClient('hf_token', hub.fetch).list()

    expect(listed).toEqual([
      {
        ref: 'me/chat',
        repository: 'org/chat-model',
        task: 'text-generation',
        url: endpointURL('chat'),
        state: 'running'
      },
      {
        ref: 'team/draw',
        repository: 'org/image-model',
        task: 'text-to-image',
        url: endpointURL('draw'),
        state: 'paused'
      }
    ])
    expect(
      hub.sent.every((request) => request.headers.get('authorization') === 'Bearer hf_token')
    ).toBe(true)
  })

  test('says why the account could not be listed', async () => {
    const hub = fakeHuggingFace({ namespaces: { me: [] }, forbidden: ['me'] })

    await expect(
      createInferenceEndpointsClient('hf_token', hub.fetch).list()
    ).rejects.toMatchObject({ message: 'Forbidden', status: 403 })
  })

  test('returns the endpoint as an action left it', async () => {
    const hub = fakeHuggingFace({ namespaces: { me: [chat()] } })
    const client = createInferenceEndpointsClient('hf_token', hub.fetch)

    expect((await client.act('me/chat', 'scale-to-zero')).state).toBe('scaledToZero')
    expect((await client.act('me/chat', 'resume')).state).toBe('pending')
    expect((await client.act('me/chat', 'pause')).state).toBe('paused')
  })
})

describe('requests to an endpoint that is starting', () => {
  const send = (endpoint: FakeEndpoint, serve: () => Response, deadlineMs?: number) => {
    const hub = fakeHuggingFace({ namespaces: { me: [endpoint] }, serve })
    const client = createInferenceEndpointsClient('hf_token', hub.fetch)
    const fetch = coldStartFetch(hub.fetch, { client, ref: 'me/chat', deadlineMs, retryMs: 1 })
    return fetch(`${endpointURL('chat')}/v1/chat/completions`, { method: 'POST', body: '{}' })
  }

  test('sends the request again until a replica answers', async () => {
    expect((await send(chat('scaledToZero'), starting(2))).status).toBe(200)
  })

  test('gives the refusal back at once when the endpoint is paused', async () => {
    let calls = 0
    const response = await send(chat('paused'), () => {
      calls++
      return new Response('paused', { status: 503 })
    })

    expect(response.status).toBe(503)
    expect(calls).toBe(1)
  })

  test('gives up after the deadline', async () => {
    const response = await send(chat('initializing'), starting(Number.POSITIVE_INFINITY), 20)

    expect(response.status).toBe(503)
  })
})

describe('testing an endpoint connection', () => {
  const run = (state: string, serve: () => Response) => {
    const hub = fakeHuggingFace({ namespaces: { me: [chat(state)] }, serve })
    return testProviderConnection(
      {
        providerID: 'huggingface-endpoints',
        apiKey: 'hf_token',
        modelID: '',
        customModelID: 'org/chat-model',
        customBaseURL: endpointURL('chat'),
        customAPIType: 'completions',
        huggingFaceEndpoint: 'me/chat'
      },
      { fetch: hub.fetch }
    )
  }

  test('passes when the model calls the tool', async () => {
    expect(await run('running', () => chatReply('ping'))).toEqual({ ok: true })
  })

  test('fails a model that only talks, and an engine that refuses tools', async () => {
    const refusal = () =>
      Response.json(
        { error: { message: '"auto" tool choice requires --enable-auto-tool-choice' } },
        { status: 400 }
      )

    for (const serve of [() => chatReply(), refusal]) {
      expect(await run('running', serve)).toEqual({ ok: false, reason: 'no-tool-calling' })
    }
  })

  test('does not wait for an endpoint that is not running', async () => {
    expect(await run('scaledToZero', () => chatReply('ping'))).toEqual({
      ok: false,
      reason: 'endpoint-not-ready'
    })
  })
})

describe('images from a text-to-image endpoint', () => {
  const generator = (endpoint: FakeEndpoint, serve: () => Response) => {
    const hub = fakeHuggingFace({ namespaces: { me: [endpoint] }, serve })
    const store = { load: async () => 'hf_token', save: async () => undefined }
    return { hub, image: huggingFaceImageGenerator({ store, ref: 'me/draw', fetch: hub.fetch }) }
  }

  test('asks for a picture in the layer’s proportions', async () => {
    const { hub, image } = generator(draw(), () => new Response(PNG))

    const bytes = await image.generate({ prompt: 'a red kite', aspectRatio: '16:9' })

    expect(bytes).toEqual(PNG)
    const request = hub.sent.at(-1)
    expect(request?.url).toBe(`${endpointURL('draw')}/`)
    expect(JSON.parse(request?.body ?? '')).toEqual({
      inputs: 'a red kite',
      parameters: { width: 1344, height: 768 }
    })
  })

  test('passes on why it will not draw', async () => {
    const paused = generator(draw('paused'), () => new Response(PNG))
    const refused = generator(draw(), () => new Response('prompt rejected', { status: 422 }))

    for (const { image } of [paused, refused]) {
      await expect(image.generate({ prompt: 'a kite', aspectRatio: '1:1' })).rejects.toThrow(
        GenerationRefusedError
      )
    }
  })
})
