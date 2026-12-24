import { afterEach, describe, expect, test } from 'bun:test'

import { getTool, setupToolTest } from '#core-tests/helpers/tools'
import { toUint8Array } from 'js-base64'

import {
  generateImageForSize,
  GenerationRefusedError,
  setImageGenerator,
  type ImageGenerationRequest
} from '@open-pencil/core/tools'

import { graphOf } from '#core/figma-api/graph'
import { storeImage } from '#core/figma-api/images'

/** A 1×1 PNG. */
const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
)

function setup() {
  const { figma } = setupToolTest()
  const placeholder = figma.createRectangle()
  placeholder.resize(320, 180)
  return {
    figma,
    placeholder,
    generate: (args: Record<string, unknown>) => getTool('generate_image').execute(figma, args)
  }
}

afterEach(() => setImageGenerator(null))

describe('generate_image tool', () => {
  test("fills the layer with an image drawn in the ratio nearest the layer's", async () => {
    const { placeholder, generate } = setup()
    const asked: unknown[] = []
    setImageGenerator({
      aspectRatios: ['1:1', '4:3', '16:9'],
      async generate(request) {
        asked.push(request)
        return PNG
      }
    })
    expect(await generate({ id: placeholder.id, prompt: ' a paper crane ' })).toEqual({
      id: placeholder.id,
      aspectRatio: '16:9'
    })
    expect(asked).toEqual([{ prompt: 'a paper crane', aspectRatio: '16:9' }])
    expect(placeholder.fills).toEqual([
      expect.objectContaining({ type: 'IMAGE', scaleMode: 'FILL', imageHash: expect.any(String) })
    ])
  })

  test('refuses a layer an image cannot fill before generating', async () => {
    const { figma, generate } = setup()
    let generated = 0
    setImageGenerator({
      aspectRatios: ['1:1'],
      async generate() {
        generated += 1
        return PNG
      }
    })
    const text = figma.createText()
    expect(await generate({ id: text.id, prompt: 'a crane' })).toEqual({
      error: expect.stringContaining('is not a suitable image target')
    })
    expect(await generate({ id: '0:404', prompt: 'a crane' })).toEqual({ error: 'Not found' })
    expect(generated).toBe(0)
  })

  test("refuses a library's own layer before generating", async () => {
    const { figma, placeholder, generate } = setup()
    let generated = 0
    setImageGenerator({
      aspectRatios: ['1:1'],
      async generate() {
        generated += 1
        return PNG
      }
    })
    graphOf(figma).updateNode(placeholder.id, {
      librarySource: {
        identity: { libraryId: 'design-system', assetKey: 'hero', revisionId: 'r1' },
        sourceNodeId: 'source',
        readOnly: true
      }
    })
    expect(await generate({ id: placeholder.id, prompt: 'a crane' })).toEqual({
      error: expect.stringContaining('belongs to library design-system')
    })
    expect(generated).toBe(0)
  })

  test('fills nothing when the layer is gone by the time the image arrives', async () => {
    const { placeholder, generate } = setup()
    setImageGenerator({
      aspectRatios: ['1:1'],
      async generate() {
        placeholder.remove()
        return PNG
      }
    })
    expect(await generate({ id: placeholder.id, prompt: 'a crane' })).toEqual({
      error: 'Not found'
    })
  })

  test("passes a provider's refusal on, and hides any other failure's details", async () => {
    const { placeholder, generate } = setup()
    const fills = placeholder.fills
    setImageGenerator({
      aspectRatios: ['1:1'],
      async generate() {
        throw new GenerationRefusedError('The workspace is out of Open Canvas credits.')
      }
    })
    expect(await generate({ id: placeholder.id, prompt: 'a crane' })).toEqual({
      error: 'The workspace is out of Open Canvas credits.'
    })
    setImageGenerator({
      aspectRatios: ['1:1'],
      async generate() {
        throw new Error('socket hang up')
      }
    })
    expect(await generate({ id: placeholder.id, prompt: 'a crane' })).toEqual({
      error: 'The image could not be generated.'
    })
    expect(placeholder.fills).toEqual(fills)
  })

  test('tells the model what to use instead when nothing generates images', async () => {
    const { placeholder, generate } = setup()
    expect(await generate({ id: placeholder.id, prompt: 'a crane' })).toEqual({
      error: expect.stringContaining('stock photos')
    })
  })

  test('sends reference layers as PNGs no larger than 768 px', async () => {
    const { figma, placeholder, generate } = setup()
    const reference = figma.createRectangle()
    reference.resize(1536, 400)
    const scales: unknown[] = []
    figma.exportImage = async (ids, options) => {
      scales.push([ids, options.scale])
      return PNG
    }
    const asked: unknown[] = []
    setImageGenerator({
      aspectRatios: ['16:9'],
      maxReferences: 2,
      async generate(request) {
        asked.push(request)
        return PNG
      }
    })
    expect(
      await generate({ id: placeholder.id, prompt: 'a crane', reference_ids: [reference.id] })
    ).toEqual({ id: placeholder.id, aspectRatio: '16:9' })
    expect(scales).toEqual([[[reference.id], 0.5]])
    expect(asked).toEqual([{ prompt: 'a crane', aspectRatio: '16:9', references: [PNG] }])
  })

  test('refuses references the generator does not take, or cannot export, before generating', async () => {
    const { figma, placeholder, generate } = setup()
    const reference = figma.createRectangle()
    figma.exportImage = async () => PNG
    let generated = 0
    const generator = (maxReferences?: number) => ({
      aspectRatios: ['1:1' as const],
      maxReferences,
      async generate() {
        generated += 1
        return PNG
      }
    })
    setImageGenerator(generator())
    expect(
      await generate({ id: placeholder.id, prompt: 'a crane', reference_ids: [reference.id] })
    ).toEqual({ error: expect.stringContaining('takes no references') })
    setImageGenerator(generator(1))
    expect(
      await generate({
        id: placeholder.id,
        prompt: 'a crane',
        reference_ids: [reference.id, reference.id]
      })
    ).toEqual({ error: expect.stringContaining('at most 1 reference layers') })
    expect(
      await generate({ id: placeholder.id, prompt: 'a crane', reference_ids: ['0:404'] })
    ).toEqual({ error: 'Reference "0:404" not found' })
    expect(generated).toBe(0)
  })

  test('generates nothing when the image provider changes while the references are exported', async () => {
    const { figma, placeholder, generate } = setup()
    const reference = figma.createRectangle()
    const fills = placeholder.fills
    const generated: string[] = []
    const generatorOf = (provider: string) => ({
      aspectRatios: ['16:9' as const],
      maxReferences: 1,
      async generate() {
        generated.push(provider)
        return PNG
      }
    })
    setImageGenerator(generatorOf('the provider the call started with'))
    figma.exportImage = async () => {
      // The Design model moves to another provider while the reference is exported.
      setImageGenerator(generatorOf('the provider in place now'))
      return PNG
    }

    expect(
      await generate({ id: placeholder.id, prompt: 'a crane', reference_ids: [reference.id] })
    ).toEqual({ error: expect.stringContaining('changed') })
    expect(generated).toEqual([])
    expect(placeholder.fills).toEqual(fills)

    // The next call goes to the provider in place now.
    figma.exportImage = async () => PNG
    expect(
      await generate({ id: placeholder.id, prompt: 'a crane', reference_ids: [reference.id] })
    ).toEqual({ id: placeholder.id, aspectRatio: '16:9' })
    expect(generated).toEqual(['the provider in place now'])
  })

  test('refuses an empty prompt before generating', () => {
    const { placeholder, generate } = setup()
    expect(() => generate({ id: placeholder.id, prompt: '   ' })).toThrow()
  })
})

