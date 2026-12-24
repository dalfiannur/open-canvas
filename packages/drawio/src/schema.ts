import * as v from 'valibot'

import type { DrawIOFile } from './model'

const pointSchema = v.object({ x: v.number(), y: v.number() })

const stringsSchema = v.record(v.string(), v.string())

const styleSchema = v.object({ names: v.array(v.string()), values: stringsSchema })

const geometrySchema = v.object({
  x: v.number(),
  y: v.number(),
  width: v.number(),
  height: v.number(),
  relative: v.boolean(),
  points: v.array(pointSchema),
  sourcePoint: v.nullable(pointSchema),
  targetPoint: v.nullable(pointSchema),
  offset: v.nullable(pointSchema)
})

const cellSchema = v.object({
  id: v.string(),
  parent: v.string(),
  kind: v.picklist(['vertex', 'edge']),
  value: v.string(),
  style: styleSchema,
  geometry: geometrySchema,
  visible: v.boolean(),
  source: v.nullable(v.string()),
  target: v.nullable(v.string()),
  attributes: stringsSchema
})

const layerSchema = v.object({
  id: v.string(),
  name: v.string(),
  visible: v.boolean(),
  locked: v.boolean()
})

const pageSchema = v.object({
  id: v.string(),
  name: v.string(),
  attributes: stringsSchema,
  rootId: v.string(),
  layers: v.array(layerSchema),
  cells: v.array(cellSchema)
})

/** The file the module reads, in the shape of `DrawIOFile`. */
export const drawioFileSchema: v.GenericSchema<unknown, DrawIOFile> = v.object({
  pages: v.array(pageSchema),
  unreadable: v.array(v.string())
})
