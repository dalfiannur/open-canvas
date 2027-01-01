import * as v from 'valibot'

/** One page a web search found. */
export const searchResultSchema = v.object({
  // Only web pages: editors open it when clicked, so a `javascript:` URL must never pass.
  url: v.pipe(
    v.string(),
    v.url(),
    v.regex(/^https?:\/\//i, 'A search result links to an HTTP(S) page')
  ),
  title: v.string(),
  publishedAt: v.nullable(v.pipe(v.string(), v.isoTimestamp())),
  author: v.nullable(v.string()),
  text: v.string()
})
export type SearchResult = v.InferOutput<typeof searchResultSchema>

export const searchResponseSchema = v.object({ results: v.array(searchResultSchema) })
