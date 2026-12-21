import type { Page } from '@playwright/test'

import type * as MotionScenes from '#tests/helpers/canvas/motion/scene'
import type { AnimatedFrame } from '#tests/helpers/canvas/motion/scene'
import { pageScene } from '#tests/helpers/canvas/page-scene'

export type { AnimatedFrame }

/**
 * A frame with motion in the open document: a card that slides and fades in, keyed, and a dot
 * the Rotation preset turns in, and the Motion playhead over it.
 */
export function motionDriver(page: () => Page) {
  const scenes = pageScene<typeof MotionScenes>(page, '/tests/helpers/canvas/motion/scene.ts')

  /** The frames built beside the animated one, which `close` takes away too. */
  const added: string[] = []
  const addFrame = async (built: Promise<string>) => {
    const id = await built
    added.push(id)
    return id
  }

  /** A layer's keyframes on `address`, their times and number values to the hundredth. */
  const keyframes = (id: string, address: string) =>
    page().evaluate(
      ([id, address]) =>
        window.openPencil
          ?.getStore?.()
          .graph.getNode(id)
          ?.keyframeTracks[address]?.keyframes.map((k) => ({
            time: Math.round(k.time * 1000) / 1000,
            value: k.value.type === 'FLOAT' ? Math.round(k.value.value * 100) / 100 : null
          })),
      [id, address] as const
    )

  return {
    /** Builds the frame on the current page and selects it. */
    async addAnimatedFrame(): Promise<AnimatedFrame> {
      const built = await scenes.build('createAnimatedFrame')
      await page().evaluate((id) => window.openPencil?.getStore?.().select([id]), built.frame)
      return built
    },

    /** Builds a frame whose vector changes shape, and returns the frame's ID. */
    addMorphingFrame(): Promise<string> {
      return scenes.build('createMorphingFrame')
    },

    /** Builds a frame of `count` keyed dots beside the first, and returns its ID. */
    addCrowdedFrame(count: number): Promise<string> {
      return addFrame(scenes.build('createCrowdedFrame', count))
    },

    /** Where preview is on a frame's timeline, or null outside preview. */
    async previewTime(frame: string): Promise<number | null> {
      return page().evaluate(
        (id) => window.openPencil?.getStore?.().playTimelineTime(id) ?? null,
        frame
      )
    },

    /** Whether preview plays the page's motion, holds it paused, or has none to play. */
    async previewMotion(): Promise<'playing' | 'paused' | null> {
      return page().evaluate(() => window.openPencil?.getStore?.().playMotionState() ?? null)
    },

    /** The ID of `frame`'s child named `name`. */
    async childNamed(frame: string, name: string): Promise<string> {
      const id = await page().evaluate(
        ([frame, name]) =>
          window.openPencil
            ?.getStore?.()
            .graph.getChildren(frame)
            .find((child) => child.name === name)?.id,
        [frame, name] as const
      )
      if (!id) throw new Error(`no layer ${name}`)
      return id
    },

    /** When a layer's keyframes on `address` play, in seconds, to the millisecond. */
    async keyframeTimes(id: string, address: string): Promise<number[] | undefined> {
      return (await keyframes(id, address))?.map((keyframe) => keyframe.time)
    },

    /** Puts the playhead of the frame's timeline at `seconds`. */
    async seek(frame: string, seconds: number): Promise<void> {
      await page().evaluate(
        ([frame, seconds]) => window.openPencil?.getStore?.().setMotionPlayhead(frame, seconds),
        [frame, seconds] as const
      )
    },

    /** Places a Lottie file centred on (200, 150), as a drop does, and returns the frame's ID. */
    async placeLottie(animation: object, name: string): Promise<string> {
      return page().evaluate(
        async ([json, fileName]) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('No editor')
          store.select([])
          await store.placeFiles([new File([json], fileName)], 200, 150)
          const placed = store.graph.getChildren(store.state.currentPageId).at(-1)
          if (!placed) throw new Error('Nothing placed')
          store.select([])
          return placed.id
        },
        [JSON.stringify(animation), name] as const
      )
    },

    /** Changes the opacity of the first layer inside `frameId`, as an edit would. */
    async fadeFirstLayer(frameId: string, opacity: number): Promise<void> {
      await page().evaluate(
        ([id, value]) => {
          const store = window.openPencil?.getStore?.()
          const layer = store?.graph.getChildren(id)[0]
          if (store && layer)
            store.updateNodeWithUndo(layer.id, { opacity: value }, 'Change opacity')
        },
        [frameId, opacity] as const
      )
    },

    /** Leaves the Motion timeline, the frames kept, so the canvas draws them at rest. */
    async clearPlayhead(): Promise<void> {
      await page().evaluate(() => window.openPencil?.getStore?.().clearMotionPlayhead())
    },

    /** Selects layers, as a click on the canvas would. */
    async select(ids: string[]): Promise<void> {
      await page().evaluate((ids) => window.openPencil?.getStore?.().select(ids), ids)
    },

    /** Takes the frame and any added beside it away and leaves Motion, for the tests after. */
    async close(frame: AnimatedFrame | undefined) {
      const frames = [...added.splice(0), ...(frame ? [frame.frame] : [])]
      await page().evaluate((ids) => {
        const store = window.openPencil?.getStore?.()
        if (!store) return
        store.clearMotionPlayhead()
        for (const id of ids) store.graph.deleteNode(id)
        store.select([])
        store.undo.clear()
      }, frames)
    }
  }
}
