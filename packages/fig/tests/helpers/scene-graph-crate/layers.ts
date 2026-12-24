import { flatten, LENIENT } from '#fig-tests/helpers/fig-crate'
import { createArchiveDocumentReader } from '#fig/document/read'
import { nodeChangeToProps } from '#fig/node-change/convert'
import { bytesToHex } from '@noble/hashes/utils.js'
import { isEqual } from 'es-toolkit'
import * as v from 'valibot'

import { difference, readWithCrate } from './crate'

/** Each page's layers in depth-first order, with the settings their records give them. */
export const crateLayersSchema = v.object({
  pages: v.array(
    v.object({
      id: v.string(),
      layers: v.array(
        v.object({
          name: v.nullable(v.string()),
          settings: v.record(v.string(), v.unknown())
        })
      )
    })
  )
})
export type CrateLayers = v.InferOutput<typeof crateLayersSchema>

/** What the scene graph crate converts each layer's record to. */
export function readLayersWithCrate(file: Uint8Array): Promise<CrateLayers> {
  return readWithCrate(file, 'read_layers', crateLayersSchema)
}

/**
 * What a layer's turn and lean are drawn from sine, cosine, and arctangent, which engines round
 * differently in the last place (JavaScriptCore uses the system's, V8 its own, the crate its
 * own). Those fields match to this fraction of their size, and every other field exactly.
 */
const TRIGONOMETRIC_FIELDS: ReadonlySet<string> = new Set(['x', 'y', 'rotation', 'skew'])
const TRIGONOMETRIC_TOLERANCE = 1e-12

/**
 * A value as JSON, and so the crate, gives it: without the properties set to `undefined`, and
 * with a number that is not finite as `null`.
 */
function withoutUndefined(value: unknown): unknown {
  if (typeof value === 'number' && !Number.isFinite(value)) return null
  if (Array.isArray(value)) return value.map(withoutUndefined)
  if (value === null || typeof value !== 'object' || value instanceof Uint8Array) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, property]) => property !== undefined)
      .map(([name, property]) => [name, withoutUndefined(property)])
  )
}

function sameValue(key: string, reader: unknown, crate: unknown): boolean {
  if (TRIGONOMETRIC_FIELDS.has(key) && typeof reader === 'number' && typeof crate === 'number') {
    return Math.abs(reader - crate) <= TRIGONOMETRIC_TOLERANCE * Math.max(1, Math.abs(reader))
  }
  return isEqual(reader, crate)
}

/** A path's commands as lowercase hex, which is how the crate gives them. */
function withHexCommands(paths: unknown): unknown {
  if (!Array.isArray(paths)) return paths
  return paths.map((path: { commandsBlob: Uint8Array }) => ({
    ...path,
    commandsBlob: bytesToHex(path.commandsBlob)
  }))
}

function withGeometryAsHex(props: Record<string, unknown>): Record<string, unknown> {
  return {
    ...props,
    fillGeometry: withHexCommands(props.fillGeometry),
    strokeGeometry: withHexCommands(props.strokeGeometry),
    derivedTextGlyphs: withHexCommands(props.derivedTextGlyphs)
  }
}

/** The scene node properties the TypeScript converter gives each layer of the pages, by page. */
export function readerLayers(file: Uint8Array, pageIds: readonly string[]) {
  const { reader, blobs } = createArchiveDocumentReader(new Uint8Array(file).buffer, new Set())
  return pageIds.map((id) => ({
    id,
    layers: flatten(reader.selectPages(new Set([id])).readPage(id, LENIENT)).map(({ layer }) => ({
      name: layer.properties.name ?? null,
      props: withGeometryAsHex(
        nodeChangeToProps(layer.properties, blobs, 'occurrence') as Record<string, unknown>
      )
    }))
  }))
}

/**
 * Where the crate's settings differ from the converter's properties for the same layers, and how
 * many values were compared. The crate's pages are those the reader makes, in the same order.
 */
export async function layerDifferences(
  file: Uint8Array
): Promise<{ compared: number; differences: string[] }> {
  const crate = await readLayersWithCrate(file)
  const reader = readerLayers(
    file,
    crate.pages.map((page) => page.id)
  )
  const differences: string[] = []
  let compared = 0
  for (const [at, page] of crate.pages.entries()) {
    const theirs = reader[at].layers
    if (theirs.length !== page.layers.length) {
      differences.push(
        `page ${page.id}: reader ${theirs.length} layers, crate ${page.layers.length}`
      )
      continue
    }
    for (const [index, layer] of page.layers.entries()) {
      const { name, props } = theirs[index]
      if (layer.name !== null && layer.name !== name) {
        differences.push(`page ${page.id} layer ${index}: reader ${name}, crate ${layer.name}`)
        break
      }
      for (const [key, value] of Object.entries(layer.settings)) {
        compared++
        if (!sameValue(key, withoutUndefined(props[key]), value))
          differences.push(difference(`${name} ${key}`, props[key], value))
      }
    }
  }
  return { compared, differences }
}
