import { isEqual } from 'es-toolkit'
import { isRef, nextTick, toRaw, type Ref } from 'vue'

import { repoPath } from '@open-pencil/test-support/paths'
import { localeSetting } from '@open-pencil/vue/i18n'

import { clearToolChanges } from '@/app/ai/tools/changes/store'
import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { getAppTheme, setAppTheme } from '@/app/shell/theme'

import { clearToasts } from '#tests/helpers/toasts'

/**
 * Bun runs the test files of a command in one process, and the app keeps its state in modules,
 * which load once. A component test that opens Settings, configures a model or raises a toast
 * would hand that to every file after it, so `captureAppState` takes the state a file starts with
 * and the function it returns puts back what the file changed.
 */

const ROOT = repoPath()

/**
 * The tab list is private to its module, so putting back the id of the tab in front alone would
 * name a tab the list no longer holds.
 */
const COUPLED_TO_PRIVATE_STATE = repoPath('src/app/tabs/state.ts')

/** The most objects one snapshot copies: a larger value is put back by identity only. */
const COPY_LIMIT = 20_000

/** Whether `path` is one of the app's or the packages' own sources, not a dependency. */
function isSource(path: string): boolean {
  if (!path.startsWith(`${ROOT}/`) || path === COUPLED_TO_PRIVATE_STATE) return false
  const relative = path.slice(ROOT.length + 1)
  return relative.startsWith('src/') || /^packages\/[^/]+\/src\//.test(relative)
}

/** Whether `value` is data alone, such as settings: a copy of it loses nothing. */
function isPlainData(value: unknown, seen: { count: number }): boolean {
  if (value === null || typeof value !== 'object') {
    return typeof value !== 'function' && typeof value !== 'symbol'
  }
  if (++seen.count > COPY_LIMIT) return false
  if (Array.isArray(value)) return value.every((item) => isPlainData(item, seen))
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return false
  return Object.values(value).every((item) => isPlainData(item, seen))
}

/**
 * A copy of plain data that holds no reactive proxy. The app may keep reactive objects inside a
 * ref's array, such as a list rebuilt from the items it read, and `structuredClone` cannot clone a
 * proxy.
 */
function copyPlain(value: unknown): unknown {
  const raw = toRaw(value)
  if (raw === null || typeof raw !== 'object') return raw
  if (Array.isArray(raw)) return raw.map(copyPlain)
  return Object.fromEntries(Object.entries(raw).map(([key, item]) => [key, copyPlain(item)]))
}

/**
 * The refs the app's modules export that hold state of their own: `ref` and `shallowRef`, and
 * read-only views of them. Computed values derive from other state, and a custom ref runs code
 * when it is set.
 */
function stateRefs(): Set<Ref> {
  // The editor in front is kept in a ref its module does not export, only hands out.
  const found = new Set<Ref>([toRaw(useActiveEditorStoreRef())])
  for (const [path, entry] of Object.entries(require.cache)) {
    if (!entry || !isSource(path)) continue
    for (const exported of Object.values<unknown>(entry.exports)) {
      const target = isRef(exported) ? toRaw(exported) : null
      if (target && Object.getPrototypeOf(target)?.constructor?.name === 'RefImpl') {
        found.add(target)
      }
    }
  }
  return found
}

interface Remembered {
  target: Ref
  /** The value itself, put back when nothing in it changed. */
  value: unknown
  /** A copy, for a value of plain data that the app may edit in place. */
  copy?: unknown
}

function remember(target: Ref): Remembered {
  const value: unknown = target.value
  const raw = toRaw(value)
  return isPlainData(raw, { count: 0 })
    ? { target, value, copy: copyPlain(raw) }
    : { target, value }
}

function changed({ target, value, copy }: Remembered): boolean {
  const now: unknown = target.value
  return copy === undefined ? !Object.is(now, value) : !isEqual(toRaw(now), copy)
}

/**
 * Takes the state a file starts with. The function it returns puts back every exported ref the
 * file changed, the language and theme, and the toasts and tool changes it raised, and lets what
 * that wakes run.
 */
export function captureAppState(): () => Promise<void> {
  const refs = [...stateRefs()].map(remember)
  const language = localeSetting.get()
  const theme = getAppTheme()
  return async () => {
    for (const saved of refs) {
      if (!changed(saved)) continue
      // An edit in place leaves the original holding the change: the copy is what was there.
      const untouched = saved.copy === undefined || isEqual(toRaw(saved.value), saved.copy)
      saved.target.value = untouched ? saved.value : saved.copy
    }
    if (localeSetting.get() !== language) localeSetting.set(language)
    if (getAppTheme() !== theme) setAppTheme(theme)
    clearToasts()
    clearToolChanges()
    await nextTick()
  }
}
