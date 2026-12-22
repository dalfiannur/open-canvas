import { appCredentialServices } from '@/app/settings/credentials/app'
import { credentialRef } from '@/app/settings/credentials/reference'

const BUCKET_KEY_FIELDS = ['access-key-id', 'secret-access-key']

/** Gives the S3-compatible provider's default connection its access keys. */
export async function saveBucketKeys(): Promise<void> {
  for (const field of BUCKET_KEY_FIELDS)
    await appCredentialServices.manager.set(credentialRef('s3-compatible', field, 'default'), 'key')
}

/**
 * Takes the keys back. The credential manager outlives a test, so a keys left in it reach every
 * later file of the shard, where a settings form reads them as saved.
 */
export async function forgetBucketKeys(): Promise<void> {
  for (const field of BUCKET_KEY_FIELDS)
    await appCredentialServices.manager.clear(credentialRef('s3-compatible', field, 'default'))
}
