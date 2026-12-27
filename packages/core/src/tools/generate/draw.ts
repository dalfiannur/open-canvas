import { errorMessage } from '@open-pencil/std/errors'

import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { SLOW_TOOL_DEADLINE_MS, type ToolDef } from '#core/tools/schema'

import {
  currentImageGenerator,
  generationFailure,
  type AspectRatio,
  type ImageGenerator
} from './providers'
import { exportReference } from './references'

/** What both image tools declare: a slow call to a paid service that writes the document. */
export const IMAGE_TOOL_METADATA = {
  execution: { kind: 'async', mutation: 'document', deadline: SLOW_TOOL_DEADLINE_MS },
  // A page's WebMCP gets document tools only; a drawing spends the person's money.
  exposure: { webmcp: false },
  capabilities: ['document:write', 'network:access']
} satisfies Pick<ToolDef, 'execution' | 'exposure' | 'capabilities'>

/**
 * Draws one image with `generator` for a tool: the layers in `referenceIds` are exported as PNGs
 * and follow the `leading` references, which the tool already holds. Returns the image's bytes,
 * or what to tell the model when a reference cannot be exported, the provider changed while they
 * were exported, or the provider failed.
 */
export async function drawImage(
  figma: FigmaAPI,
  generator: ImageGenerator,
  request: {
    prompt: string
    aspectRatio: AspectRatio
    referenceIds: readonly string[]
    leading?: readonly Uint8Array[]
  }
): Promise<{ bytes: Uint8Array } | { error: string }> {
  let exported: Uint8Array[]
  try {
    exported = await graphOf(figma).waitOutsideEdit(
      Promise.all(request.referenceIds.map((reference) => exportReference(figma, reference)))
    )
  } catch (error) {
    return { error: errorMessage(error) }
  }
  // Exporting the references took time, and the Design model may have moved to another
  // provider meanwhile: the call goes to the provider in place now, or not at all, as nothing is
  // charged to the one it started with.
  if (currentImageGenerator() !== generator) {
    return {
      error:
        "The Design model's image provider changed while the references were exported, so no " +
        'image was generated. Call again.'
    }
  }
  const references = [...(request.leading ?? []), ...exported]
  try {
    const bytes = await graphOf(figma).waitOutsideEdit(
      generator.generate({
        prompt: request.prompt,
        aspectRatio: request.aspectRatio,
        ...(references.length > 0 && { references })
      })
    )
    return { bytes }
  } catch (error) {
    return generationFailure(error, 'image')
  }
}
