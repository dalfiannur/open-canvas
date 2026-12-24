import { createWasmModuleSource } from '@open-pencil/std/wasm'

import { HTMLEngine } from './engine'

/**
 * Where the engine's module (`html-engine.wasm`) loads from. By default it is read beside this
 * package, as Node and Bun resolve it; a host that serves it elsewhere, such as a bundled app,
 * points here instead.
 */
export type HTMLEngineLocator = () => string

const source = createWasmModuleSource({
  file: 'html-engine.wasm',
  locate: () => import.meta.resolve('@open-pencil/html-engine/wasm/html-engine.wasm'),
  build: 'bun run build in packages/html-engine'
})

let loading: Promise<HTMLEngine> | null = null

/** Points the engine at the host's copy of its module. Call before the first `loadHTMLEngine`. */
export function setHTMLEngineLocator(locate: HTMLEngineLocator): void {
  source.setLocator(locate)
  loading = null
}

/** The engine, loaded once; a failed load is retried by the next caller. */
export function loadHTMLEngine(): Promise<HTMLEngine> {
  if (loading) return loading
  const load = source.compile().then((compiled) => HTMLEngine.instantiate(compiled))
  loading = load
  load.catch(() => {
    if (loading === load) loading = null
  })
  return load
}

/**
 * An engine of the caller's own, from the module `loadHTMLEngine` loads, so its synchronous
 * layouts never find the shared engine reading another document (`HTMLEngine.layoutSync`).
 */
export async function createHTMLEngine(): Promise<HTMLEngine> {
  return HTMLEngine.instantiate(await source.compile())
}
