/**
 * The module's exports: bytes and text cross as (pointer, length), and a result lands in one
 * output buffer whose length the call returns, with `status` saying what it holds. The build keeps
 * these and its memory, and removes every other export (`scripts/wasm.ts`).
 */
export const EXPORTS = [
  'alloc',
  'dealloc',
  'output_ptr',
  'status',
  'read_file_bytes',
  'read_file_text',
  'write_file_json'
] as const

/** What `status` reports after a call: what the output buffer holds. */
export const STATUS = { ok: 0, none: 1, failed: 2 } as const
