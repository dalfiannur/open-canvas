import { expectDefined } from '@open-pencil/test-support/assert'

import type { MountedComponent } from '#tests/helpers/components/mount'

/** The element marked `data-test-id`, in `root`. */
export function testIdIn(root: ParentNode, id: string): HTMLElement {
  return expectDefined(
    root.querySelector<HTMLElement>(`[data-test-id=${JSON.stringify(id)}]`),
    `element with data-test-id "${id}"`
  )
}

/**
 * Drags across a number field as a person's mouse does: a press, `steps` moves adding up to
 * `deltaX` pixels, and a release, which commits what the scrub set.
 */
export async function scrubNumberField(
  panel: MountedComponent,
  field: HTMLElement,
  deltaX: number,
  steps = 10
): Promise<void> {
  const pointer = (type: string, clientX: number) =>
    field.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX,
        pointerId: 1,
        pointerType: 'mouse',
        button: 0
      })
    )
  pointer('pointerdown', 0)
  for (let step = 1; step <= steps; step++) pointer('pointermove', (deltaX * step) / steps)
  pointer('pointerup', deltaX)
  await panel.settle()
}

/** The names of the sections the panel shows. */
export function sectionNames(root: ParentNode): string[] {
  return [...root.querySelectorAll<HTMLElement>('section[aria-label]')].map(
    (element) => element.getAttribute('aria-label') ?? ''
  )
}
