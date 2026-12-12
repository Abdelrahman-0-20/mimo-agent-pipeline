/**
 * Pure SearXNG URL building and response projection — no imports beyond the
 * standard library, so node --test runs with zero dependencies.
 * @module dsh-plugin-web-search-searxng/response
 */

/** Registry id of the provider this package registers. */
export const SEARXNG_PROVIDER_ID = 'searxng'

/**
 * Build the SearXNG JSON search endpoint for one query.
 * @param {{ baseURL: string, query: string, count?: number, language?: string }} options - search options.
 * @returns {URL} endpoint with format=json, q, and optional count/language params.
 */
export function buildSearchUrl({ baseURL, query, count, language }) {
  const base = String(baseURL).replace(/\/+$/, '')
  const url = new URL(base + '/search')
  url.searchParams.set('format', 'json')
  url.searchParams.set('q', String(query))
  if (Number.isFinite(count) && count > 0) url.searchParams.set('count', String(count))
  if (typeof language === 'string' && language !== '') url.searchParams.set('language', language)
  return url
}

/**
 * Project one SearXNG result item into a portable citation source.
 * Invalid items are skipped: a meta-search aggregates many engines and one
 * malformed row must not fail an otherwise usable response.
 * @param {unknown} item - one element of body.results.
 * @returns {{ url: string, title?: string, snippet?: string, summary?: string, publishedAt?: string } | null} null when unusable.
 */
function projectSource(item) {
  if (item === null || typeof item !== 'object') return null
  if (typeof item.url !== 'string' || item.url === '') return null
  const source = { url: item.url }
  if (typeof item.title === 'string' && item.title !== '') source.title = item.title
  if (typeof item.content === 'string' && item.content !== '') {
    source.snippet = item.content.slice(0, 500)
    if (item.content.length > 500) source.summary = item.content.slice(0, 2000)
  }
  const publishedAt = publishedAtOf(item.publishedDate)
  if (publishedAt !== undefined) source.publishedAt = publishedAt
  return source
}

/**
 * Normalize SearXNG's publishedDate (ISO string, unix seconds, or unix ms) to ISO-8601.
 * @param {unknown} raw - the raw field.
 * @returns {string | undefined} ISO string when representable.
 */
function publishedAtOf(raw) {
  if (typeof raw === 'string' && raw.trim() !== '') {
    return Number.isNaN(Date.parse(raw)) ? undefined : raw
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const date = new Date(raw > 1e12 ? raw : raw * 1000)
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
  }
  return undefined
}

/**
 * Project an untrusted SearXNG JSON body into the web seam's search result.
 * @param {unknown} body - untrusted response JSON.
 * @param {number | undefined} maxResults - request-layer bound applied here as a cost optimization.
 * @param {(message: string) => Error} makeError - builds the provider-level failure.
 * @returns {{ content?: string, sources: readonly object[], truncated: false }} the portable result.
 * @throws when the body has no usable results array.
 */
export function mapSearxngResponse(body, maxResults, makeError) {
  if (body === null || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body.results)) {
    throw makeError('SearXNG returned an invalid response body')
  }
  const sources = []
  for (const item of body.results) {
    const source = projectSource(item)
    if (source !== null) sources.push(source)
    if (maxResults !== undefined && sources.length >= maxResults) break
  }
  if (body.results.length > 0 && sources.length === 0) {
    throw makeError('SearXNG response contained no usable results')
  }
  const result = { sources, truncated: false }
  if (Array.isArray(body.answers)) {
    const answers = body.answers.filter((answer) => typeof answer === 'string' && answer.trim() !== '')
    if (answers.length > 0) result.content = answers.join('\n')
  }
  return result
}
