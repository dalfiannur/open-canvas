# Demo tour

The tour is a document of eight chapters on one page, each a section stacked top to bottom, built from `tools/generate/demo/src/document/`. The app opens its own copy, `public/demo.fig`. The docs landing opens a copy built with the site, beside a sample board and deck: `tools/generate/demo/src/landing/generate.ts` writes them to `packages/docs/public/landing/`, which git ignores, before each docs build. The tour is never generated in the browser.

## Document structure

- `theme.ts` defines the Theme and App chrome collections, each with a Dark and a Light mode. Every color in the tour, icons included, is bound to them, and `src/app/demo/theme.ts` switches the modes by name so the tour follows the app's theme.
- `callout.tsx` defines the Tip component every chapter instances. Each chapter fills its Where slot with a piece of the app from `chrome.tsx`, drawn to the dark theme's tokens with the target ringed.
- `player/` holds the player card, its artwork slot, and its controls with behaviours.
- `chapters/` holds one file per chapter. `chapters/chapter.ts` lays each out as numeral, heading, subject, and tip, and `chapters/names.ts` names each section and subject; hosts outside the app, such as the docs landing, import those names from `@open-pencil/demo-tools/chapters`.
- `src/app/demo/viewport.ts` opens the tour on the first chapter.

## Building

The tour renders design JSX through `document/icons.ts`, which serves Lucide from the bundled icon JSON, so the build needs no Iconify API.

`buildDemoDocument` (`tools/generate/demo/src/build.ts`) returns the tour's bytes. To look at a change locally, `bun run generate:demo <output.fig>` writes the tour to a file to open in the editor; `bun run generate:demo public/demo.fig` updates the app's copy.

## Shader stills

Shader fills get their still frames from `tools/generate/demo/src/shaders/stills.ts`, which draws each preset in the Playwright Chromium with WebGPU, at the size and in the encoding the editor uses (`stillFramePixels` and `stillFrameEncoding` from `@open-pencil/scene-graph`). Install the browser locally with `bunx playwright install chromium`; the docs deploy workflow installs it. Without the browser, the build skips the stills. The editor then draws the frames when the demo opens, but only in a browser with WebGPU; elsewhere those shader fills stay without a frame.
