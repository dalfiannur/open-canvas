/**
 * The Hugging Face Inference Endpoints management API, as far as choosing and waking an endpoint
 * takes it (https://api.endpoints.huggingface.cloud). Creating and deleting endpoints stays on
 * Hugging Face's own site.
 */

import { ofetch } from 'ofetch'
import { joinURL } from 'ufo'
import * as v from 'valibot'

import type { FetchFunction } from '@/app/http/types'

export const HUB_URL = 'https://huggingface.co'
export const ENDPOINTS_API_URL = 'https://api.endpoints.huggingface.cloud'

/** An endpoint as `namespace/name`, which the connection keeps. */
export type EndpointRef = string

export type EndpointState =
  | 'pending'
  | 'initializing'
  | 'updating'
  | 'updateFailed'
  | 'running'
  | 'paused'
  | 'failed'
  | 'scaledToZero'

export type InferenceEndpoint = {
  ref: EndpointRef
  /** The Hub repository it serves. */
  repository: string
  /** The Hub task, such as `text-generation` or `text-to-image`. */
  task: string
  /** Where it answers; empty until it has been deployed once. */
  url: string
  state: EndpointState
}

export type EndpointAction = 'resume' | 'pause' | 'scale-to-zero'

export class HuggingFaceAPIError extends Error {
  override readonly name = 'HuggingFaceAPIError'
  constructor(
    message: string,
    readonly status: number | null
  ) {
    super(message)
  }
}

const whoamiSchema = v.looseObject({
  name: v.string(),
  orgs: v.optional(v.array(v.looseObject({ name: v.string() })), [])
})

const endpointSchema = v.looseObject({
  name: v.string(),
  model: v.looseObject({ repository: v.string(), task: v.optional(v.nullable(v.string())) }),
  status: v.looseObject({ state: v.string(), url: v.optional(v.nullable(v.string())) })
})

const listSchema = v.looseObject({ items: v.array(endpointSchema) })

const modelsSchema = v.looseObject({
  data: v.pipe(v.array(v.looseObject({ id: v.string() })), v.minLength(1))
})

const errorSchema = v.looseObject({
  error: v.optional(v.string()),
  message: v.optional(v.string())
})

function toEndpoint(
  namespace: string,
  raw: v.InferOutput<typeof endpointSchema>
): InferenceEndpoint {
  return {
    ref: `${namespace}/${raw.name}`,
    repository: raw.model.repository,
    task: raw.model.task ?? '',
    url: raw.status.url ?? '',
    state: raw.status.state as EndpointState
  }
}

function endpointPath(ref: EndpointRef): { namespace: string; path: string } {
  const [namespace, name] = ref.split('/')
  if (!namespace || !name) throw new HuggingFaceAPIError(`Not an endpoint: ${ref}`, null)
  return {
    namespace,
    path: joinURL('v2/endpoint', encodeURIComponent(namespace), encodeURIComponent(name))
  }
}

export interface InferenceEndpointsClient {
  /** The endpoints of the account and of each organization it belongs to that lets it read them. */
  list(): Promise<InferenceEndpoint[]>
  get(ref: EndpointRef): Promise<InferenceEndpoint>
  act(ref: EndpointRef, action: EndpointAction): Promise<InferenceEndpoint>
  /**
   * The model name a running endpoint answers to, which an engine such as vLLM checks; `null`
   * when it lists none.
   */
  servedModel(url: string): Promise<string | null>
}

export function createInferenceEndpointsClient(
  token: string,
  fetch: FetchFunction = globalThis.fetch
): InferenceEndpointsClient {
  async function request(url: string, method: 'GET' | 'POST' = 'GET'): Promise<unknown> {
    const response = await ofetch.create({}, { fetch }).raw(url, {
      method,
      headers: { authorization: `Bearer ${token}` },
      responseType: 'json',
      retry: 0,
      ignoreResponseError: true
    })
    if (response.ok) return response._data
    const body = v.safeParse(errorSchema, response._data)
    const reason = body.success ? (body.output.error ?? body.output.message) : undefined
    throw new HuggingFaceAPIError(
      reason ?? `Hugging Face answered HTTP ${response.status}`,
      response.status
    )
  }

  async function listNamespace(namespace: string): Promise<InferenceEndpoint[]> {
    const url = joinURL(ENDPOINTS_API_URL, 'v2/endpoint', encodeURIComponent(namespace))
    const { items } = v.parse(listSchema, await request(url))
    return items.map((item) => toEndpoint(namespace, item))
  }

  async function get(ref: EndpointRef): Promise<InferenceEndpoint> {
    const { namespace, path } = endpointPath(ref)
    const raw = await request(joinURL(ENDPOINTS_API_URL, path))
    return toEndpoint(namespace, v.parse(endpointSchema, raw))
  }

  return {
    async list() {
      const account = v.parse(whoamiSchema, await request(joinURL(HUB_URL, 'api/whoami-v2')))
      const namespaces = [account.name, ...account.orgs.map((org) => org.name)]
      const results = await Promise.allSettled(namespaces.map(listNamespace))
      // A token may reach the account but not an organization; only the account must answer.
      const [own] = results
      if (own.status === 'rejected') throw own.reason
      return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
    },
    get,
    async servedModel(url) {
      const models = await request(joinURL(url, 'v1/models')).catch(() => null)
      const parsed = v.safeParse(modelsSchema, models)
      return parsed.success ? (parsed.output.data[0]?.id ?? null) : null
    },
    async act(ref, action) {
      const { path } = endpointPath(ref)
      await request(joinURL(ENDPOINTS_API_URL, path, action), 'POST')
      return get(ref)
    }
  }
}
