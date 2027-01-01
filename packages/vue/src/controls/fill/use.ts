import { DEFAULT_SHAPE_FILL } from '@opencanvas/core/constants'

/**
 * Returns the default fill that fill editing UIs add. Bind fill colours to variables with
 * `useColorBindingProvider` from `@opencanvas/vue/controls/binding-provider`.
 */
export function useFillControls() {
  return { defaultFill: DEFAULT_SHAPE_FILL }
}
