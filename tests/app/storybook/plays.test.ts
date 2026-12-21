import { afterAll, describe, expect, test } from 'bun:test'

import {
  installStoryPage,
  loadPlayStories,
  STORY_THEMES
} from '#tests/helpers/components/story-plays'

installStoryPage(afterAll)
const stories = await loadPlayStories()

/** How long a story may take to mount and play, as the browser sweep gave it. */
const STORY_TIMEOUT_MS = 20_000

/**
 * The stories whose play function the window cannot run, each with why. The window has no layout
 * and loads no CSS, images, or SVG icons, so a play that measures, looks up a style, or decodes a
 * picture either fails or, over zero-sized boxes, passes without checking what it names; both
 * belong in a browser. Nothing else is skipped: a story that fails is a failure.
 */
const REKA_NOT_CLIENT =
  'needs Reka to find its splitter group and highlight items, which it skips where `isClient` was false when it loaded, as when an earlier file loads it before the window exists'

const SKIPPED: Record<string, string> = {
  'app-chat-message--with-cached-usage-in-narrow-chat':
    'reads which usage parts fit on the first line from their boxes',
  'app-chat-message--with-cached-usage-in-narrower-chat':
    'reads which usage parts fit on the first line from their boxes',
  'app-chat-message--ends-in-one-word': 'measures whether the copy button meets the text lines',
  'app-chat-message--ends-in-full-line': 'measures whether the copy button meets the text lines',
  'app-chat-message--ends-in-heading': 'measures whether the copy button meets the text lines',
  'app-chat-message--ends-in-list': 'measures whether the copy button meets the text lines',
  'app-chat-message--ends-in-code': 'measures whether the copy button meets the text lines',
  'app-chat-tool-calls--running-calls':
    'finds the turning spinner as an svg, which the window draws as an icon-* element',
  'app-cloud-portal-picture--crop': 'waits for the picture to decode, which the window never does',
  'app-cloud-portal-picture--unreadable':
    'waits for the picture to fail to decode, which the window never does',
  'design-system-layout-panel-foundation--state-matrix':
    'asserts control heights from the app stylesheet, which the window does not load',
  'vue-sdk-primitives-numberfield--state-matrix':
    'asserts the field height from the app stylesheet, which the window does not load',
  'design-system-overlays-dialog--footer-start-action':
    'compares the footer buttons’ positions, which are all zero without layout',
  'design-system-selection-picker--grid': REKA_NOT_CLIENT,
  'app-chat-tool-change--reviewable': REKA_NOT_CLIENT
}

describe('every story with a play function', () => {
  test('is found, and each skipped story still exists', () => {
    const ids = new Set(stories.map((story) => story.id))
    expect(ids.size).toBeGreaterThan(0)
    expect(Object.keys(SKIPPED).filter((id) => !ids.has(id))).toEqual([])
  })

  describe.each(STORY_THEMES)('in the %s theme', (theme) => {
    test.each(
      stories.filter((story) => !(story.id in SKIPPED)).map((story) => [story.id, story] as const)
    )(
      '%s plays',
      async (_id, story) => {
        await story.run(theme)
      },
      STORY_TIMEOUT_MS
    )

    test.skip.each(
      stories
        .filter((story) => story.id in SKIPPED)
        .map((story) => [story.id, SKIPPED[story.id]] as const)
    )('%s plays: %s', () => undefined)
  })
})
