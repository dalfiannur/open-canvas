/**
 * Vue's DOM renderer reads `document` once, when it loads, and keeps what it read. Under Bun that
 * is before any test builds a window, so this preload loads Vue with a stand-in `document` and
 * takes the global away again: other tests still see no DOM. `bindDocument` points the stand-in at
 * a test's window, so every copy of Vue's renderer, including the one an app module imports,
 * renders into it. Preload this before anything else loads Vue.
 */
let current: object | undefined

function bound(): Document {
  if (!current) throw new Error('No window bound: call installDom() before rendering')
  return current as Document
}

function forward(target: object, key: string | symbol): unknown {
  const value: unknown = Reflect.get(target, key)
  return typeof value === 'function' ? value.bind(target) : value
}

/** The `<template>` Vue's renderer makes when it loads, for static content: one per window. */
const templates = new WeakMap<Document, HTMLElement>()
function templateElement(): HTMLElement {
  const document = bound()
  let element = templates.get(document)
  if (!element) {
    element = document.createElement('template')
    templates.set(document, element)
  }
  return element
}
const template = new Proxy({} as HTMLElement, {
  get: (_, key) => forward(templateElement(), key),
  set: (_, key, value) => Reflect.set(templateElement(), key, value)
})

const stand = new Proxy({} as Document, {
  get: (_, key) => (key === 'createElement' && !current ? () => template : forward(bound(), key))
})

/** Renders into `document` from now on, or into none with `undefined`. */
export function bindDocument(document: object | undefined): void {
  current = document
}

// oxlint-disable-next-line @open-pencil/runtime/no-reflect-delete-global-this-outside-tests -- A preload: the global exists only while Vue loads.
Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: stand })
await import('vue')
// oxlint-disable-next-line @open-pencil/runtime/no-reflect-delete-global-this-outside-tests -- See above.
Reflect.deleteProperty(globalThis, 'document')
