import { mock } from 'bun:test'

import * as vueuse from '@vueuse/core'

/** VueUse's own, as it loaded: before any test window existed, so its `window` is undefined. */
const original = { ...vueuse }

/**
 * `useEventListener` with no target listens on the window VueUse bound at import, which under Bun
 * is none: the picker's press and Escape handling never hears the events a test dispatches. This
 * gives target-less listeners the test window while the file runs; call it once the window is
 * installed, and call the returned function in `afterAll` to put VueUse back for other files.
 */
export function bindVueUseWindow(): () => void {
  const listen = original.useEventListener as (...args: unknown[]) => () => void
  function useEventListener(...args: unknown[]): () => void {
    const [first] = args
    return typeof first === 'string' || Array.isArray(first)
      ? listen(window, ...args)
      : listen(...args)
  }
  // oxlint-disable-next-line @open-pencil/runtime/no-module-mocking -- Binds the one window VueUse fixes when it loads, so target-less listeners hear the test window; the returned function puts VueUse back.
  void mock.module('@vueuse/core', () => ({ ...original, useEventListener }))
  return () => {
    // oxlint-disable-next-line @open-pencil/runtime/no-module-mocking -- Undoes `bindVueUseWindow`.
    void mock.module('@vueuse/core', () => original)
  }
}
