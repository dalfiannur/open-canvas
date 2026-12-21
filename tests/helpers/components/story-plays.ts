import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Glob, plugin } from 'bun'
import { reactive } from 'vue'

import { repoPath } from '@open-pencil/test-support/paths'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'

import { installDom, uninstallDom } from '#tests/helpers/components/mount'

/** The app's two themes: Storybook's theme toolbar, which `.storybook/preview.ts` follows. */
export const STORY_THEMES = ['dark', 'light'] as const
export type StoryTheme = (typeof STORY_THEMES)[number]

/** Where the stories live: the app's and the Vue SDK's. Kit stories are covered by the kit tests. */
const STORY_GLOBS = ['src/**/*.stories.ts', 'packages/vue/src/**/*.stories.ts']

const ROOT = repoPath()

/**
 * The stories import the preview as `#storybook/preview`, which Vite's alias resolves for every
 * story and the root `tsconfig.json` for the app's; Bun reads only the nearest `tsconfig.json`,
 * which for the Vue SDK's stories has no such mapping. The stories load with the path written out.
 */
plugin({
  name: 'storybook-alias',
  setup(build) {
    build.onLoad({ filter: /\.stories\.ts$/ }, async ({ path }) => ({
      contents: (await readFile(path, 'utf8')).replaceAll(
        /(from\s+)(['"])#storybook\//g,
        (_, from: string, quote: string) => `${from}${quote}${join(ROOT, '.storybook')}/`
      ),
      loader: 'ts'
    }))
  }
})

/** A story with a play function, which Storybook's index names by its id. */
export interface PlayStory {
  id: string
  /** The story's file, from the repository root. */
  file: string
  /** Runs the story as Storybook does in `theme`: loaders, mount, play, and afterEach. */
  run(theme: StoryTheme): Promise<void>
}

/** A story of CSF Next: what `meta.story()` makes, which carries its own meta and preview. */
interface FactoryStory {
  input: { play?: unknown }
  meta: { input: { title?: unknown; play?: unknown } }
  composed: { globals?: unknown; args?: Record<string, unknown> }
  run(context: {
    canvasElement: HTMLElement
    args: Record<string, unknown>
    globals: Record<string, unknown>
  }): Promise<void>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isFactoryStory(value: unknown): value is FactoryStory {
  return (
    isRecord(value) &&
    isRecord(value.input) &&
    isRecord(value.meta) &&
    isRecord(value.meta.input) &&
    isRecord(value.composed) &&
    typeof value.run === 'function'
  )
}

/**
 * Gives the page what `.storybook/preview.ts` needs when it loads: the window's `location`, which
 * app modules read when they load, the `FontFace` and `document.fonts` that registering the
 * interface font reads, and the `document.execCommand` that VueUse's clipboard copies with when
 * it has no clipboard API, which happy-dom lacks.
 */
function installPreviewGlobals(): () => void {
  const window = document.defaultView
  if (!window) throw new Error('The test window has no view')
  const faces = new Set<unknown>()
  const fonts = Object.assign(faces, {
    status: 'loaded',
    ready: Promise.resolve(faces),
    check: () => true,
    load: () => Promise.resolve([])
  })
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: (command: string) => command === 'copy'
  })
  class RegisteredFontFace {
    constructor(readonly family: string) {}
  }
  const installed = { location: window.location, FontFace: RegisteredFontFace }
  const saved = Object.entries(installed).map(
    ([name]) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const
  )
  for (const [name, value] of Object.entries(installed)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
  }
  return () => {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
  }
}

/**
 * The element the latest story mounted in. Storybook unmounts a story's app when the next story
 * runs, so the last one is still mounted, reacting to the app's state, when the file ends.
 */
let lastMountPoint: HTMLElement | undefined

/** Where a file's stories mount: one element of the page, taken out again after the run. */
function mountPoint(): HTMLElement {
  const element = document.createElement('div')
  document.body.append(element)
  lastMountPoint = element
  return element
}

/** Unmounts the story left mounted, so it no longer reacts once the page is gone. */
function unmountLastStory(): void {
  const app: unknown = Reflect.get(lastMountPoint ?? {}, '__vue_app__')
  if (isRecord(app) && typeof app.unmount === 'function') app.unmount()
  lastMountPoint = undefined
}

/** What `storybook/internal/csf` names a story's id from. */
interface IdNames {
  storyNameFromExport(exportName: string): string
  toId(title: string, name: string): string
}

/** What `storybook/preview-api` and `storybook/internal/core-events` give a story's args a channel. */
interface ArgsChannel {
  on(event: string, listener: (change: { updatedArgs: Record<string, unknown> }) => void): void
  off(event: string, listener: (change: { updatedArgs: Record<string, unknown> }) => void): void
}

function playStories(
  file: string,
  exports: Record<string, unknown>,
  { storyNameFromExport, toId }: IdNames,
  channel: ArgsChannel,
  updateArgsEvent: string
): PlayStory[] {
  return Object.entries(exports).flatMap(([name, story]) => {
    if (!isFactoryStory(story)) return []
    if (typeof story.input.play !== 'function' && typeof story.meta.input.play !== 'function') {
      return []
    }
    const title = story.meta.input.title
    if (typeof title !== 'string') throw new Error(`${file} names no title for ${name}`)
    return [
      {
        id: toId(title, storyNameFromExport(name)),
        file,
        async run(theme) {
          const canvasElement = mountPoint()
          // A story's `useArgs` asks Storybook's preview, over its channel, to change its args and
          // draw it again; the story is drawn from reactive args, so the change is made here.
          const args: Record<string, unknown> = { ...story.composed.args }
          const updateArgs = ({ updatedArgs }: { updatedArgs: Record<string, unknown> }) => {
            Object.assign(reactive(args), updatedArgs)
          }
          channel.on(updateArgsEvent, updateArgs)
          try {
            // The preview's decorators read the theme from the globals, as the toolbar sets them;
            // the accessibility sweep is Storybook's own and needs a browser, so it stays manual.
            await story.run({
              canvasElement,
              args,
              globals: {
                ...(isRecord(story.composed.globals) ? story.composed.globals : {}),
                theme,
                a11y: { manual: true }
              }
            })
          } finally {
            channel.off(updateArgsEvent, updateArgs)
            canvasElement.remove()
          }
        }
      }
    ]
  })
}

/**
 * Gives this file a page for the stories `loadPlayStories` loads, and takes it away after the
 * file's tests. Call it before loading: the stories and the preview read the page as they load,
 * and `storybook/test` keeps the `document` it finds when it first loads, so nothing here may
 * import it (`storybook/internal/csf` does) before the page exists.
 */
export function installStoryPage(afterAll: (hook: () => Promise<void>) => void): void {
  // Tests that make a tab without a page leave their editor in front, and a story with a
  // subagent then shows a Follow button that a fresh app has none of; the stories start with none.
  useActiveEditorStoreRef().value = undefined
  installDom()
  const restore = installPreviewGlobals()
  afterAll(async () => {
    unmountLastStory()
    restore()
    await uninstallDom()
  })
}

/**
 * Every story with a play function in the app and the Vue SDK, in file order. The stories import
 * the real preview, so they run with its addons, decorators, and parameters.
 */
export async function loadPlayStories(): Promise<PlayStory[]> {
  const names: IdNames = await import('storybook/internal/csf')
  const { addons } = await import('storybook/preview-api')
  const { Channel } = await import('storybook/internal/channels')
  const { UPDATE_STORY_ARGS } = await import('storybook/internal/core-events')
  const files = (
    await Promise.all(STORY_GLOBS.map((pattern) => Array.fromAsync(new Glob(pattern).scan(ROOT))))
  )
    .flat()
    .toSorted()
  // The preview's channel carries what a story asks of it; without a browser it has none, and
  // `addons.getChannel()` makes a new one that nothing hears each time it is read.
  const channel = new Channel({})
  addons.setChannel(channel)
  const stories: PlayStory[] = []
  for (const file of files) {
    const exports: unknown = await import(join(ROOT, file))
    if (!isRecord(exports)) continue
    for (const story of playStories(file, exports, names, channel, UPDATE_STORY_ARGS)) {
      stories.push(story)
    }
  }
  return stories
}
