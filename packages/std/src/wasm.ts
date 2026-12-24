import { DEADLINE_MS } from './timing'

/** Where a module loads from: a `file:` URL Node and Bun read, or one a browser fetches. */
export type WasmLocator = () => string

/** A WebAssembly module a package ships, read and compiled once for everything that uses it. */
export interface WasmModuleSource {
  /** Points the source at the host's copy of the module. Call before the first `compile`. */
  setLocator(locate: WasmLocator): void
  /** The module, compiled once; a failed load is retried by the next caller. */
  compile(): Promise<WebAssembly.Module>
}

export interface WasmModuleSourceOptions {
  /** The module's file name, for the errors that say it did not load. */
  file: string
  /** Where it loads from unless a host sets another place, such as beside the package. */
  locate: WasmLocator
  /** What to run when the file is missing from a checkout, such as `bun run build`. */
  build: string
}

/**
 * How long a remote module may take to arrive, so a request that never settles cannot hold every
 * later load waiting on it.
 */
const MODULE_LOAD_TIMEOUT_MS = DEADLINE_MS.transfer

async function readModule(url: string, { file, build }: WasmModuleSourceOptions) {
  if (!url.startsWith('file:')) {
    const response = await fetch(url, { signal: AbortSignal.timeout(MODULE_LOAD_TIMEOUT_MS) })
    if (!response.ok) throw new Error(`${file} failed to load from ${url}: ${response.status}`)
    return response.arrayBuffer()
  }
  const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises')
  const bytes = await readFile(new URL(url)).catch((error: unknown) => {
    throw new Error(`${file} is missing at ${url}; build it with ${build}`, { cause: error })
  })
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

export function createWasmModuleSource(options: WasmModuleSourceOptions): WasmModuleSource {
  let locator = options.locate
  let compiling: Promise<WebAssembly.Module> | null = null
  return {
    setLocator(locate) {
      locator = locate
      compiling = null
    },
    compile() {
      if (compiling) return compiling
      const compile = readModule(locator(), options).then((bytes) => WebAssembly.compile(bytes))
      compiling = compile
      compile.catch(() => {
        if (compiling === compile) compiling = null
      })
      return compile
    }
  }
}
