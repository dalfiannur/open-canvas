/** The provider holds no document with this id, as after someone deleted it. */
export class StorageDocumentNotFoundError extends Error {
  override readonly name = 'StorageDocumentNotFoundError'
}

/**
 * The provider cannot be reached with what this device has now, such as a bucket without its keys.
 * Work waits until the person fixes it rather than counting as failed attempts.
 */
export class StorageUnavailableError extends Error {
  override readonly name = 'StorageUnavailableError'
}
