import { vi } from 'bun:test'

import * as tauriFs from '@tauri-apps/plugin-fs'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { asDouble } from '@open-pencil/test-support/doubles'

import type { EditorStore } from '@/app/editor/session'
import * as tauriEnv from '@/app/tauri/env'

/** Counts every write of every disk, so no two files of a run share a modification time. */
let clock = 0

export interface LibraryDisk {
  /** The files on the computer, by absolute path. */
  readonly files: Map<string, { bytes: Uint8Array; modified: number }>
  /**
   * Makes `editor`'s document a file at `path`, as Save As does on the desktop: saving writes
   * the document's FIG there, so a library published from it is found by the files it lives in.
   */
  saveAs(editor: EditorStore, path: string): Promise<void>
}

/**
 * The desktop's disk in memory, for the library files a document finds its libraries in: the app
 * runs as the desktop one, and the file reads it makes are answered from `files`. Undone by
 * `vi.restoreAllMocks()`.
 */
export function mockLibraryDisk(): LibraryDisk {
  vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
  const files: LibraryDisk['files'] = new Map()
  const file = (path: string) => {
    const found = files.get(path)
    if (!found) throw new Error(`No such file: ${path}`)
    return found
  }
  vi.spyOn(tauriFs, 'stat').mockImplementation(async (path) => {
    const found = file(String(path))
    return asDouble<Awaited<ReturnType<typeof tauriFs.stat>>>({
      mtime: new Date(found.modified),
      size: found.bytes.byteLength
    })
  })
  vi.spyOn(tauriFs, 'readFile').mockImplementation(async (path) => file(String(path)).bytes.slice())
  const write = (path: string, bytes: Uint8Array) => files.set(path, { bytes, modified: ++clock })
  return {
    files,
    async saveAs(editor, path) {
      await initCodec()
      editor.getDocumentFilePath = () => path
      editor.hasWritableSource = () => true
      editor.saveFigFile = async () => {
        write(path, await exportFigFile(editor.graph))
        return true
      }
      await editor.saveFigFile()
    }
  }
}
