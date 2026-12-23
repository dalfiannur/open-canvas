import type { Page } from '@playwright/test'

import type { Vector } from '@open-pencil/scene-graph/primitives'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { setDesignIssuesOnCanvas } from '#tests/helpers/design-check'

const editor = useEditorSetupWithClear('/?test&no-rulers')

const CARD = { x: 80, y: 120, width: 320, height: 200 }
/** Where the Close button's marker sits at zoom 1: just outside its top-right corner. */
const CLOSE_BUTTON = { x: 340, y: 140, width: 24, height: 20 }
const CLOSE_MARKER = {
  x: CARD.x + CLOSE_BUTTON.x + CLOSE_BUTTON.width + 12,
  y: CARD.y + CLOSE_BUTTON.y - 12
}

interface Scene {
  cardId: string
  captionId: string
  closeId: string
  swatchId: string
}

function buildScene(page: Page): Promise<Scene> {
  return page.evaluate(
    ({ card, close }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Open Canvas store not initialized')
      store.state.zoom = 1
      store.state.panX = 0
      store.state.panY = 0
      const pageId = store.state.currentPageId
      const white = { r: 1, g: 1, b: 1, a: 1 }
      const brand = { r: 0.23, g: 0.51, b: 0.96, a: 1 }
      store.graph.addCollection({
        id: 'check-colors',
        name: 'Colors',
        modes: [{ modeId: 'light', name: 'Light' }],
        defaultModeId: 'light',
        variableIds: []
      })
      store.graph.addVariable({
        id: 'check-brand',
        name: 'Colors/Brand/500',
        type: 'COLOR',
        collectionId: 'check-colors',
        valuesByMode: { light: brand },
        description: '',
        hiddenFromPublishing: false
      })
      const frame = store.graph.createNode('FRAME', pageId, {
        name: 'Card',
        ...card,
        fills: [{ type: 'SOLID', color: white, visible: true, opacity: 1 }]
      })
      const caption = store.graph.createNode('TEXT', frame.id, {
        name: 'Caption',
        x: 24,
        y: 24,
        width: 200,
        height: 24,
        text: 'Pale caption',
        fontSize: 16,
        fills: [
          { type: 'SOLID', color: { r: 0.82, g: 0.82, b: 0.82, a: 1 }, visible: true, opacity: 1 }
        ]
      })
      const swatch = store.graph.createNode('RECTANGLE', frame.id, {
        name: 'Swatch',
        x: 24,
        y: 80,
        width: 96,
        height: 64,
        fills: [{ type: 'SOLID', color: brand, visible: true, opacity: 1 }]
      })
      const closeButton = store.graph.createNode('FRAME', frame.id, {
        name: 'Close button',
        ...close,
        fills: [{ type: 'SOLID', color: white, visible: true, opacity: 1 }]
      })
      store.clearSelection()
      store.requestRender()
      return {
        cardId: frame.id,
        captionId: caption.id,
        closeId: closeButton.id,
        swatchId: swatch.id
      }
    },
    { card: CARD, close: CLOSE_BUTTON }
  )
}

function lintPanel(page: Page) {
  return page.getByRole('region', { name: 'Lint' })
}

async function openLint(page: Page) {
  await page.getByRole('tab', { name: /^Lint/ }).click()
  await expect(lintPanel(page).getByText('Low text contrast')).toBeVisible()
}

function highlightedNode(page: Page) {
  return page.evaluate(
    () => window.openPencil?.getStore?.().state.designIssues?.highlight?.nodeId ?? null
  )
}

/** Checks settle shortly after edits; markers exist once the check has published them. */
async function waitForMarkers(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => window.openPencil?.getStore?.().state.designIssues?.markers.length ?? 0)
    )
    .toBeGreaterThan(0)
  await page.evaluate(() => new Promise(requestAnimationFrame))
}

/**
 * Markers are drawn a frame after the check publishes them, so the pointer keeps moving over the
 * marker, as a person's would, until the canvas reports it under the pointer.
 */
async function hoverMarker(point: Vector) {
  let nudge = 0
  await expect
    .poll(async () => {
      nudge = nudge === 0 ? 1 : 0
      await editor.canvas.hover(point.x + nudge, point.y)
      return editor.page.evaluate(
        () => window.openPencil?.getStore?.().state.designIssues?.hoveredMarkerKey ?? null
      )
    })
    .not.toBeNull()
}

function selectedIds(page: Page) {
  return page.evaluate(() => [...(window.openPencil?.getStore?.().state.selectedIds ?? [])])
}

test.afterEach(async () => {
  await editor.page.getByRole('tab', { name: 'Design' }).click()
  // The editor page is shared, so each test starts from a fresh profile's markers-off default.
  await setDesignIssuesOnCanvas(editor.page, false)
})