describe('generateImageForSize', () => {
  test('draws in the ratio nearest the size, with the prompt trimmed', async () => {
    const asked: unknown[] = []
    setImageGenerator({
      aspectRatios: ['1:1', '4:3', '16:9'],
      async generate(request) {
        asked.push(request)
        return PNG
      }
    })
    expect(await generateImageForSize({ prompt: ' a crane ', width: 90, height: 160 })).toBe(PNG)
    expect(asked).toEqual([{ prompt: 'a crane', aspectRatio: '1:1' }])
  })

  test('refuses with a reason to show when nothing generates images', async () => {
    const failure = await generateImageForSize({ prompt: 'a crane', width: 10, height: 10 }).catch(
      (error: unknown) => error
    )
    expect(failure).toBeInstanceOf(GenerationRefusedError)
  })
})

describe('edit_image tool', () => {
  /** A layer holding `PNG` as its image fill, beside the tool. */
  function setupEdit() {
    const { figma, placeholder } = setup()
    const hash = storeImage(graphOf(figma), PNG)
    placeholder.fills = [{ type: 'IMAGE', imageHash: hash, scaleMode: 'FIT', opacity: 0.5 }]
    return {
      figma,
      placeholder,
      hash,
      edit: (args: Record<string, unknown>) => getTool('edit_image').execute(figma, args)
    }
  }
  const EDITED = toUint8Array(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  )

  test("sends the layer's own image first, and swaps it in place keeping the fill's settings", async () => {
    const { figma, placeholder, hash, edit } = setupEdit()
    const asked: ImageGenerationRequest[] = []
    setImageGenerator({
      aspectRatios: ['1:1', '4:3'],
      maxReferences: 5,
      async generate(request) {
        asked.push(request)
        return EDITED
      }
    })
    expect(await edit({ id: placeholder.id, prompt: ' at night ' })).toEqual({
      id: placeholder.id,
      aspectRatio: '1:1'
    })
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ prompt: 'at night', aspectRatio: '1:1' })
    expect(asked[0]?.references).toEqual([PNG])
    const [fill] = graphOf(figma).getNode(placeholder.id)?.fills ?? []
    expect(fill).toMatchObject({ type: 'IMAGE', imageScaleMode: 'FIT', opacity: 0.5 })
    expect(fill?.imageHash).not.toBe(hash)
  })

  test('refuses a layer without an image fill before generating', async () => {
    const { figma } = setup()
    const plain = figma.createRectangle()
    let calls = 0
    setImageGenerator({
      aspectRatios: ['1:1'],
      maxReferences: 5,
      async generate() {
        calls++
        return EDITED
      }
    })
    const result = await getTool('edit_image').execute(figma, { id: plain.id, prompt: 'x' })
    expect(result).toEqual({ error: expect.stringContaining('has no image fill') })
    expect(calls).toBe(0)
  })

  test('refuses a provider that takes no references, or too many for its limit', async () => {
    const { placeholder, edit } = setupEdit()
    setImageGenerator({ aspectRatios: ['1:1'], generate: async () => EDITED })
    expect(await edit({ id: placeholder.id, prompt: 'x' })).toEqual({
      error: expect.stringContaining('cannot edit images')
    })
    setImageGenerator({ aspectRatios: ['1:1'], maxReferences: 1, generate: async () => EDITED })
    expect(
      await edit({ id: placeholder.id, prompt: 'x', reference_ids: [placeholder.id] })
    ).toEqual({ error: expect.stringContaining('at most 1 images') })
  })

  test('leaves the layer alone when its image changed while the edit was drawn', async () => {
    const { figma, placeholder, edit } = setupEdit()
    setImageGenerator({
      aspectRatios: ['1:1'],
      maxReferences: 5,
      async generate() {
        placeholder.fills = [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }]
        return EDITED
      }
    })
    expect(await edit({ id: placeholder.id, prompt: 'x' })).toEqual({
      error: expect.stringContaining('changed while the edit was drawn')
    })
    expect(graphOf(figma).getNode(placeholder.id)?.fills[0]?.type).toBe('SOLID')
  })

  test("passes a provider's refusal on", async () => {
    const { placeholder, edit } = setupEdit()
    setImageGenerator({
      aspectRatios: ['1:1'],
      maxReferences: 5,
      async generate() {
        throw new GenerationRefusedError('Blocked.')
      }
    })
    expect(await edit({ id: placeholder.id, prompt: 'x' })).toEqual({ error: 'Blocked.' })
  })
})
