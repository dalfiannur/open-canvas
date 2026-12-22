import { mock } from 'bun:test'

import { Window } from 'happy-dom'
import { createApp, defineComponent, h, nextTick, type App, type Component } from 'vue'

import * as constants from '@open-pencil/core/constants'
import { bindDocument } from '@open-pencil/test-support/vue/document'
import { createOpenOverlaysPlugin } from '@open-pencil/vue/lifecycle/overlays'
import { createRetainedScopePlugin } from '@open-pencil/vue/lifecycle/retention'

import { setRecoveryRuntimeOverride } from '@/app/document/recovery/preferences'
import { provideTabEditorStore } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { createEditorStore } from '@/app/editor/session/create'

import { captureAppState } from '#tests/helpers/components/app/state'

/** Globals the window shadows even where Bun has its own: DOM nodes dispatch the window's events. */
const SHADOWED = new Set([
  'Event',
  'CustomEvent',
  'EventTarget',
  'MessageEvent',
  'ErrorEvent',
  'AbortController',
  'AbortSignal'
])
/** The window's functions and objects that are not constructors. */
const LOWERCASE = [
  'window',
  'document',
  'navigator',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame'
] as const

export interface MountedComponent {
  store: EditorStore
  root: HTMLElement
  /** Waits for Vue to patch the DOM after a change. */
  settle(): Promise<void>
  unmount(): void
}

const INSPECT = Symbol.for('nodejs.util.inspect.custom')
const SHORT = 40

/** A node as an opening tag with the attributes that tell it apart, or its text. */
function describeNode(node: Node): string {
  if (node.nodeType === 3)
    return `#text ${JSON.stringify((node.textContent ?? '').slice(0, SHORT))}`
  if (!(node instanceof Element)) return `[${node.nodeName}]`
  const attributes = ['id', 'class', 'role', 'aria-label', 'data-test-id']
    .flatMap((name) =>
      node.hasAttribute(name) ? [`${name}=${JSON.stringify(node.getAttribute(name))}`] : []
    )
    .join(' ')
  const text = (node.textContent ?? '').trim().slice(0, SHORT)
  return `<${node.localName}${attributes && ` ${attributes}`}>${text && ` ${JSON.stringify(text)}`}`
}

function describeTarget(this: EventTarget): string {
  return this instanceof Node ? describeNode(this) : `[${this.constructor.name}]`
}

function describeEvent(this: Event): string {
  const target = this.target instanceof Node ? ` on ${describeNode(this.target)}` : ''
  return `[${this.constructor.name} ${this.type}${target}]`
}

function describeList(this: ArrayLike<Node>): string {
  const nodes = Array.from(this, describeNode)
  return `${this.constructor.name}(${nodes.length}) [${nodes.slice(0, 5).join(', ')}${nodes.length > 5 ? ', …' : ''}]`
}

/**
 * Bun prints every property of an object a failed assertion holds, and a node reaches its page
 * through its parents, listeners and window: a failed `expect(element)` takes minutes to print.
 * These lines are what it prints for the page's own objects instead.
 */
function shortenInspection(window: Window): void {
  const prototypes: [object, (...args: never[]) => string][] = [
    [window.Node.prototype, describeTarget],
    [window.EventTarget.prototype, describeTarget],
    [Object.getPrototypeOf(window), describeTarget],
    [window.Event.prototype, describeEvent],
    [window.NodeList.prototype, describeList],
    [window.HTMLCollection.prototype, describeList]
  ]
  for (const [prototype, describe] of prototypes) {
    Object.defineProperty(prototype, INSPECT, { configurable: true, value: describe })
  }
}

/** Core's constants as they stood before any window: `IS_BROWSER` reads `window` once, when it loads. */
const withoutWindow = { ...constants }
const CONSTANTS = '@open-pencil/core/constants'

let dom: Window | undefined
let saved = new Map<string, PropertyDescriptor | undefined>()
let restoreAppState: (() => Promise<void>) | undefined
/** The apps mounted and not unmounted yet, with the element each renders into. */
const mounted = new Map<App, HTMLElement>()

class IdleObserver {
  observe = () => undefined
  unobserve = () => undefined
  disconnect = () => undefined
}

/**
 * Gives the global scope a DOM for the component tests of this file, and notes the app's state;
 * `uninstallDom` puts both back, so the files that run after this one start as it did.
 */
export function installDom(): void {
  restoreAppState = captureAppState()
  const window = new Window({ url: 'http://localhost/' })
  dom = window
  shortenInspection(window)
  saved = new Map()
  const names = [
    ...LOWERCASE,
    ...Object.getOwnPropertyNames(window).filter(
      (name) => /^[A-Z]/.test(name) && (SHADOWED.has(name) || !(name in globalThis))
    )
  ]
  for (const name of names) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    const value: unknown = Reflect.get(window, name)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: typeof value === 'function' && /^[a-z]/.test(name) ? value.bind(window) : value
    })
  }
  if (!('ResizeObserver' in globalThis)) {
    Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: IdleObserver })
    saved.set('ResizeObserver', undefined)
  }
  bindDocument(window.document)
  // A browser keeps crash-recovery copies of edits, which draw covers with CanvasKit.
  setRecoveryRuntimeOverride(false)
  // Modules that already read `IS_BROWSER` see the live binding change.
  // oxlint-disable-next-line @open-pencil/runtime/no-module-mocking -- Flips one platform constant that is fixed when Core loads, and `uninstallDom` puts it back; nothing else is replaced.
  mock.module(CONSTANTS, () => ({ ...withoutWindow, IS_BROWSER: true }))
}

export async function uninstallDom(): Promise<void> {
  try {
    // A component a test left mounted would render again when the state goes back.
    for (const [app, root] of mounted) {
      app.unmount()
      root.remove()
    }
    mounted.clear()
    // The state goes back while the page exists: what that wakes may still read it.
    await restoreAppState?.()
  } finally {
    // A page that fails here, such as a component left mounted, must not keep its globals: every
    // file after this one would read them.
    restoreAppState = undefined
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
    saved.clear()
    bindDocument(undefined)
    setRecoveryRuntimeOverride(null)
    // oxlint-disable-next-line @open-pencil/runtime/no-module-mocking -- Undoes `installDom`.
    mock.module(CONSTANTS, () => withoutWindow)
    // Closing the window stops its timers and requests, so none reach into the next file's page.
    const closing = dom?.happyDOM.close()
    dom = undefined
    await closing
  }
}

/** Mounts `component` in a tab of its own editor store, as the app does for a panel. */
export async function mountInStore(
  component: Component,
  props: Record<string, unknown> = {},
  store: EditorStore = createEditorStore()
): Promise<MountedComponent> {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp(
    defineComponent({
      setup() {
        provideTabEditorStore(store)
        return () => h(component, props)
      }
    })
  )
  // The app installs these in `boot.ts`; its panels inject them.
  app.use(createRetainedScopePlugin()).use(createOpenOverlaysPlugin())
  // A component's error fails the test, where the app reports it and goes on.
  app.config.errorHandler = (error) => {
    throw error
  }
  app.mount(root)
  mounted.set(app, root)
  await nextTick()
  return {
    store,
    root,
    settle: () => nextTick(),
    unmount() {
      mounted.delete(app)
      app.unmount()
      root.remove()
    }
  }
}
