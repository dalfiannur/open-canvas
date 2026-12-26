import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import {
  GenerationRefusedError,
  setImageGenerator,
  type ImageGenerationRequest
} from '@open-pencil/core/tools'
import { expectDefined } from '@open-pencil/test-support/assert'

import { imageGenerationAvailable } from '@/app/ai/generation/state'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import { settingsDialogOpen, settingsDialogSection } from '@/app/settings/dialog'

import { mountDesignChrome } from '#tests/helpers/components/design-panel'
import { installPNGDecoder, PNG } from '#tests/helpers/components/images'
import { openPopup, pressMouse, typeIntoInput } from '#tests/helpers/components/interact'
import { until } from '#tests/helpers/components/libraries'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import {
  installStorage,
  resetSettingsState,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'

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
  store = createEditorStore()
  panel = await mountDesignChrome(store)
  layerId = store.createShape('RECTANGLE', 120, 120, 160, 120)
  store.select([layerId])
  await panel.settle()
})
afterEach(() => {
  panel.unmount()
  setImageGenerator(null)
  imageGenerationAvailable.value = false
  resetSettingsState()
})

function imageFill() {
  return store.graph.getNode(layerId)?.fills.find((fill) => fill.type === 'IMAGE')
}

/** Offers `generate` as what the Design model's provider draws with. */
function offerGenerator(generate: (request: ImageGenerationRequest) => Promise<Uint8Array>) {
  setImageGenerator({ aspectRatios: ['1:1', '4:3', '16:9'], generate })
  imageGenerationAvailable.value = true
}

/** Opens the layer's fill as an image and its Generate image prompt. */
async function openGenerate() {
  await openPopup(panel, testId('fill-picker-swatch'))
  pressMouse(testId('fill-picker-tab-image'))
  await panel.settle()
  pressMouse(testId('fill-picker-generate-image'))
  await panel.settle()
}

function submitPrompt(text: string) {
  typeIntoInput(testId('fill-picker-generate-prompt') as HTMLTextAreaElement, text)
}

test('a prompt fills the layer with an image drawn in the ratio nearest the layer', async () => {
  const asked: ImageGenerationRequest[] = []
  offerGenerator(async (request) => {
    asked.push(request)
    return PNG
  })
  await openGenerate()
  submitPrompt('  a paper crane  ')
  await panel.settle()
  pressMouse(testId('fill-picker-generate-submit'))
  await until(panel, () => Boolean(imageFill()?.imageHash), 'the generated image fill')
  expect(asked).toEqual([{ prompt: 'a paper crane', aspectRatio: '4:3' }])
  // The prompt closes once its image is in place.
  expect(document.querySelector('[data-test-id="fill-picker-generate-form"]')).toBeNull()
})

test('a refused prompt leaves the layer and the prompt as they were', async () => {
  let calls = 0
  offerGenerator(async () => {
    calls++
    throw new GenerationRefusedError('The prompt was blocked.')
  })
  await openGenerate()
  submitPrompt('something blocked')
  await panel.settle()
  pressMouse(testId('fill-picker-generate-submit'))
  await until(panel, () => calls === 1, 'the request')
  await panel.settle()
  expect(imageFill()?.imageHash).toBeFalsy()
  expect((testId('fill-picker-generate-prompt') as HTMLTextAreaElement).value).toBe(
    'something blocked'
  )
})

test('without an image provider the prompt gives way to a way into AI settings', async () => {
  await openGenerate()
  expect(document.querySelector('[data-test-id="fill-picker-generate-form"]')).toBeNull()
  const setup = testId('fill-picker-generate-setup')
  pressMouse(expectDefined(setup.querySelector('button'), 'Open Settings'))
  await until(panel, () => settingsDialogOpen.value, 'Settings to open')
  expect(settingsDialogSection.value).toBe('ai')
})
