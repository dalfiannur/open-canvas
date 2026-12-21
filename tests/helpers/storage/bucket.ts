import { documentFigKey, documentMetaKey } from '@/app/integrations/storage/namespace'

/** One request the bucket answered. */
export interface BucketRequest {
  method: string
  /** The object the request names, without the bucket. */
  key: string
  range: string | null
}

export interface MemoryBucket {
  readonly objects: Map<string, Uint8Array>
  readonly requests: BucketRequest[]
  /** Answers a request before the bucket does, as an outage or a slow object would; or leaves it to the bucket. */
  intercept:
    | ((request: BucketRequest) => Response | Promise<Response | undefined> | undefined)
    | null
  /** Puts a document and its name where the S3 adapter keeps them. */
  addDocument(id: string, bytes: Uint8Array, name: string): void
  /** The request counts of one kind of read, for what must not be downloaded whole. */
  count(method: string, key: string, ranged: boolean): number
}

const BUCKET = 'designs'

function slice(bytes: Uint8Array, range: string, key: string): Response {
  const total = bytes.byteLength
  const explicit = /^bytes=(\d+)-(\d+)$/.exec(range)
  const suffix = /^bytes=-(\d+)$/.exec(range)
  let start: number
  let end: number
  if (explicit) {
    start = Number(explicit[1])
    end = Math.min(Number(explicit[2]), total - 1)
  } else if (suffix) {
    start = total - Math.min(Number(suffix[1]), total)
    end = total - 1
  } else return new Response(null, { status: 416 })
  if (start > end) return new Response(null, { status: 416 })
  return new Response(bytes.slice(start, end + 1), {
    status: 206,
    headers: { 'Content-Range': `bytes ${start}-${end}/${total}`, 'x-key': key }
  })
}

/**
 * Replaces `fetch` with an S3 bucket held in memory, at `https://s3.example.com/designs`, that
 * lists, reads (whole and by range), writes, and deletes objects. Call the returned function to
 * put `fetch` back.
 */
export function installMemoryBucket(): { bucket: MemoryBucket; restore: () => void } {
  const original = globalThis.fetch
  const bucket: MemoryBucket = {
    objects: new Map(),
    requests: [],
    intercept: null,
    addDocument(id, bytes, name) {
      bucket.objects.set(documentFigKey(id), bytes)
      bucket.objects.set(
        documentMetaKey(id),
        new TextEncoder().encode(JSON.stringify({ name, updatedAt: '2026-01-02T03:04:05.000Z' }))
      )
    },
    count: (method, key, ranged) =>
      bucket.requests.filter(
        (request) =>
          request.method === method && request.key === key && (request.range !== null) === ranged
      ).length
  }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const key = decodeURIComponent(url.pathname.slice(`/${BUCKET}/`.length))
    const seen: BucketRequest = {
      method: request.method,
      key,
      range: request.headers.get('range')
    }
    bucket.requests.push(seen)
    const answer = await bucket.intercept?.(seen)
    if (answer) return answer

    const prefix = url.searchParams.get('prefix')
    if (url.searchParams.get('list-type') === '2' && prefix !== null) {
      const contents = [...bucket.objects]
        .filter(([name]) => name.startsWith(prefix))
        .map(
          ([name, body]) =>
            `<Contents><Key>${name}</Key><LastModified>2026-01-02T03:04:05.000Z</LastModified><Size>${body.byteLength}</Size></Contents>`
        )
      return new Response(
        `<ListBucketResult><IsTruncated>false</IsTruncated>${contents.join('')}</ListBucketResult>`,
        { headers: { 'content-type': 'application/xml' } }
      )
    }
    if (request.method === 'DELETE') {
      bucket.objects.delete(key)
      return new Response(null, { status: 204 })
    }
    if (request.method === 'PUT') {
      bucket.objects.set(key, new Uint8Array(await request.arrayBuffer()))
      return new Response(null, { status: 200, headers: { ETag: '"etag"' } })
    }
    const body = bucket.objects.get(key)
    if (!body) return new Response(null, { status: 404 })
    if (request.method === 'HEAD')
      return new Response(null, { headers: { 'Content-Length': String(body.byteLength) } })
    if (seen.range) return slice(body, seen.range, key)
    return new Response(body.slice(), { headers: { 'Content-Length': String(body.byteLength) } })
  }) as typeof fetch
  return {
    bucket,
    restore: () => {
      globalThis.fetch = original
    }
  }
}
