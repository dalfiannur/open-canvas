import { deflateSync } from 'fflate'

import { writeFigArchive } from '@open-pencil/fig'
import {
  createNodeChangesMessage,
  encodeMessage,
  getSchemaBytes,
  initCodec
} from '@open-pencil/kiwi/fig/codec'

/** A 3 × 2 PNG, as a `.fig` thumbnail holds one. */
export const THUMBNAIL_PNG = Uint8Array.fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg=='
)

/** A `.fig` archive of an empty document with `THUMBNAIL_PNG` as its thumbnail. */
export async function figWithThumbnail(): Promise<Uint8Array> {
  await initCodec()
  return writeFigArchive({
    schemaDeflated: deflateSync(getSchemaBytes()),
    kiwiData: encodeMessage(createNodeChangesMessage(0, 0, [])),
    thumbnailPNG: THUMBNAIL_PNG,
    metaJSON: '{}'
  })
}
