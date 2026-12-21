import { defineComponent, h, ref } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import { timelineUI } from '@/app/editor/motion/timeline'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'
import MotionPanel from '@/components/motion/panel/MotionPanel.vue'
import MotionTimeline from '@/components/motion/timeline/MotionTimeline.vue'

import { createAnimatedFrame, type AnimatedFrame } from '#tests/helpers/canvas/motion/scene'
import {
  openCanvas,
  stubPointerCapture,
  type CanvasInput
} from '#tests/helpers/components/canvas-input'
import { settleFully } from '#tests/helpers/components/interact'
import type { MountedComponent } from '#tests/helpers/components/mount'

/** The size the timeline's rows are listed in; happy-dom lays nothing out, so a list sees none. */
const TREE = { width: 800, height: 400 }
/** The zoom the lanes are shown at: a keyframe's pixel is its time times this. */
export const PIXELS_PER_SECOND = 200
/** The pixel a lane starts at: the timeline's inset, `0.75rem` at the root's 16px. */
export const LANE_INSET = 12

/**
 * Gives the timeline's tree a size, which its virtualizer needs to mount any row. Call it after
 * `installDom`; the returned function puts the page's elements back, for `afterAll`.
 */
export function sizeTimelineTree(): () => void {
  const proto = HTMLElement.prototype
  const original = {
    offsetWidth: Object.getOwnPropertyDescriptor(proto, 'offsetWidth'),
    offsetHeight: Object.getOwnPropertyDescriptor(proto, 'offsetHeight')
  }
  /** A property that reads `size` on a tree and what it read before elsewhere. */
  const sizedOnTrees = (name: keyof typeof original, size: number): PropertyDescriptor => ({
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute('role') === 'tree' ? size : (original[name]?.get?.call(this) ?? 0)
    }
  })
  Object.defineProperties(proto, {
    offsetWidth: sizedOnTrees('offsetWidth', TREE.width),
    offsetHeight: sizedOnTrees('offsetHeight', TREE.height)
  })
  return () => {
    for (const [name, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(proto, name, descriptor)
      else Reflect.deleteProperty(proto, name)
    }
  }
}

/** The timeline and the Motion tab, as the editor lays them out beside the canvas. */
const timelineShown = ref(true)
const MotionChrome = defineComponent({
  setup() {
    return () => h('div', [timelineShown.value ? h(MotionTimeline) : null, h(MotionPanel)])
  }
})

export interface OpenMotion {
  store: EditorStore
  canvas: CanvasInput
  animated: AnimatedFrame
}

/** A document holding the animated frame, selected, with the timeline and Motion tab open over a canvas. */
export async function openMotion(): Promise<OpenMotion> {
  const store = createEditorStore()
  const animated = createAnimatedFrame(store.graph, store.state.currentPageId)
  store.select([animated.frame])
  timelineShown.value = true
  timelineUI(store).pixelsPerSecond.value = PIXELS_PER_SECOND
  const canvas = await openCanvas(store, MotionChrome)
  await settleFully(canvas)
  return { store, canvas, animated }
}

const byTestId = (id: string) =>
  expectDefined(document.querySelector<HTMLElement>(`[data-test-id=${id}]`), id)

export const timeline = () => byTestId('motion-timeline')

/** The rows of the timeline, in order: layers, their presets and keyed fields. */
export function timelineRows(): HTMLElement[] {
  return [...timeline().querySelectorAll<HTMLElement>('[role=treeitem]')]
}

/** The keyframes of a row's lane. */
export function keyframesOf(row: HTMLElement): HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>('[data-slot=keyframe]')]
}

/** A press of the primary button on a timeline element, held until `release`. */
export interface TimelinePress {
  /** Moves the pointer to `x` pixels from where it pressed, in `steps` equal moves. */
  moveTo(x: number, steps?: number): void
  /** Lets go where the pointer is. */
  release(): void
}

/**
 * Presses on `target` as a mouse does: the pointer goes down on it and its moves and release
 * reach the window, where a drag along the timeline listens for them.
 */
export function press(target: HTMLElement): TimelinePress {
  stubPointerCapture(target)
  const init = { bubbles: true, cancelable: true, button: 0, pointerId: 1, isPrimary: true }
  let at = 0
  const send = (type: string, clientX: number, to: EventTarget) =>
    to.dispatchEvent(new PointerEvent(type, { ...init, clientX, clientY: 0 }))
  send('pointerdown', at, target)
  return {
    moveTo(x, steps = 6) {
      const from = at
      for (let step = 1; step <= steps; step++)
        send('pointermove', from + ((x - from) * step) / steps, window)
      at = x
    },
    release() {
      send('pointerup', at, window)
    }
  }
}

/** Takes the timeline away, as leaving the Motion tab does. */
export async function leaveMotion(panel: Pick<MountedComponent, 'settle'>): Promise<void> {
  timelineShown.value = false
  await settleFully(panel)
}

/** A layer's keyframe times on `address`, to the millisecond, or undefined while it has no track. */
export function keyframeTimes(
  store: EditorStore,
  id: string,
  address: string
): number[] | undefined {
  return store.graph
    .getNode(id)
    ?.keyframeTracks[address]?.keyframes.map((keyframe) => Math.round(keyframe.time * 1000) / 1000)
}
