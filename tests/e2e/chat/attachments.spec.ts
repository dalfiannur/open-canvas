import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

type DroppedFile = { name: string; type: string; content: 'svg' | 'png' | 'text' }

/**
 * Drags files onto the chat transcript; `drop: false` stops at the drag, so what it shows over
 * the composer can be checked. Returns whether the page took the drag.
 */
async function dragOntoChat(
  page: Page,
  files: DroppedFile[],
  { drop = true }: { drop?: boolean } = {}
) {
  return page.getByTestId('chat-panel').evaluate(
    async (panel, { files, drop }) => {
      async function png(): Promise<Blob> {
        const canvas = new OffscreenCanvas(8, 8)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas context unavailable')
        context.fillStyle = '#08f'
        context.fillRect(0, 0, 8, 8)
        return canvas.convertToBlob({ type: 'image/png' })
      }
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="12"><rect width="24" height="12" fill="#f00"/></svg>'
      const bodies = { svg: async () => svg, png, text: async () => 'notes' }
      const transfer = new DataTransfer()
      for (const file of files) {
        const body = await bodies[file.content]()
        transfer.items.add(new File([body], file.name, { type: file.type }))
      }
      const bounds = panel.getBoundingClientRect()
      const options = {
        bubbles: true,
        cancelable: true,
        clientX: bounds.left + bounds.width / 2,
        clientY: bounds.top + 40,
        dataTransfer: transfer
      }
      panel.dispatchEvent(new DragEvent('dragenter', options))
      const accepted = !panel.dispatchEvent(new DragEvent('dragover', options))
      if (drop) panel.dispatchEvent(new DragEvent('drop', options))
      return accepted
    },
    { files, drop }
  )
}

test('images dropped anywhere on the chat attach, with SVGs drawn as PNGs', async ({
  configuredChat: chat
}) => {
  const files: DroppedFile[] = [
    { name: 'photo.png', type: 'image/png', content: 'png' },
    { name: 'icon.svg', type: 'image/svg+xml', content: 'svg' }
  ]
  expect(await dragOntoChat(chat.page, files, { drop: false })).toBe(true)
  const overlay = chat.page.locator('[data-slot="drop-overlay"]')
  await expect(overlay).toContainText('Drop images to attach')

  await dragOntoChat(chat.page, files)
  await expect(overlay).toBeHidden()
  await expect(chat.page.getByText('photo.png', { exact: true })).toBeVisible()
  await expect(chat.page.getByText('icon.png', { exact: true })).toBeVisible()
})

test('a drag that ends without leaving the chat hides the overlay at the next pointer move', async ({
  configuredChat: chat
}) => {
  const photo: DroppedFile[] = [{ name: 'photo.png', type: 'image/png', content: 'png' }]
  await dragOntoChat(chat.page, photo, { drop: false })
  const overlay = chat.page.locator('[data-slot="drop-overlay"]')
  await expect(overlay).toBeVisible()

  await chat.page.mouse.move(10, 10)
  await expect(overlay).toBeHidden()
})
