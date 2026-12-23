import { afterEach, describe, expect, test, vi } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { BUILTIN_IO_FORMATS, IORegistry } from '@open-pencil/core/io'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createDocumentExportActions } from '@/app/document/export/create'
import * as capability from '@/app/document/io/capability'
import { toast } from '@/app/shell/ui'

afterEach(() => {
  vi.restoreAllMocks()
  toast.toasts.value = []
})

/** An export of a filled rectangle called `Export rect 1`, as a browser delivers it: a download. */
async function exportRect(formats: { format: string }[]) {
  vi.spyOn(capability, 'supportsFileSystemAccess').mockReturnValue(false)
  const editor = createEditor()
  const id = editor.createShape('RECTANGLE', 100, 100, 100, 100)
  editor.graph.updateNode(id, { name: 'Export rect 1' })
  const download = vi.fn<(bytes: Uint8Array, name: string, type: string) => void>()
  const actions = createDocumentExportActions(
    editor,
    editor.state,
    new IORegistry(BUILTIN_IO_FORMATS),
    download
  )
  try {
    await actions.exportTargets(
      formats.map(({ format }) => ({
        target: { scope: 'node' as const, nodeId: id },
        formatId: format,
        options: { scale: 1 }
      }))
    )
  } finally {
    editor.dispose()
  }
  return download
}

describe('delivering exports as downloads', () => {
  test('multiple export formats download as a single zip', async () => {
    const download = await exportRect([{ format: 'png' }, { format: 'svg' }])

    expect(download).toHaveBeenCalledTimes(1)
    expect(download.mock.calls[0]?.[1]).toBe('Export rect 1.zip')
  })

  test('a single export format downloads the file directly', async () => {
    const download = await exportRect([{ format: 'png' }])

    expect(download).toHaveBeenCalledTimes(1)
    const [bytes, name] = expectDefined(download.mock.calls[0])
    expect(name).toBe('Export rect 1@1x.png')
    expect([...bytes.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47])
  })

  test('a PPTX export setting downloads a PowerPoint file', async () => {
    const download = await exportRect([{ format: 'pptx' }])

    expect(download.mock.calls[0]?.[1]).toBe('Export rect 1.pptx')
  })

  test('a PDF export setting downloads a PDF the canvas renderer drew', async () => {
    const download = await exportRect([{ format: 'pdf' }])

    const [bytes, name] = expectDefined(download.mock.calls[0])
    expect(name).toBe('Export rect 1.pdf')
    const pdf = new TextDecoder('latin1').decode(bytes)
    expect(pdf.startsWith('%PDF-')).toBe(true)
    expect(pdf).toContain('/Creator (Open Canvas)')
  })

  test('a draw.io export setting downloads a draw.io file', async () => {
    const download = await exportRect([{ format: 'drawio' }])

    expect(download.mock.calls[0]?.[1]).toBe('Export rect 1.drawio')
  })
})
