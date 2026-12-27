import { expect } from 'bun:test'

import { layerDifferences } from '#fig-tests/helpers/scene-graph-crate/layers'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

export async function expectCrateConvertsAsReader(file: Uint8Array) {
  const { compared, differences } = await layerDifferences(file)
  expect(differences).toEqual([])
  expect(compared).toBeGreaterThan(0)
}

/** A document whose one page holds `children`, in order. */
export const page = (children: NodeChange[]): NodeChange[] => [
  { guid: guid(1), type: 'DOCUMENT' },
  { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(1), position: '!' } },
  ...children.map((child, index) => ({
    ...child,
    parentIndex: { guid: guid(2), position: String.fromCharCode(97 + index) }
  }))
]
