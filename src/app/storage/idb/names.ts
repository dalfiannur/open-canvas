/** Stable names for the app's independent IndexedDB databases. */
export const DATABASES = {
  chats: 'opencanvas-chats',
  credentials: 'opencanvas-credentials',
  libraries: 'opencanvas-libraries',
  /** The library files a browser was given, by library, to read them again. */
  libraryFiles: 'opencanvas-library-files',
  localCanvas: 'opencanvas-local',
  localCanvasCovers: 'opencanvas-local-covers',
  outbox: 'opencanvas-outbox',
  recovery: 'opencanvas-recovery',
  diagnostics: 'opencanvas-diagnostics',
  skills: 'opencanvas-skills',
  /** Written and deleted once per page, to learn whether the engine stores Blobs. */
  blobProbe: 'opencanvas-blob-probe'
} as const

export type DatabaseID = keyof typeof DATABASES
