import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import type { evaluateDesignJSX } from '@/app/code/sandbox/evaluate'
import { SANDBOX_RESULT } from '@/app/code/sandbox/schema'

import { until } from '#tests/helpers/components/app/shell'
import {
  stubSandboxFrame,
  stubScriptImports,
  type SandboxFrames
} from '#tests/helpers/components/code/sandbox'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'

type Evaluate = typeof evaluateDesignJSX

let evaluate: Evaluate
let frames: SandboxFrames

beforeAll(async () => {
  installDom()
  stubScriptImports()
  ;({ evaluateDesignJSX: evaluate } = await import('@/app/code/sandbox/evaluate'))
  frames = stubSandboxFrame()
})
afterEach(() => {
  frames.mode = 'run'
})
afterAll(async () => {
  frames.restore()
  await uninstallDom()
})

test('evaluates JSX into plain inert data', async () => {
  const result = await evaluate('<Frame w={320} fill={solid("#fff")}><Text>Hello</Text></Frame>')

  expect(result).toEqual({
    ok: true,
    roots: [
      {
        type: 'frame',
        props: {
          w: 320,
          fill: { __openPencilHelper: 'solid', args: ['#fff'] }
        },
        children: [{ type: 'text', props: {}, children: ['Hello'], source: 1 }],
        source: 1
      }
    ],
    collections: [],
    lineOffset: 0
  })
})

test('supports local constants, function components, arrays, and conditionals', async () => {
  const result = await evaluate(
    `const colors = { surface: '#fff' }
const Card = ({ title, visible }) => (
  <Frame fill={colors.surface}>
    {visible ? <Text>{title}</Text> : null}
    {[1, 2].map((item) => <Text>{item}</Text>)}
  </Frame>
)
return <Card title="Hello" visible />`
  )

  // Elements carry the line they were written on; the offset maps it to the source.
  expect(result).toEqual({
    ok: true,
    roots: [
      {
        type: 'frame',
        props: { fill: '#fff' },
        children: [
          { type: 'text', props: {}, children: ['Hello'], source: 4 },
          { type: 'text', props: {}, children: [1], source: 5 },
          { type: 'text', props: {}, children: [2], source: 5 }
        ],
        source: 3
      }
    ],
    collections: [],
    lineOffset: 0
  })
})

test('writes each defineVars() collection once, with the modes defineMode() adds', async () => {
  const result = await evaluate(
    `const theme = defineVars('Theme', { Page: '#ffffff', Text: '#111111' }, { mode: 'Light' })
const dark = defineMode(theme, 'Dark', { Page: '#111111', Text: theme.Page })
return <Frame mode={dark} fill={theme.Page}><Text color={designVar('Ink')}>Hello</Text></Frame>`
  )
  expect(result.ok).toBe(true)
  if (!result.ok) return
  expect(result.collections).toEqual([
    {
      collection: 'Theme',
      values: { Page: '#ffffff', Text: '#111111' },
      options: { mode: 'Light' },
      modes: [
        {
          mode: 'Dark',
          values: { Page: '#111111', Text: { __openPencilHelper: 'variable', args: [0, 'Page'] } }
        }
      ]
    }
  ])
  expect(result.roots[0]).toMatchObject({
    type: 'frame',
    props: {
      mode: { __openPencilHelper: 'mode', args: [0, 'Dark'] },
      fill: { __openPencilHelper: 'variable', args: [0, 'Page'] }
    }
  })
})

test('numbers each ref() so a layer and the ends that refer to it share it', async () => {
  const result = await evaluate(
    `const left = ref()
const right = ref()
return <Frame>
  <Frame name="Card" ref={left} />
  <Frame name="Card" ref={right} />
  <Connector from={left} to={right} />
</Frame>`
  )
  expect(result.ok).toBe(true)
  if (!result.ok) return
  const ref = (number: number) => ({ __openPencilHelper: 'ref', args: [number] })
  expect(result.roots[0]).toMatchObject({
    children: [
      { props: { ref: ref(1) } },
      { props: { ref: ref(2) } },
      { type: 'connector', props: { from: ref(1), to: ref(2) } }
    ]
  })
})

test('supports multiple roots through fragments', async () => {
  const result = await evaluate('<><Rectangle name="One" /><Ellipse name="Two" /></>')
  expect(result).toEqual({
    ok: true,
    roots: [
      { type: 'rectangle', props: { name: 'One' }, children: [], source: 1 },
      { type: 'ellipse', props: { name: 'Two' }, children: [], source: 1 }
    ],
    collections: [],
    lineOffset: 0
  })
})

test('evaluates behaviour parts named through their namespace', async () => {
  const result = await evaluate('<Switch.Root name="Toggle"><Switch.Thumb /></Switch.Root>')
  expect(result).toMatchObject({
    ok: true,
    roots: [{ type: 'Switch.Root', children: [{ type: 'Switch.Thumb' }] }]
  })
})

test('rejects oversized source and output', async () => {
  expect(await evaluate('<Text>too large</Text>', { sourceBytes: 4 })).toEqual({
    ok: false,
    error: 'Design JSX source is too large.'
  })
  expect(await evaluate('<Text>{"x".repeat(100)}</Text>', { outputBytes: 20 })).toEqual({
    ok: false,
    error: 'Design JSX output is too large.'
  })
  expect(
    await evaluate('<Frame>{Array.from({ length: 10 }, (_, i) => <Text>{i}</Text>)}</Frame>', {
      arrayLength: 5
    })
  ).toEqual({ ok: false, error: 'Design JSX output contains an array that is too long.' })
})

test('runs nothing for source that is too large, and a frame is gone once a run ends', async () => {
  const before = frames.requests.length
  await evaluate('<Text>too large</Text>', { sourceBytes: 4 })
  expect(frames.requests.length).toBe(before)
  await evaluate('<Frame />')
  expect(frames.attached()).toBe(0)
})

test('gives up on a frame that never becomes ready, and on one that never answers', async () => {
  frames.mode = 'silent'
  expect(await evaluate('<Frame />', { readyTimeoutMs: 30 })).toEqual({
    ok: false,
    error: 'Design JSX sandbox did not become ready.'
  })
  expect(frames.attached()).toBe(0)

  frames.mode = 'ignore-requests'
  expect(await evaluate('<Frame />', { timeoutMs: 30 })).toEqual({
    ok: false,
    error: 'Design JSX execution timed out.'
  })
  expect(frames.attached()).toBe(0)
})

test('takes a result only from its own frame, for its own request', async () => {
  frames.mode = 'ignore-requests'
  const before = frames.requests.length
  const pending = evaluate('<Frame />', { timeoutMs: 200 })
  await until(() => frames.requests.length > before)
  const forged = (id: string) => ({
    type: SANDBOX_RESULT,
    id,
    ok: true as const,
    value: { type: 'frame', props: { name: 'Forged' }, children: [] },
    collections: []
  })
  const { id } = frames.requests.at(-1) ?? { id: '' }
  frames.post(forged(id), { source: window })
  frames.post(forged(id), { origin: 'http://localhost' })
  frames.post(forged('another request'))
  expect(await pending).toEqual({ ok: false, error: 'Design JSX execution timed out.' })
})

test('reports the blank lines before the code, which elements count their lines after', async () => {
  expect(await evaluate('\n\n<Frame />')).toEqual({
    ok: true,
    roots: [{ type: 'frame', props: {}, children: [], source: 1 }],
    collections: [],
    lineOffset: 2
  })
})
