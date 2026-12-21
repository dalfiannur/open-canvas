import type { SceneGraph } from '@open-pencil/scene-graph'

import { indexableChunkBounds, type RenderChunk } from './build'

type Bounds = Pick<RenderChunk, 'minX' | 'minY' | 'maxX' | 'maxY'>

/** Below this a bound is the same one: float noise, not a glyph reaching further. */
const BOUNDS_EPSILON = 0.01

/** Whether `bounds` reaches past `chunk` on any side. */
function reachesPast(bounds: Bounds, chunk: Bounds): boolean {
  return (
    bounds.minX < chunk.minX - BOUNDS_EPSILON ||
    bounds.minY < chunk.minY - BOUNDS_EPSILON ||
    bounds.maxX > chunk.maxX + BOUNDS_EPSILON ||
    bounds.maxY > chunk.maxY + BOUNDS_EPSILON
  )
}

/**
 * The chunks holding text whose bounds still take the text from its box, not its ink: a build
 * does not measure glyphs, which stalls a page of thousands of texts for seconds.
 */
export class UnmeasuredText {
  private readonly ids = new Set<string>()

  get size(): number {
    return this.ids.size
  }

  add(chunkId: string): void {
    this.ids.add(chunkId)
  }

  delete(chunkId: string): void {
    this.ids.delete(chunkId)
  }

  clear(): void {
    this.ids.clear()
  }

  /**
   * Measures the ink of the text in the chunks, those of `inView` first, until `budget` is spent
   * (one chunk is always measured). Returns the chunks whose bounds the ink reaches past; one whose
   * ink lies within its box keeps its bounds, which still hold everything it draws.
   */
  measure(
    graph: SceneGraph,
    inView: readonly RenderChunk[],
    chunkOf: (chunkId: string) => RenderChunk | undefined,
    budget: { now: () => number; remainingMs: number }
  ): RenderChunk[] {
    const deadline = budget.now() + budget.remainingMs
    const grown: RenderChunk[] = []
    let measured = 0
    const measure = (chunk: RenderChunk): boolean => {
      if (measured > 0 && budget.now() >= deadline) return false
      measured++
      this.ids.delete(chunk.id)
      const node = graph.getNode(chunk.nodeId)
      const bounds = node ? indexableChunkBounds(graph, node, chunk.kind) : null
      if (bounds && reachesPast(bounds, chunk)) grown.push(chunk)
      return true
    }
    for (const chunk of inView) {
      if (this.ids.has(chunk.id) && !measure(chunk)) return grown
    }
    for (const id of this.ids) {
      const chunk = chunkOf(id)
      if (chunk && !measure(chunk)) return grown
    }
    return grown
  }
}
