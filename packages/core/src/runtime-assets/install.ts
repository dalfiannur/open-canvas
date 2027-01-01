import caveatVariable from '#core-assets/CaveatVariable.woff2?url'
import interSemiBold from '#core-assets/Inter-SemiBold.ttf?url'
import interVariableItalic from '#core-assets/InterVariable-Italic.ttf?url'
import interVariable from '#core-assets/InterVariable.ttf?url'
import notoNaskhArabic from '#core-assets/NotoNaskhArabic-Regular.ttf?url'
import emojiMetrics from '#core-assets/OpenPencilEmojiMetrics-Regular.ttf?url'

/**
 * Points Core at the files it loads at run time, imported as Vite `?url` assets so a Vite build
 * serves them in development and emits them, hashed and under `base`, with the build. Importing
 * the module is the whole setup; the `openCanvas()` plugin adds it to the page, and an app that
 * loads Core behind a gate of its own imports it there instead. Its `?url` imports stay as written in
 * `dist`, so the app's Vite resolves them, the fonts through Core's `#core-assets` import.
 */
import canvasKit from '@opencanvas/canvaskit/dist/canvaskit.wasm?url'
import { setDrawIOLocator } from '@opencanvas/drawio'
import drawio from '@opencanvas/drawio/wasm/drawio.wasm?url'
import { setHTMLEngineLocator } from '@opencanvas/html-engine/styles'
import htmlEngine from '@opencanvas/html-engine/wasm/html-engine.wasm?url'

import { setCanvasKitLocator } from '#core/canvaskit'
import { fontManager } from '#core/text/font/manager'

/** Every font file in `@opencanvas/core/assets`: the bundled faces and the stand-ins. */
const FONT_URLS: Record<string, string> = {
  'CaveatVariable.woff2': caveatVariable,
  'Inter-SemiBold.ttf': interSemiBold,
  'InterVariable-Italic.ttf': interVariableItalic,
  'InterVariable.ttf': interVariable,
  'NotoNaskhArabic-Regular.ttf': notoNaskhArabic,
  'OpenPencilEmojiMetrics-Regular.ttf': emojiMetrics
}

setCanvasKitLocator(() => canvasKit)
// draw.io files are read and written by the Rust module, which loads where one is opened or saved.
setDrawIOLocator(() => drawio)
// The HTML engine applies SVG stylesheets, so it loads where SVG is imported (`loadSVGStyles`).
setHTMLEngineLocator(() => htmlEngine)
fontManager.setBundledFontLocator((file) => FONT_URLS[file] ?? `/${file}`)
