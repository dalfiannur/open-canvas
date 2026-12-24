import { tryOnScopeDispose, useIntervalFn } from '@vueuse/core'
import { computed, ref, watch, type Ref } from 'vue'

import { errorMessage } from '@open-pencil/std/errors'
import { SECOND_MS } from '@open-pencil/std/timing'

import {
  findCredentialConnectionForDraft,
  resolveModelConnectionAPIKey,
  type AIModelProfileDraft
} from '@/app/ai/models'
import {
  createInferenceEndpointsClient,
  type EndpointAction,
  type EndpointRef,
  type EndpointState,
  type InferenceEndpoint,
  type InferenceEndpointsClient
} from '@/app/ai/providers/huggingface/api'
import { isTauri } from '@/app/tauri/env'
import { tauriFetch } from '@/app/tauri/http'

const POLL_MS = 5 * SECOND_MS
const IMAGE_TASK = 'text-to-image'
/** Tasks whose engines answer Chat Completions; `custom` and unset ones may. */
const CHAT_TASKS: Partial<Record<string, true>> = {
  'text-generation': true,
  'image-text-to-text': true,
  conversational: true,
  custom: true,
  '': true
}
const CHANGING_STATES: Partial<Record<EndpointState, true>> = {
  pending: true,
  initializing: true,
  updating: true
}

export type EndpointListStatus = 'missing-token' | 'idle' | 'loading' | 'ready' | 'failed'

export interface HuggingFaceEndpointsOptions {
  draft: AIModelProfileDraft
  keyInput: Readonly<Ref<string>>
  keyCleared: Readonly<Ref<boolean>>
  defaultName: Readonly<Ref<string>>
  createClient?: (token: string) => InferenceEndpointsClient
}

function appClient(token: string): InferenceEndpointsClient {
  return createInferenceEndpointsClient(token, isTauri() ? tauriFetch : undefined)
}

/** The account's Inference Endpoints as the profile editor lists, picks, and wakes them. */
export function useHuggingFaceEndpoints({
  draft,
  keyInput,
  keyCleared,
  defaultName,
  createClient = appClient
}: HuggingFaceEndpointsOptions) {
  const active = computed(() => draft.providerID === 'huggingface-endpoints')
  const endpoints = ref<InferenceEndpoint[]>([])
  const status = ref<EndpointListStatus>('idle')
  const failure = ref('')
  const acting = ref(false)
  /** Endpoints asked to start, whose reported state stays as it was for a moment. */
  const waking = ref<EndpointRef | null>(null)

  const chatEndpoints = computed(() =>
    endpoints.value.filter((item) => CHAT_TASKS[item.task] === true)
  )
  const imageEndpoints = computed(() => endpoints.value.filter((item) => item.task === IMAGE_TASK))
  const find = (target: string | undefined) =>
    endpoints.value.find((item) => item.ref === target) ?? null
  const selected = computed(() => find(draft.huggingFaceEndpoint))
  const selectedImage = computed(() => find(draft.huggingFaceImageEndpoint))

  let version = 0
  tryOnScopeDispose(() => version++)

  async function token(): Promise<string> {
    const typed = keyInput.value.trim()
    if (typed || keyCleared.value) return typed
    const connection = findCredentialConnectionForDraft(draft)
    return connection ? ((await resolveModelConnectionAPIKey(connection.id)) ?? '') : ''
  }

  async function client(): Promise<InferenceEndpointsClient | null> {
    const value = await token()
    return value ? createClient(value) : null
  }

  function replace(updated: InferenceEndpoint): void {
    endpoints.value = endpoints.value.map((item) => (item.ref === updated.ref ? updated : item))
    if (updated.state === 'running' && waking.value === updated.ref) waking.value = null
  }

  async function load(): Promise<void> {
    const request = ++version
    status.value = 'loading'
    failure.value = ''
    try {
      const api = await client()
      if (request !== version) return
      if (!api) {
        endpoints.value = []
        status.value = 'missing-token'
        return
      }
      const listed = await api.list()
      if (request !== version) return
      endpoints.value = listed
      status.value = 'ready'
      void readServedModel()
    } catch (error) {
      if (request !== version) return
      endpoints.value = []
      failure.value = errorMessage(error)
      status.value = 'failed'
    }
  }

  /** Puts the name a running endpoint answers to in the profile, over its repository. */
  async function readServedModel(): Promise<void> {
    const endpoint = selected.value
    if (endpoint?.state !== 'running') return
    const model = await (await client())?.servedModel(endpoint.url)
    if (model && draft.huggingFaceEndpoint === endpoint.ref) draft.customModelID = model
  }

  function select(target: EndpointRef): void {
    const endpoint = find(target)
    if (!endpoint) return
    draft.huggingFaceEndpoint = endpoint.ref
    draft.customBaseURL = endpoint.url
    draft.customModelID = endpoint.repository
    if (!draft.name.trim()) draft.name = endpoint.repository || defaultName.value
    draft.capabilities = endpoint.task === 'image-text-to-text' ? ['tools', 'vision'] : ['tools']
    void readServedModel()
  }

  function selectImage(target: EndpointRef): void {
    draft.huggingFaceImageEndpoint = target || undefined
  }

  async function act(target: EndpointRef, action: EndpointAction): Promise<void> {
    if (acting.value) return
    acting.value = true
    failure.value = ''
    try {
      const api = await client()
      if (!api) return
      waking.value = action === 'resume' ? target : null
      replace(await api.act(target, action))
    } catch (error) {
      waking.value = null
      failure.value = errorMessage(error)
    } finally {
      acting.value = false
    }
  }

  const unsettled = computed(() =>
    [selected.value, selectedImage.value].filter(
      (item): item is InferenceEndpoint =>
        item !== null && (CHANGING_STATES[item.state] === true || waking.value === item.ref)
    )
  )

  async function refreshUnsettled(): Promise<void> {
    const api = await client()
    if (!api) return
    for (const item of unsettled.value) {
      const updated = await api.get(item.ref).catch(() => null)
      if (!updated) continue
      replace(updated)
      if (updated.state === 'running') void readServedModel()
    }
  }

  const poll = useIntervalFn(() => void refreshUnsettled(), POLL_MS, { immediate: false })
  watch(
    () => unsettled.value.length > 0,
    (waiting) => (waiting ? poll.resume() : poll.pause())
  )

  // A token typed in replaces the list once the person leaves the field, through `load`.
  watch(
    active,
    (shown) => {
      if (shown) void load()
      else version++
    },
    { immediate: true }
  )

  return {
    endpoints,
    chatEndpoints,
    imageEndpoints,
    selected,
    selectedImage,
    status,
    failure,
    acting,
    waking,
    load,
    select,
    selectImage,
    act
  }
}
