import { CommunityLibraryCatalog } from '@/app/libraries/catalog/community'
import type { CommunityLibraryServer } from '@/app/libraries/catalog/community'

import { communityKit, communityObjectsPath } from '#tests/helpers/libraries/community'

const API = 'https://cloud.example.com/api'

/**
 * The community gallery as the official Cloud server answers it, publishing `shadcn-ui` with one
 * component: read through the catalog the app registers. `unanswered` holds the file addresses
 * the gallery had no answer for.
 */
export async function communityGallery(): Promise<{
  catalog: CommunityLibraryCatalog
  unanswered: string[]
}> {
  const { bytes, checksum, library } = await communityKit()
  const unanswered: string[] = []
  const server: CommunityLibraryServer = {
    apiURL: API,
    client: {
      listCommunityLibraries: async () => [library],
      getCommunityLibrary: async () => ({
        library,
        checksum,
        byteSize: bytes.byteLength,
        download: {
          url: 'https://storage.example.com/private',
          method: 'GET',
          headers: {},
          expiresAt: '2027-01-01T00:00:00.000Z'
        }
      })
    }
  }
  const catalog = new CommunityLibraryCatalog({
    connect: async () => server,
    objectFetch: async (url) => {
      const address = new URL(url)
      if (
        address.pathname === communityObjectsPath(new URL(API).pathname) &&
        address.searchParams.get('checksum') === checksum &&
        address.searchParams.get('version') === library.versionId
      ) {
        return new Response(bytes.slice())
      }
      unanswered.push(address.pathname)
      return new Response(null, { status: 404 })
    }
  })
  return { catalog, unanswered }
}
