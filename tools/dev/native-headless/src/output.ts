import type { Subprocess } from 'bun'

const TAIL_LINES = 20

/** Reads a stream to its end, handing every line of it to `onLine`. */
async function pump(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void) {
  const decoder = new TextDecoder()
  let pending = ''
  for await (const chunk of stream) {
    pending += decoder.decode(chunk, { stream: true })
    const lines = pending.split('\n')
    pending = lines.pop() ?? ''
    lines.forEach(onLine)
  }
  if (pending) onLine(pending)
}

/**
 * Resolves with the first line of `stream` that matches `pattern`, and rejects when `process` exits
 * or `timeoutMs` passes first, with the last lines it printed. The stream is read to its end
 * afterwards, so a chatty process never blocks on a full pipe.
 */
export function awaitLine(options: {
  process: Subprocess
  stream: ReadableStream<Uint8Array>
  pattern: RegExp
  timeoutMs: number
  label: string
}): Promise<RegExpExecArray> {
  const { process, stream, pattern, timeoutMs, label } = options
  return new Promise((resolve, reject) => {
    const tail: string[] = []
    let settled = false
    const settle = (finish: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      finish()
    }
    const fail = (reason: string) =>
      settle(() => reject(new Error(`${label} ${reason}\n${tail.join('\n')}`)))
    const timer = setTimeout(() => fail(`was not ready after ${timeoutMs} ms`), timeoutMs)

    pump(stream, (line) => {
      tail.push(line)
      if (tail.length > TAIL_LINES) tail.shift()
      const match = pattern.exec(line)
      if (match) settle(() => resolve(match))
    }).catch(() => undefined)
    void process.exited.then((code) => fail(`exited with ${code} before it was ready`))
  })
}
