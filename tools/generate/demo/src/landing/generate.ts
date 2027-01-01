import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { buildDemoBoard } from '#demo/board/build'
import { buildDemoDocument } from '#demo/build'
import { buildDemoDeck } from '#demo/deck/build'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools'

import { LANDING_DOCUMENTS, type LandingDocument } from './documents'

const OUTPUT = join(await resolveWorkspaceRoot(import.meta.dir), 'packages/docs/public/landing')

const BUILDS: Record<LandingDocument, () => Promise<Uint8Array>> = {
  tour: buildDemoDocument,
  board: buildDemoBoard,
  deck: buildDemoDeck
}

/** Writes the docs landing's documents into the site's public folder, which git ignores. */
await mkdir(OUTPUT, { recursive: true })
for (const name of Object.keys(LANDING_DOCUMENTS) as LandingDocument[]) {
  await writeFile(join(OUTPUT, LANDING_DOCUMENTS[name]), await BUILDS[name]())
}
console.info(`Wrote the landing's documents to ${OUTPUT}`)
