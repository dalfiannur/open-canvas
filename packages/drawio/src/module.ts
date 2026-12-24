import * as v from 'valibot'

import { EXPORTS, STATUS } from './exports'
import type { DrawIOFile } from './model'
import { drawioFileSchema } from './schema'

type ModuleExports = Record<(typeof EXPORTS)[number], (...args: number[]) => number> & {
  memory: WebAssembly.Memory
}

/**
 * The most a file's compressed parts may unpack to, all together, so a small crafted file with
 * many diagrams or image chunks cannot exhaust memory.
 */
export const MAX_INFLATED_BYTES = 32 * 1024 * 1024

function moduleExports(exports: WebAssembly.Exports): ModuleExports {
  const { memory } = exports
  if (!(memory instanceof WebAssembly.Memory)) throw new Error('The draw.io module has no memory')
  const functions: Partial<Record<(typeof EXPORTS)[number], (...args: number[]) => number>> = {}
  for (const name of EXPORTS) {
    const exported = exports[name]
    if (typeof exported !== 'function') throw new Error(`The draw.io module lacks ${name}`)
    functions[name] = (...args) => Number(Reflect.apply(exported, undefined, args))
  }
  return {
    ...(functions as Record<(typeof EXPORTS)[number], (...args: number[]) => number>),
    memory
  }
}

/**
 * The draw.io reader and writer, compiled to WebAssembly from `crate/`. Calls run to completion
 * one at a time, so one instance serves every caller.
 */
export class DrawIO {
  readonly #exports: ModuleExports
  readonly #encoder = new TextEncoder()
  readonly #decoder = new TextDecoder()

  private constructor(exports: ModuleExports) {
    this.#exports = exports
  }

  /** Instantiates the module from its bytes or a compiled `WebAssembly.Module`. */
  static async instantiate(source: BufferSource | WebAssembly.Module): Promise<DrawIO> {
    const module = source instanceof WebAssembly.Module ? source : await WebAssembly.compile(source)
    const instance = await WebAssembly.instantiate(module, {})
    return new DrawIO(moduleExports(instance.exports))
  }

  #withBytes<T>(bytes: Uint8Array, use: (pointer: number, length: number) => T): T {
    const pointer = this.#exports.alloc(bytes.length)
    new Uint8Array(this.#exports.memory.buffer, pointer, bytes.length).set(bytes)
    try {
      return use(pointer, bytes.length)
    } finally {
      this.#exports.dealloc(pointer, bytes.length)
    }
  }

  /** The output buffer after a call that returned `length`, as text; a failure is thrown. */
  #output(length: number): string | null {
    const { memory, output_ptr: outputPointer, status } = this.#exports
    const text = this.#decoder.decode(new Uint8Array(memory.buffer, outputPointer(), length))
    const result = status()
    if (result === STATUS.failed) throw new Error(text)
    return result === STATUS.none ? null : text
  }

  #file(length: number): DrawIOFile | null {
    const text = this.#output(length)
    if (text === null) return null
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), drawioFileSchema), text)
    if (!parsed.success) throw new Error('The draw.io module returned a file in an unknown shape')
    return parsed.output
  }

  /**
   * The draw.io file in `bytes`: a `.drawio` or `.dio` file, or the diagram a draw.io PNG or SVG
   * export embeds. Null when the bytes hold no draw.io diagram; an error when a PNG's diagram is
   * damaged or too large to unpack. Everything the file unpacks, its compressed pages and image
   * chunks together, shares `MAX_INFLATED_BYTES`.
   */
  readBytes(bytes: Uint8Array): DrawIOFile | null {
    return this.#file(
      this.#withBytes(bytes, (pointer, length) =>
        this.#exports.read_file_bytes(pointer, length, MAX_INFLATED_BYTES)
      )
    )
  }

  /**
   * The pages of a draw.io file given as XML, whether its diagrams are plain or compressed, with
   * the names of pages it could not read: damaged, or past what the file may unpack to. Null when
   * the source is not a draw.io file.
   */
  parseFile(source: string): DrawIOFile | null {
    return this.#file(
      this.#withBytes(this.#encoder.encode(source), (pointer, length) =>
        this.#exports.read_file_text(pointer, length, MAX_INFLATED_BYTES)
      )
    )
  }

  /**
   * A draw.io file as XML draw.io opens: each page a `<diagram>` holding its model uncompressed,
   * as draw.io itself saves by default, so the file diffs and reads as text. A file with pages
   * that could not be read is refused, since writing it would drop them.
   */
  writeFile(file: DrawIOFile): string {
    const xml = this.#output(
      this.#withBytes(this.#encoder.encode(JSON.stringify(file)), (pointer, length) =>
        this.#exports.write_file_json(pointer, length)
      )
    )
    if (xml === null) throw new Error('The draw.io module wrote nothing')
    return xml
  }
}