test('Canvas markers explain themselves on hover and open Lint on click', async () => {
  const scene = await buildScene(editor.page)
  await setDesignIssuesOnCanvas(editor.page, true)
  await waitForMarkers(editor.page)

  await hoverMarker(CLOSE_MARKER)
  const tooltip = editor.page.getByTestId('issue-marker-tooltip')
  await expect(tooltip).toContainText('Close button')
  await expect(tooltip).toContainText('Small touch target')
  await expect.poll(() => highlightedNode(editor.page)).toBe(scene.closeId)
  await editor.canvas.waitForRender()
  const canvas = await editor.canvas.canvas.boundingBox()
  if (!canvas) throw new Error('Canvas has no bounding box')
  expect(
    // The tooltip fades in on the page's real clock: the shot takes it once shown.
    await editor.page.screenshot({
      clip: { x: canvas.x + 60, y: canvas.y + 100, width: 640, height: 260 },
      animations: 'disabled'
    })
  ).toMatchSnapshot('design-check-marker-hover.png')

  await editor.canvas.click(CLOSE_MARKER.x, CLOSE_MARKER.y)
  await expect(tooltip).toHaveCount(0)
  await expect.poll(() => selectedIds(editor.page)).toEqual([scene.closeId])
  await expect(editor.page.getByRole('tab', { name: /^Lint/ })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(lintPanel(editor.page).locator(`[data-node-id="${scene.closeId}"]`)).toBeVisible()
})

/** Edge pins sit this far inside the canvas, leaving room for the chevron they point with. */
const EDGE_PIN_INSET = 12

/**
 * Where the edge pin for a layer off screen sits, following the canvas: the ray from the
 * viewport center toward the layer, where it leaves the inset viewport.
 */
function edgePinCenter(width: number, height: number, target: Vector): Vector {
  const center = { x: width / 2, y: height / 2 }
  const dx = target.x - center.x
  const dy = target.y - center.y
  const length = Math.hypot(dx, dy)
  const halfWidth = width / 2 - EDGE_PIN_INSET
  const halfHeight = height / 2 - EDGE_PIN_INSET
  const t = Math.min(
    dx === 0 ? Infinity : (halfWidth * length) / Math.abs(dx),
    dy === 0 ? Infinity : (halfHeight * length) / Math.abs(dy)
  )
  const point = { x: center.x + (dx / length) * t, y: center.y + (dy / length) * t }
  // The pill is 16px wide and stays inside the inset viewport.
  return {
    x: Math.min(Math.max(point.x, EDGE_PIN_INSET + 8), width - EDGE_PIN_INSET - 8),
    y: Math.min(Math.max(point.y, EDGE_PIN_INSET + 8), height - EDGE_PIN_INSET - 8)
  }
}

test('Issues off screen are pinned to the canvas edge and lead to the nearest most severe one', async () => {
  const scene = await buildScene(editor.page)
  await setDesignIssuesOnCanvas(editor.page, true)
  await openLint(editor.page)
  const canvas = await editor.canvas.canvas.boundingBox()
  if (!canvas) throw new Error('Canvas has no bounding box')
  // Pan the card off the left edge; the caption's contrast error is the most severe issue.
  const panX = -1000
  await editor.page.evaluate((x) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    store.state.panX = x
    store.requestRender()
  }, panX)
  await waitForMarkers(editor.page)
  const caption = { x: CARD.x + 24 + 100 + panX, y: CARD.y + 24 + 12 }
  const pin = edgePinCenter(canvas.width, canvas.height, caption)

  await hoverMarker(pin)
  const tooltip = editor.page.getByTestId('issue-marker-tooltip')
  await expect(tooltip).toContainText('Off screen to the left')
  await expect(tooltip).toContainText('Low text contrast')
  await editor.canvas.waitForRender()
  expect(
    await editor.page.screenshot({
      clip: { x: canvas.x, y: canvas.y + pin.y - 20, width: 33, height: 40 }
    })
  ).toMatchSnapshot('design-check-edge-pin-hover.png')

  await editor.canvas.click(pin.x, pin.y)
  await expect.poll(() => selectedIds(editor.page)).toEqual([scene.captionId])
  await expect
    .poll(() => editor.page.evaluate(() => window.openPencil?.getStore?.().state.panX ?? 0))
    .toBeGreaterThan(panX)
  await expect(lintPanel(editor.page).locator(`[data-node-id="${scene.captionId}"]`)).toBeVisible()
})

/** Sixty small notes in a grid, far enough apart that each one's marker can be clicked. */
const NOTE = { columns: 6, gapX: 100, gapY: 50, width: 40, height: 10, left: 40, top: 60 }

/** Adds the notes at zoom 1 and returns their ids in order; each is too small to read. */
function addNotes(page: Page): Promise<string[]> {
  return page.evaluate((note) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Open Canvas store not initialized')
    store.state.zoom = 1
    store.state.panX = 0
    store.state.panY = 0
    return Array.from(
      { length: 60 },
      (_, index) =>
        store.graph.createNode('TEXT', store.state.currentPageId, {
          name: `Note ${index + 1}`,
          text: 'Note',
          fontSize: 8,
          x: note.left + (index % note.columns) * note.gapX,
          y: note.top + Math.floor(index / note.columns) * note.gapY,
          width: note.width,
          height: note.height
        }).id
    )
  }, NOTE)
}

test('A marker opens an issue past the rows its group shows at first', async () => {
  const lastNoteId = (await addNotes(editor.page)).at(-1)
  await setDesignIssuesOnCanvas(editor.page, true)
  await waitForMarkers(editor.page)

  // The sixtieth note's row is past the fifty its group lists at first.
  const last = 59
  const marker = {
    x: NOTE.left + (last % NOTE.columns) * NOTE.gapX + NOTE.width + 12,
    y: NOTE.top + Math.floor(last / NOTE.columns) * NOTE.gapY - 12
  }
  await hoverMarker(marker)
  await editor.canvas.click(marker.x, marker.y)

  await expect(editor.page.getByRole('tab', { name: /^Lint/ })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(lintPanel(editor.page).locator(`[data-node-id="${lastNoteId}"]`)).toBeInViewport()
})
