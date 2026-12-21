import type { ChatTransport, UIMessage } from 'ai'

/** What the mock model needs from where it runs: a page, or a test's own scope. */
export interface MockChatEnvironment {
  /** The app's origin, which an approved Markdown image comes from. */
  origin: string
  /** Notes the text of each request's user message. */
  record(text: string): void
  /** Calls `resume` once, when a test lets a "paused stream" go on. */
  whenContinued(resume: () => void): void
}

/**
 * The chat's stand-in model, answering by the words of the last user message: "outside tool" asks
 * to approve a call, "frame" or "rectangle" calls a tool, "code block", "unsafe markdown",
 * "markdown table", "multiple parts" and "reasoning" shape the reply, "paused stream" waits for
 * `whenContinued`, and "expired key", "missing agent" and the first "flaky request" fail. Returns
 * the factory a chat's transport comes from.
 *
 * Playwright sends this function into the page as source, so it closes over nothing: no imports,
 * no module-level helpers. Everything it uses is declared inside it.
 */
export function mockChatTransport(env: MockChatEnvironment): () => ChatTransport<UIMessage> {
  type Chunk = Record<string, unknown>
  type Controller = ReadableStreamDefaultController<Chunk>
  let messageCounter = 0
  let flakyFailed = false

  function enqueueText(controller: Controller, text: string): void {
    controller.enqueue({ type: 'text-start', id: 'text-1' })
    controller.enqueue({ type: 'text-delta', id: 'text-1', delta: text })
    controller.enqueue({ type: 'text-end', id: 'text-1' })
    controller.enqueue({ type: 'finish', finishReason: 'stop' })
    controller.close()
  }

  function enqueueReasoning(controller: Controller): void {
    controller.enqueue({ type: 'reasoning-start', id: 'reasoning-1' })
    controller.enqueue({
      type: 'reasoning-delta',
      id: 'reasoning-1',
      delta: 'Inspecting the referenced layout.'
    })
    controller.enqueue({ type: 'reasoning-end', id: 'reasoning-1' })
  }

  function enqueueMultipleTextParts(controller: Controller): void {
    for (const [id, delta] of [
      ['text-a', 'First'],
      ['text-b', 'Second']
    ]) {
      controller.enqueue({ type: 'text-start', id })
      controller.enqueue({ type: 'text-delta', id, delta })
      controller.enqueue({ type: 'text-end', id })
    }
    controller.enqueue({ type: 'finish', finishReason: 'stop' })
    controller.close()
  }

  function enqueueToolCall(controller: Controller, messageId: string): void {
    const toolCallId = `call-${messageId}`
    controller.enqueue({ type: 'tool-input-start', toolCallId, toolName: 'create_shape' })
    controller.enqueue({
      type: 'tool-input-delta',
      toolCallId,
      inputTextDelta: '{"type":"FRAME","x":100,"y":100,"width":200,"height":150,"name":"Card"}'
    })
    controller.enqueue({
      type: 'tool-input-available',
      toolCallId,
      toolName: 'create_shape',
      input: { type: 'FRAME', x: 100, y: 100, width: 200, height: 150, name: 'Card' }
    })
    controller.enqueue({
      type: 'tool-output-available',
      toolCallId,
      toolName: 'create_shape',
      output: { id: '0:99', type: 'FRAME', name: 'Card' }
    })
  }

  /** Asks to call an outside MCP tool, and once the person answered, reports the result or denial. */
  function outsideToolReply(messages: UIMessage[], messageId: string): ReadableStream<Chunk> {
    const last = messages.at(-1)
    const answered =
      last?.role === 'assistant'
        ? last.parts.find((part) => 'state' in part && part.state === 'approval-responded')
        : undefined
    return new ReadableStream<Chunk>({
      start(controller) {
        const toolCallId = 'call-outside'
        controller.enqueue({ type: 'start', messageId })
        if (!answered) {
          controller.enqueue({
            type: 'tool-input-available',
            toolCallId,
            toolName: 'mcp__linear__create_issue',
            input: { title: 'Pricing page overflows on mobile' },
            dynamic: true
          })
          controller.enqueue({
            type: 'tool-approval-request',
            approvalId: 'approval-outside',
            toolCallId
          })
          controller.enqueue({ type: 'finish', finishReason: 'tool-calls' })
          controller.close()
          return
        }
        if ('approval' in answered && answered.approval?.approved) {
          controller.enqueue({
            type: 'tool-output-available',
            toolCallId,
            output: { content: [{ type: 'text', text: 'Created DES-12' }] },
            dynamic: true
          })
          enqueueText(controller, 'Filed DES-12.')
        } else {
          controller.enqueue({ type: 'tool-output-denied', toolCallId })
          enqueueText(controller, 'I did not file it.')
        }
      }
    })
  }

  /** Streams 40 lines (2 for a short one), waits to be continued, then streams 40 more. */
  function pausedReply(messageId: string, short: boolean): ReadableStream<Chunk> {
    const beforePause = short ? 2 : 40
    return new ReadableStream<Chunk>({
      start(controller) {
        controller.enqueue({ type: 'start', messageId })
        controller.enqueue({ type: 'text-start', id: 'text-1' })
        let line = 0
        const streamLines = (until: number, done: () => void) => {
          const timer = setInterval(() => {
            controller.enqueue({ type: 'text-delta', id: 'text-1', delta: `Line ${line}\n\n` })
            if (++line < until) return
            clearInterval(timer)
            done()
          }, 20)
        }
        streamLines(beforePause, () => {
          env.whenContinued(() =>
            streamLines(beforePause + 40, () => {
              controller.enqueue({ type: 'text-end', id: 'text-1' })
              controller.enqueue({ type: 'finish', finishReason: 'stop' })
              controller.close()
            })
          )
        })
      }
    })
  }

  function reply(text: string, messageId: string): ReadableStream<Chunk> {
    const normalized = text.toLowerCase()
    const tool = normalized.includes('frame') || normalized.includes('rectangle')
    return new ReadableStream<Chunk>({
      start(controller) {
        controller.enqueue({ type: 'start', messageId })
        if (tool) enqueueToolCall(controller, messageId)
        if (normalized.includes('reasoning')) enqueueReasoning(controller)
        if (normalized.includes('multiple parts')) {
          enqueueMultipleTextParts(controller)
          return
        }
        let response = `I'll help you with: "${text}". Here's a mock response.`
        if (tool) response = 'Created a frame called "Card".'
        else if (normalized.includes('unsafe markdown')) {
          response = `[unsafe](javascript:alert(1)) ![embedded](data:image/svg+xml,<svg onload=alert(1)></svg>) ![approved](${env.origin}/assets/approved.png) ![unapproved](https://example.com/unapproved.png) ![insecure](http://example.com/insecure.png) [safe](https://openpencil.dev)`
        } else if (normalized.includes('markdown table')) {
          response = [
            'The button now has these states:',
            '',
            '| State | Look |',
            '| --- | --- |',
            '| Default | Burnt orange `#c2410c` with the soft glow |',
            '| Hover | Brighter `#ea580c` with a bigger glow |',
            '| Disabled | Muted `#374151` with grey text |',
            '',
            '- [x] Variants created',
            '- [ ] Checked in preview',
            '',
            'See [the guide](https://openpencil.dev/guide).'
          ].join('\n')
        } else if (normalized.includes('code block')) {
          response = '```typescript\nconst greeting = "Hello"\n```'
        }
        enqueueText(controller, response)
      }
    })
  }

  return () => ({
    async sendMessages({ messages }) {
      const lastUser = messages.findLast((message) => message.role === 'user')
      const textPart = lastUser?.parts.find((part) => part.type === 'text')
      const text = textPart?.type === 'text' ? textPart.text : ''
      const messageId = `mock-msg-${++messageCounter}`
      const normalized = text.toLowerCase()
      env.record(text)
      // The stream carries loose chunks, which the chat validates as it reads them.
      if (normalized.includes('outside tool')) return outsideToolReply(messages, messageId) as never
      if (normalized.includes('expired key')) {
        return new ReadableStream<Chunk>({
          start(controller) {
            controller.enqueue({ type: 'error', errorText: 'API key expired.' })
            controller.close()
          }
        }) as never
      }
      if (normalized.includes('missing agent')) throw new Error('Mock agent unavailable')
      // Fails the first time only, before any reply, as a dropped connection does.
      if (normalized.includes('flaky request') && !flakyFailed) {
        flakyFailed = true
        throw new Error('Mock connection dropped')
      }
      if (normalized.includes('paused stream') || normalized.includes('paused short stream')) {
        return pausedReply(messageId, normalized.includes('short')) as never
      }
      return reply(text, messageId) as never
    },
    async reconnectToStream() {
      return null
    }
  })
}
