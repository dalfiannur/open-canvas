import { createWasmModuleSource } from '@open-pencil/std/wasm'

import { DrawIO } from './module'

/**
 * Where the module (`drawio.wasm`) loads from. By default it is read beside this package, as
 * Node and Bun resolve it; a host that serves it elsewhere, such as a bundled app, points here
 * instead.
 */
export type DrawIOLocator = () => string

const source = createWasmModuleSource({
  file: 'drawio.wasm',
  locate: () => import.meta.resolve('@open-pencil/drawio/wasm/drawio.wasm'),
  build: 'bun run build in packages/drawio'
})

let loading: Promise<DrawIO> | null = null

/** Points the reader and writer at the host's copy of the module. Call before `loadDrawIO`. */
export function setDrawIOLocator(locate: DrawIOLocator): void {
  source.setLocator(locate)
  loading = null
}

/** The draw.io reader and writer, loaded once; a failed load is retried by the next caller. */
export function loadDrawIO(): Promise<DrawIO> {
  if (loading) return loading
  const load = source.compile().then((compiled) => DrawIO.instantiate(compiled))
  loading = load
  load.catch(() => {
    if (loading === load) loading = null
  })
  return load
}
