import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'
import { fetchStub } from '@open-pencil/test-support/fetch'
import { repoPath } from '@open-pencil/test-support/paths'

import type { EditorStore } from '@/app/editor/session'
import {
  canVectorizeImageNode,
  setVectorizeCredential,
  vectorizeImageNode,
  vectorizeProviderID
} from '@/app/editor/vectorize'
import { settingsDialogOpen, settingsDialogSection } from '@/app/settings/dialog'
import { toast } from '@/app/shell/ui'

import { chatStoreWithCanvas } from '#tests/helpers/components/chat-panel'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'
import { clearToasts } from '#tests/helpers/toasts'

const SVG = await Bun.file(repoPath('tests/fixtures/vectorize/euro_shield.recraft.svg')).text()
const PNG = new Uint8Array(
  await Bun.file(repoPath('tests/fixtures/vectorize/euro_shield.png')).arrayBuffer()
)

beforeAll(installDom)
afterAll(uninstallDom)

let store: EditorStore
beforeEach(async () => {
  store = await chatStoreWithCanvas()
  vectorizeProviderID.value = 'recraft'
})
afterEach(async () => {
  await setVectorizeCredential('recraft', '')
  settingsDialogOpen.value = false
  clearToasts()
})

/** A rectangle filled by the image, selected, as an image on the canvas is. */
function addImage(): string {
  const hash = store.storeImage(PNG)
  const node = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    name: 'Vectorize Target',
    x: 180,
    y: 180,
    width: 120,
    height: 80,
    fills: [
      {
        type: 'IMAGE',
        color: { r: 0, g: 0, b: 0, a: 1 },
        visible: true,
        opacity: 1,
        imageHash: hash,
        imageScaleMode: 'FILL'
      }
    ]
  })
  store.select([node.id])
  return node.id
}

/** Recraft answering with a link to its SVG, and the CDN serving it. */
function recraftAnswering() {
  const requests: { url: string; authorization: string | null }[] = []
  const spy = spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async (input, init) => {
      const url = String(input)
      requests.push({ url, authorization: new Headers(init?.headers).get('authorization') })
      if (url.startsWith('https://external.api.recraft.ai/'))
        return Response.json({ image: { url: 'https://cdn.recraft.ai/mock.svg' } })
      if (url === 'https://cdn.recraft.ai/mock.svg')
        return new Response(SVG, { headers: { 'content-type': 'image/svg+xml' } })
      return new Response(null, { status: 404 })
    })
  )
  return { requests, restore: () => spy.mockRestore() }
}

test('Convert to vector is offered only for a single image layer', () => {
  const id = addImage()
  expect(canVectorizeImageNode(store)).toBe(true)

  const plain = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    x: 400,
    y: 400,
    width: 60,
    height: 60,
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }]
  })
  store.select([plain.id])
  expect(canVectorizeImageNode(store)).toBe(false)

  store.select([id, plain.id])
  expect(canVectorizeImageNode(store)).toBe(false)
})

test('a missing key opens the settings to add it, and leaves the image as it was', async () => {
  const id = addImage()

  await vectorizeImageNode(store, id)

  expect(settingsDialogOpen.value).toBe(true)
  expect(settingsDialogSection.value).toBe('services')
  expect(toast.toasts.value.some((entry) => entry.variant === 'error')).toBe(true)
  expect(store.graph.getNode(id)?.type).toBe('RECTANGLE')
})

test('vectorizing replaces an image with editable vectors and undo restores it', async () => {
  const id = addImage()
  await setVectorizeCredential('recraft', 'test-recraft-key')
  const recraft = recraftAnswering()
  try {
    await vectorizeImageNode(store, id)
  } finally {
    recraft.restore()
  }

  expect(recraft.requests[0]?.authorization).toBe('Bearer test-recraft-key')
  expect(store.graph.getNode(id)).toBeUndefined()
  const [frameId] = store.state.selectedIds
  const frame = expectDefined(store.graph.getNode(expectDefined(frameId)), 'replacement frame')
  expect(frame.type).toBe('FRAME')
  const vectors = frame.childIds.filter((child) => store.graph.getNode(child)?.type === 'VECTOR')
  expect(vectors.length).toBeGreaterThan(1)

  store.undo.undo()
  expect(store.graph.getNode(id)?.type).toBe('RECTANGLE')
  expect(store.graph.getNode(expectDefined(frameId))).toBeUndefined()
})

test('a rejected key is reported and opens the settings', async () => {
  const id = addImage()
  await setVectorizeCredential('recraft', 'bad-key')
  const spy = spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async () => new Response('{"error":"unauthorized"}', { status: 401 }))
  )
  try {
    await vectorizeImageNode(store, id)
  } finally {
    spy.mockRestore()
  }

  expect(settingsDialogOpen.value).toBe(true)
  expect(toast.toasts.value.some((entry) => entry.variant === 'error')).toBe(true)
  expect(store.graph.getNode(id)?.type).toBe('RECTANGLE')
})
