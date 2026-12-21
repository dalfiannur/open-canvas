import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { lastPhotoService } from '@/app/editor/photos/search'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { setPexelsKey, setUnsplashKey } from '@/app/settings/credentials/media'
import { openSettingsDialog } from '@/app/settings/dialog'

import { mountDesignChrome } from '#tests/helpers/components/design-panel'
import { dragEvent, installPNGDecoder, PNG } from '#tests/helpers/components/images'
import {
  chooseOption,
  openPopup,
  pressKey,
  pressMouse,
  typeIntoInput
} from '#tests/helpers/components/interact'
import { until } from '#tests/helpers/components/libraries'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { comboboxNamed, dialogNamed } from '#tests/helpers/components/query'
import {
  closeSettings,
  fieldLabelled,
  findButton,
  installStorage,
  pressButton,
  resetSettingsState,
  stubFetch,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'

/**
 * The searches each service answered, `(picks)` for the photos it lists before a search, and the
 * photos Unsplash was told were used.
 */
const requests = { unsplash: [] as string[], pexels: [] as string[], reported: [] as string[] }

function unsplashPhoto(id: string) {
  const url = `https://images.unsplash.test/${id}.png`
  return {
    id,
    width: 1200,
    height: 800,
    urls: { raw: url, full: url, regular: url, small: url, thumb: url },
    user: { name: 'Ann Lee', links: { html: 'https://unsplash.com/@ann' } },
    links: {
      html: `https://unsplash.com/photos/${id}`,
      download_location: `https://api.unsplash.com/photos/${id}/download`
    }
  }
}

/** Answers the photo services and their image hosts, in place of the network. */
function answer(request: Request): Response {
  const url = new URL(request.url)
  if (url.host === 'api.unsplash.com') {
    if (url.pathname === '/search/photos') {
      requests.unsplash.push(url.searchParams.get('query') ?? '')
      return Response.json({ results: [unsplashPhoto('first'), unsplashPhoto('second')] })
    }
    if (url.pathname === '/photos') {
      requests.unsplash.push('(picks)')
      return Response.json([unsplashPhoto('editorial')])
    }
    requests.reported.push(url.pathname)
    return Response.json({ url: 'https://images.unsplash.test/first.png' })
  }
  if (url.host === 'api.pexels.com') {
    requests.pexels.push(url.searchParams.get('query') ?? '(picks)')
    const src = 'https://images.pexels.test/one.png'
    return Response.json({
      photos: [
        {
          id: 7,
          width: 900,
          height: 600,
          url: 'https://www.pexels.com/photo/7/',
          photographer: 'Jonas Berg',
          photographer_url: 'https://www.pexels.com/@jonas',
          src: { original: src, large2x: src, large: src, medium: src, small: src }
        }
      ]
    })
  }
  if (/^images\.(unsplash|pexels)\.test$/.test(url.host)) {
    return new Response(PNG, { headers: { 'content-type': 'image/png' } })
  }
  return new Response('missing', { status: 404 })
}

let restoreFetch: () => void
let restoreDecoder: () => void
beforeAll(() => {
  installDom()
  installStorage()
  restoreDecoder = installPNGDecoder()
})
afterAll(async () => {
  restoreDecoder()
  uninstallStorage()
  await uninstallDom()
})

let panel: MountedComponent
let store: EditorStore
let layerId: string
beforeEach(async () => {
  requests.unsplash = []
  requests.pexels = []
  requests.reported = []
  restoreFetch = stubFetch(answer).restore
  lastPhotoService.value = 'unsplash'
  await forgetKeys()
  store = createEditorStore()
  panel = await mountDesignChrome(store)
  layerId = store.createShape('RECTANGLE', 120, 120, 160, 120)
  store.select([layerId])
  await panel.settle()
})
afterEach(async () => {
  panel.unmount()
  restoreFetch()
  resetSettingsState()
  await forgetKeys()
})

/** Leaves no photo service with a key: the app keeps them in the page's credential store. */
async function forgetKeys() {
  await setUnsplashKey('')
  await setPexelsKey('')
}

/**
 * The queries in order, a repeat of one left out: opening the picker and a key arriving each ask
 * for the picks, so a second request for them may or may not precede the search.
 */
function distinct(queries: string[]) {
  return queries.filter((query, index) => query !== queries[index - 1])
}

/** The image fill of the layer, or none. */
function imageFill() {
  return store.graph.getNode(layerId)?.fills.find((fill) => fill.type === 'IMAGE')
}

function options(root: ParentNode) {
  return root.querySelectorAll('[role=option]')
}

/** Opens the layer's fill as an image, and its Stock photo picker unless `stockPhoto` is false. */
async function openImageFill(stockPhoto = true) {
  await openPopup(panel, testId('fill-picker-swatch'))
  pressMouse(testId('fill-picker-tab-image'))
  await panel.settle()
  if (!stockPhoto) return
  await openPopup(panel, testId('fill-picker-stock-photo'))
  return expectDefined(dialogNamed('Stock photo'), 'Stock photo dialog')
}

async function search(dialog: HTMLElement, term: string) {
  typeIntoInput(
    expectDefined(
      dialog.querySelector<HTMLInputElement>('input[aria-label="Search photos…"]'),
      'search field'
    ),
    term
  )
  await panel.settle()
}

/**
 * Follows the picker's Open Settings to Settings › Image services, saves `service`'s key there,
 * and comes back to the picker.
 */
async function addKeyInSettings(service: 'Unsplash' | 'Pexels', label: string) {
  const picker = expectDefined(dialogNamed('Stock photo'), 'Stock photo dialog')
  expect(testId('photo-picker-key-needed').textContent).toContain(`Connect ${service}`)
  pressMouse(expectDefined(findButton('Open Settings', picker), 'Open Settings'))
  await until(panel, () => dialogNamed('Stock photo') === undefined, 'the picker to close')
  const media = testId('settings-media-panel')
  pressMouse(expectDefined(findButton(new RegExp(service), media), `${service} row`))
  await panel.settle()
  typeIntoInput(fieldLabelled(label), `${service.toLowerCase()}-key`)
  await pressButton(panel, 'Save')
  await closeSettings(panel)
  return openStockPhoto()
}

/** Opens the Stock photo picker again, over the image fill the layer already has open. */
async function openStockPhoto() {
  await openPopup(panel, testId('fill-picker-swatch'))
  await openPopup(panel, testId('fill-picker-stock-photo'))
  return expectDefined(dialogNamed('Stock photo'), 'Stock photo dialog')
}

test('Stock photo sends a missing key to Settings, then fills the layer with the photo picked', async () => {
  await openImageFill()
  const dialog = await addKeyInSettings('Unsplash', 'Access key')
  // Before a search, Unsplash's editorial feed.
  await until(panel, () => options(dialog).length === 1, 'the editorial feed')

  await search(dialog, 'mountains')
  await until(
    panel,
    () => requests.unsplash.includes('mountains') && options(dialog).length === 2,
    'the search results'
  )
  expect(distinct(requests.unsplash)).toEqual(['(picks)', 'mountains'])
  const first = expectDefined(options(dialog)[0], 'first photo')
  first.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
  await panel.settle()
  expect(dialog.textContent).toContain('Photo by Ann Lee on Unsplash')

  pressMouse(first)
  await until(panel, () => dialogNamed('Stock photo') === undefined, 'the picker to close')
  await until(panel, () => Boolean(imageFill()?.imageHash), 'the image fill')
  // Unsplash's API terms ask to be told of every photo used.
  await until(panel, () => requests.reported.length > 0, 'the use report')
  expect(requests.reported).toEqual(['/photos/first/download'])
})

test('switching to a service without a key asks for that one, and its photo fills the layer', async () => {
  await setUnsplashKey('unsplash-key')
  await openImageFill(false)
  await openPopup(panel, testId('fill-picker-stock-photo'))
  const picker = expectDefined(dialogNamed('Stock photo'), 'Stock photo dialog')
  await chooseOption(panel, comboboxNamed(picker, 'Photo service'), 'Pexels')
  const dialog = await addKeyInSettings('Pexels', 'API key')
  // Before a search, Pexels' curated photos.
  await until(panel, () => options(dialog).length === 1, 'the curated photos')

  await search(dialog, 'forest')
  await until(panel, () => requests.pexels.includes('forest'), 'the search')
  expect(distinct(requests.pexels)).toEqual(['(picks)', 'forest'])
  pressMouse(expectDefined(options(dialog)[0], 'photo'))
  await until(panel, () => Boolean(imageFill()?.imageHash), 'the image fill')
  expect(requests.reported).toEqual([])
})

test('the picker opens on a service with a key when the last one searched has none', async () => {
  await setUnsplashKey('unsplash-key')
  await setPexelsKey('pexels-key')
  lastPhotoService.value = 'pexels'
  const picker = await openImageFill()
  expect(comboboxNamed(expectDefined(picker, 'picker'), 'Photo service').textContent).toContain(
    'Pexels'
  )
  pressKey(document.body, 'Escape')
  await until(panel, () => dialogNamed('Stock photo') === undefined, 'the picker to close')

  // Pexels was searched last; its key goes, Unsplash's stays.
  openSettingsDialog('services')
  await panel.settle()
  const media = testId('settings-media-panel')
  pressMouse(expectDefined(findButton(/Pexels/, media), 'Pexels row'))
  await panel.settle()
  pressMouse(testId('provider-settings-clear-key'))
  await panel.settle()
  await pressButton(panel, 'Save')
  await closeSettings(panel)

  const again = await openStockPhoto()
  expect(comboboxNamed(again, 'Photo service').textContent).toContain('Unsplash')
  await until(panel, () => options(again).length === 1, 'the editorial feed')
})

test('an image dropped on the image well fills the layer, and other files are left alone', async () => {
  await openImageFill(false)
  const well = testId('fill-picker-image-well')

  /** Drags a file of `type` over the well and drops it; whether the well took the drag. */
  function drop(name: string, type: string) {
    const transfer = new DataTransfer()
    transfer.items.add(new window.File([PNG], name, { type }))
    well.dispatchEvent(dragEvent('dragenter', transfer))
    const accepted = !well.dispatchEvent(dragEvent('dragover', transfer))
    well.dispatchEvent(dragEvent('drop', transfer))
    return accepted
  }

  drop('anim.gif', 'image/gif')
  await panel.settle()
  expect(imageFill()?.imageHash).toBeFalsy()
  expect(drop('photo.png', 'image/png')).toBe(true)
  await until(panel, () => Boolean(imageFill()?.imageHash), 'the dropped image')
})
