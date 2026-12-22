import * as v from 'valibot'

import { SANDBOX_READY, SANDBOX_RESULT, sandboxHostMessageSchema } from '@/app/code/sandbox/schema'
import { runDesignJSX } from '@/app/code/sandbox/worker/run'

/**
 * The Code panel's sandbox frame is a bundled script (`frame.ts?script-file`) the bundlers emit
 * and Bun cannot load. A module that imports one resolves it to a stub here, so the panel and
 * `evaluateDesignJSX` load; the frame itself is `stubSandboxFrame`. Registered once, on the first
 * call, which is why callers `import()` those modules after it rather than at the top of a file.
 */
let stubbed = false
export function stubScriptImports(): void {
  if (stubbed) return
  stubbed = true
  const NAMESPACE = 'open-pencil-script-import'
  Bun.plugin({
    name: 'open-pencil-script-import',
    setup(build) {
      build.onResolve({ filter: /\?script(-file)?$/ }, ({ path }) => ({
        path,
        namespace: NAMESPACE
      }))
      build.onLoad({ filter: /.*/, namespace: NAMESPACE }, ({ path }) => ({
        contents: path.endsWith('?script-file')
          ? "export default { text: '' }"
          : "export default ''",
        loader: 'js'
      }))
    }
  })
}

/** What a stand-in sandbox frame does with the host's messages. */
export type SandboxFrameMode =
  /** Starts, then runs each request with the worker's own runner, as the frame does. */
  | 'run'
  /** Never says it is ready. */
  | 'silent'
  /** Starts, but never answers a request. */
  | 'ignore-requests'

/** The frames a page created, as the host sees them: the messages sent in and the frames still attached. */
export interface SandboxFrames {
  mode: SandboxFrameMode
  /** Run requests the host posted, in order. */
  requests: { id: string; code: string }[]
  /** Frames in the page now: the host removes each once it has a result. */
  attached(): number
  /** Posts a message to the host, as the newest frame would unless `source` or `origin` say otherwise. */
  post(data: unknown, from?: { source?: unknown; origin?: string }): void
  restore(): void
}

/**
 * Has the page's iframes stand in for the sandbox frame. A real frame has an opaque origin and a
 * worker that the page cannot reach, which `happy-dom` does not have: here a frame reports it is
 * ready, runs each request with the worker's own `runDesignJSX` and answers from `null` origin,
 * as the host checks. Isolation, the network block and killing a worker stay with a real webview.
 */
export function stubSandboxFrame(): SandboxFrames {
  const created = new Map<HTMLIFrameElement, object>()
  const requests: SandboxFrames['requests'] = []
  const original = document.createElement.bind(document)

  const send = (data: unknown, source: unknown, origin = 'null') => {
    window.dispatchEvent(new MessageEvent('message', { data, origin, source: source as Window }))
  }
  const frames: SandboxFrames = {
    mode: 'run',
    requests,
    attached: () => [...created.keys()].filter((frame) => frame.isConnected).length,
    post: (data, from = {}) =>
      send(data, 'source' in from ? from.source : [...created.values()].at(-1), from.origin),
    restore: () => {
      Reflect.deleteProperty(document, 'createElement')
    }
  }

  Object.defineProperty(document, 'createElement', {
    configurable: true,
    writable: true,
    value: (tag: string, options?: ElementCreationOptions) => {
      const element = original(tag, options)
      if (tag.toLowerCase() !== 'iframe') return element
      const frame = element as HTMLIFrameElement
      const contentWindow = {
        postMessage(data: unknown) {
          const message = v.safeParse(sandboxHostMessageSchema, data)
          if (!message.success) return
          const { type: _type, ...request } = message.output
          requests.push({ id: request.id, code: request.code })
          if (frames.mode !== 'run') return
          // A worker answers once it has run, not while it is asked.
          setTimeout(
            () => send({ type: SANDBOX_RESULT, ...runDesignJSX(request) }, contentWindow),
            0
          )
        }
      }
      created.set(frame, contentWindow)
      Object.defineProperty(frame, 'contentWindow', { configurable: true, value: contentWindow })
      // The page starts loading when the document is set; it is ready a moment later.
      let document_ = ''
      Object.defineProperty(frame, 'srcdoc', {
        configurable: true,
        get: () => document_,
        set(value: string) {
          document_ = value
          if (frames.mode !== 'silent')
            setTimeout(() => send({ type: SANDBOX_READY }, contentWindow), 0)
        }
      })
      return frame
    }
  })
  return frames
}
