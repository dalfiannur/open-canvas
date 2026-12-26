import * as v from 'valibot'

import { errorMessage } from '@open-pencil/std/errors'

import { graphOf } from '#core/figma-api/graph'
import { storeImage } from '#core/figma-api/images'
import { imageTarget } from '#core/tools/image-target'
import { defineTool, SLOW_TOOL_DEADLINE_MS } from '#core/tools/schema'

import { closestAspectRatio } from './aspect'
import { drawImage } from './draw'
import {
  currentImageGenerator,
  GenerationRefusedError,
  generationUnavailable,
  MAX_GENERATION_PROMPT_LENGTH,
  MAX_IMAGE_REFERENCES
} from './providers'

export const generateImage = defineTool({
  name: 'generate_image',
  description:
    'Generate an image from a prompt and fill a leaf image placeholder or closed area geometry ' +
    "with it, cropped to cover. It is drawn in the aspect ratio closest to the layer's. Each " +
    'image costs money and takes several seconds, so generate only what stock photos cannot ' +
    'provide, such as an illustration or a specific scene. Describe the subject, style, ' +
    'composition, and colors in English. Layers in reference_ids steer the look where the ' +
    'provider takes references. Text, open lines, and containers with children are rejected.',
  execution: { kind: 'async', mutation: 'document', deadline: SLOW_TOOL_DEADLINE_MS },
  // A page's WebMCP gets document tools only; a generation spends the person's money.
  exposure: { webmcp: false },
  capabilities: ['document:write', 'network:access'],
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('The layer the image fills')),
    prompt: v.pipe(
      v.string(),
      v.regex(/\S/, 'The prompt is empty'),
      v.maxLength(MAX_GENERATION_PROMPT_LENGTH),
      v.description(`What to draw, up to ${MAX_GENERATION_PROMPT_LENGTH} characters`)
    ),
    reference_ids: v.optional(
      v.pipe(
        v.array(v.string()),
        v.maxLength(MAX_IMAGE_REFERENCES),
        v.description(
          `Up to ${MAX_IMAGE_REFERENCES} layers whose look the image should follow, where the ` +
            'provider takes references'
        )
      )
    )
  }),
  execute: async (figma, { id, prompt, reference_ids: referenceIds = [] }) => {
    const generator = currentImageGenerator()
    if (!generator) return generationUnavailable('images')
    const target = imageTarget(figma, id)
    if ('failed' in target) return { error: target.failed.error }
    const aspectRatio = closestAspectRatio(
      target.node.width,
      target.node.height,
      generator.aspectRatios
    )
    if (!aspectRatio) return generationUnavailable('images')
    const maxReferences = generator.maxReferences ?? 0
    if (referenceIds.length > maxReferences) {
      return {
        error:
          maxReferences === 0
            ? "The Design model's image provider takes no references; describe the look instead."
            : `The Design model's image provider takes at most ${maxReferences} reference layers.`
      }
    }

    const drawn = await drawImage(figma, generator, {
      prompt: prompt.trim(),
      aspectRatio,
      referenceIds
    })
    if ('error' in drawn) return drawn
    const { bytes } = drawn
    // Someone else may have removed or changed the layer while the image was drawn.
    const filled = imageTarget(figma, id)
    if ('failed' in filled) return { error: filled.failed.error }
    try {
      filled.node.fills = [
        { type: 'IMAGE', imageHash: storeImage(graphOf(figma), bytes), scaleMode: 'FILL' }
      ]
    } catch (error) {
      return { error: errorMessage(error) }
    }
    return { id, aspectRatio }
  }
})

/**
 * One image for a `width` × `height` layer, drawn in the aspect ratio closest to its own by
 * whatever `generate_image` sends prompts to, for what asks outside a tool call, such as the image
 * fill's own button. Throws `GenerationRefusedError` with the reason to show when nothing
 * generates images, or the provider refuses; any other failure is the provider's.
 */
export async function generateImageForSize(request: {
  prompt: string
  width: number
  height: number
}): Promise<Uint8Array> {
  const generator = currentImageGenerator()
  const aspectRatio =
    generator && closestAspectRatio(request.width, request.height, generator.aspectRatios)
  if (!generator || !aspectRatio) {
    throw new GenerationRefusedError(
      "Generating images is not set up for the Design model's provider."
    )
  }
  return generator.generate({ prompt: request.prompt.trim(), aspectRatio })
}
