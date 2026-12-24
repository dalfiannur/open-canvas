/** A stand-in for the Hub, the Inference Endpoints API, and endpoints, after its OpenAPI schema. */

import type { FetchFunction } from '@/app/http/types'

export type FakeEndpoint = {
  name: string
  repository: string
  task: string
  state: string
}

export type SentRequest = {
  method: string
  url: string
  headers: Headers
  body: string
}

export const endpointURL = (name: string) => `https://${name}.endpoints.huggingface.cloud`

export interface FakeHuggingFaceOptions {
  /** Endpoints by the account or organization that owns them; the first is the account. */
  namespaces: Record<string, FakeEndpoint[]>
  /** Organizations the token may not read. */
  forbidden?: string[]
  /** What an endpoint itself answers. */
  serve?: (request: SentRequest) => Response | Promise<Response>
}

export function fakeHuggingFace({ namespaces, forbidden = [], serve }: FakeHuggingFaceOptions) {
  const sent: SentRequest[] = []
  const [account, ...orgs] = Object.keys(namespaces)
  const raw = (endpoint: FakeEndpoint) => ({
    name: endpoint.name,
    model: { repository: endpoint.repository, task: endpoint.task },
    status: { state: endpoint.state, url: endpointURL(endpoint.name) }
  })
  const ACTIONS: Record<string, string> = {
    resume: 'pending',
    pause: 'paused',
    'scale-to-zero': 'scaledToZero'
  }

  function api(url: URL, method: string): Response {
    const [, , , namespace, name, action] = url.pathname.split('/')
    if (forbidden.includes(namespace)) {
      return Response.json({ error: 'Forbidden' }, { status: 403 })
    }
    const owned = namespaces[namespace] ?? []
    if (!name) return Response.json({ items: owned.map(raw) })
    const endpoint = owned.find((item) => item.name === name)
    if (!endpoint) return Response.json({ error: 'Not found' }, { status: 404 })
    if (method === 'POST' && action) {
      if (action === 'resume' && endpoint.state === 'running') {
        return Response.json({ error: 'Endpoint is already running' }, { status: 400 })
      }
      endpoint.state = ACTIONS[action] ?? endpoint.state
    }
    return Response.json(raw(endpoint))
  }

  const fetch: FetchFunction = async (input, init) => {
    const request = new Request(input, init)
    const entry = {
      method: request.method,
      url: request.url,
      headers: request.headers,
      body: await request.text()
    }
    sent.push(entry)
    const url = new URL(request.url)
    if (url.hostname === 'huggingface.co') {
      return Response.json({ name: account, orgs: orgs.map((name) => ({ name })) })
    }
    if (url.hostname === 'api.endpoints.huggingface.cloud') return api(url, request.method)
    if (!serve) throw new Error(`No endpoint answers ${request.url}`)
    return serve(entry)
  }

  return { fetch, sent }
}

/** A Chat Completions reply, calling `tool` or answering with text. */
export function chatReply(tool?: string): Response {
  const message = tool
    ? {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call-1', type: 'function', function: { name: tool, arguments: '{}' } }]
      }
    : { role: 'assistant', content: 'OK' }
  return Response.json({
    id: 'reply-1',
    object: 'chat.completion',
    created: 0,
    model: 'served-model',
    choices: [{ index: 0, message, finish_reason: tool ? 'tool_calls' : 'stop' }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
  })
}
