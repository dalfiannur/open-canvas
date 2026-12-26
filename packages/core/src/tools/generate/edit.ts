import * as v from 'valibot'

import { imageMimeType, imageSize } from '@open-pencil/scene-graph/images'
import { errorMessage } from '@open-pencil/std/errors'

import { getNodeEditCapability, ReadOnlyLibraryDefinitionError } from '#core/editor/capabilities'
import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { storeImage } from '#core/figma-api/images'
import type { FigmaPaint } from '#core/figma-api/paints'
import { defineTool, SLOW_TOOL_DEADLINE_MS } from '#core/tools/schema'

import { closestAspectRatio } from './aspect'
import { drawImage } from './draw'
import {
  currentImageGenerator,
  generationUnavailable,
  MAX_GENERATION_PROMPT_LENGTH,
  MAX_IMAGE_REFERENCES
} from './providers'
import { exportReference } from './references'

/** What of a layer's own image goes to the provider as it is; a larger one goes as a render. */
const MAX_SOURCE_BYTES = 4 * 1024 * 1024
const SOURCE_TYPES: ReadonlySet<string> = new Set(['image/png', 'image/jpeg', 'image/webp'])

const CHANGED = "The layer's image changed while the edit was drawn, so it was left as it is."

/** The paints of a layer's fills, none for the mixed fills of a text range. */
function paintsOf(fills: readonly FigmaPaint[] | symbol): readonly FigmaPaint[] {
  return typeof fills === 'symbol' ? [] : fills
}

/** The layer's image fill and what it holds, or why the layer has none to edit. */
function sourceImage(figma: FigmaAPI, id: string) {
  const node = figma.getNodeById(id)
  if (!node) return { error: `Layer "${id}" not found` }
  const fill = paintsOf(node.fills).find(
    (paint) => paint.type === 'IMAGE' && paint.visible !== false && paint.imageHash
  )
  const hash = fill?.type === 'IMAGE' ? fill.imageHash : null
  if (!hash) return { error: `"${node.name}" has no image fill to edit` }
  const bytes = graphOf(figma).images.get(hash)
  if (!bytes) return { error: `The image of "${node.name}" is not in the document` }
  // A library's own layer refuses the fill, so it is refused before anything is generated.
  const capability = getNodeEditCapability(graphOf(figma), id)
  if (!capability.editable) {
    return {
      error: new ReadOnlyLibraryDefinitionError(capability.libraryId, capability.assetKey).message
    }
  }
  return { hash, bytes }
}

export const editImage = defineTool({
  name: 'edit_image',
  description:
    "Change the image filling a layer by describing the change, such as another time of day, a different style, or an object removed or added, and replace it with the result in place, keeping the layer's other fills. Duplicate the layer first to keep the original. " +
    'Each edit costs money and takes several seconds, so edit only what the user asked to change, and put the whole change in one prompt. ' +
    'Describe the change in English and what must stay the same. Layers in reference_ids add looks or subjects to follow. ' +
    'It needs an image provider that takes references, and a layer with an image fill.',
  execution: { kind: 'async', mutation: 'document', deadline: SLOW_TOOL_DEADLINE_MS },
  // A page's WebMCP gets document tools only; an edit spends the person's money.
  exposure: { webmcp: false },
  capabilities: ['document:write', 'network:access'],
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('The layer whose image fill is edited')),
    prompt: v.pipe(
      v.string(),
      v.regex(/\S/, 'The prompt is empty'),
      v.maxLength(MAX_GENERATION_PROMPT_LENGTH),
      v.description(`The change to make, up to ${MAX_GENERATION_PROMPT_LENGTH} characters`)
    ),
    reference_ids: v.optional(
      v.pipe(
        v.array(v.string()),
        v.maxLength(MAX_IMAGE_REFERENCES - 1),
        v.description(
          `Up to ${MAX_IMAGE_REFERENCES - 1} more layers the edit should follow, where the provider takes them`
        )
      )
    )
  }),
  execute: async (figma, { id, prompt, reference_ids: referenceIds = [] }) => {
    const generator = currentImageGenerator()
    if (!generator) return generationUnavailable('images')
    const source = sourceImage(figma, id)
    if ('error' in source) return source
    // The edit is drawn in the ratio the image has.
    const size = imageSize(source.bytes)
    const aspectRatio = size && closestAspectRatio(size.width, size.height, generator.aspectRatios)
    if (!aspectRatio) return generationUnavailable('images')
    const maxReferences = generator.maxReferences ?? 0
    if (maxReferences === 0) {
      return { error: "The Design model's image provider cannot edit images from a source." }
    }
    if (referenceIds.length + 1 > maxReferences) {
      return {
        error: `The Design model's image provider takes at most ${maxReferences} images in an edit, the layer's own among them.`
      }
    }
    let original: Uint8Array
    if (SOURCE_TYPES.has(imageMimeType(source.bytes)) && source.bytes.length <= MAX_SOURCE_BYTES) {
      original = source.bytes
    } else {
      try {
        original = await graphOf(figma).waitOutsideEdit(exportReference(figma, id))
      } catch (error) {
        return { error: errorMessage(error) }
      }
    }

    const drawn = await drawImage(figma, generator, {
      prompt: prompt.trim(),
      aspectRatio,
      referenceIds,
      leading: [original]
    })
    if ('error' in drawn) return drawn
    // Someone else may have removed or changed the image while the edit was drawn.
    const node = figma.getNodeById(id)
    const fills = node ? [...paintsOf(node.fills)] : []
    const edited = fills.find((paint) => paint.type === 'IMAGE' && paint.imageHash === source.hash)
    if (!node || edited?.type !== 'IMAGE') return { error: CHANGED }
    const index = fills.indexOf(edited)
    try {
      const imageHash = storeImage(graphOf(figma), drawn.bytes)
      // A crop is framed in the old image's own space, so the edit takes the cover framing.
      fills[index] =
        edited.scaleMode === 'CROP'
          ? {
              type: 'IMAGE',
              imageHash,
              scaleMode: 'FILL',
              visible: edited.visible,
              opacity: edited.opacity
            }
          : { ...edited, imageHash }
      node.fills = fills
    } catch (error) {
      return { error: errorMessage(error) }
    }
    return { id, aspectRatio }
  }
})
