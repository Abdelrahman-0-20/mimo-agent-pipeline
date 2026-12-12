/**
 * Brave Search API provider — pure logic with injected I/O.
 * Free tier: 2,000 queries/month; authentication via X-Subscription-Token.
 * @module dsh-plugin-web-search/brave
 */

/** Registry id of the Brave provider. */
export const BRAVE_PROVIDER_ID = 'brave'

/** Picker description: what this provider suits and what it costs. */
const DESCRIPTION = {
  en: 'Queries the Brave Search API directly (requires BRAVE_SEARCH_API_KEY; free tier is 2,000 queries per month). Independent of the local container.',
  zh: '直接查询 Brave Search API（需要 BRAVE_SEARCH_API_KEY；免费额度每月 2,000 次）。与本地容器相互独立。',
}

/**
 * Build the Brave web-search endpoint for one query.
 * @param {{ baseURL: string, query: string, count?: number, language?: string }} options - search options.
 * @returns {URL} endpoint with q/count/search_lang params.
 */
export function buildBraveUrl({ baseURL, query, count, language }) {
  const base = String(baseURL).replace(/\/+$/, '')
  const url = new URL(base + '/web/search')
  url.searchParams.set('q', String(query))
  if (Number.isFinite(count) && count > 0) url.searchParams.set('count', String(count))
  if (typeof language === 'string' && language !== '') url.searchParams.set('search_lang', language)
  return url
}

/**
 * Project an untrusted Brave response body into the web seam's search result.
 * @param {unknown} body - untrusted response JSON.
 * @param {number | undefined} maxResults - request-layer bound applied here.
 * @param {(message: string) => Error} makeError - builds the provider-level failure.
 * @returns {{ content?: string, sources: readonly object[], truncated: false }} the portable result.
 * @throws when the body has no usable web.results array.
 */
export function mapBraveResponse(body, maxResults, makeError) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw makeError('Brave Search returned an invalid response body')
  }
  const web = body.web
  if (web === null || typeof web !== 'object' || !Array.isArray(web.results)) {
    throw makeError('Brave Search returned an invalid response body')
  }
  const sources = []
  for (const item of web.results) {
    if (item === null || typeof item !== 'object') continue
    if (typeof item.url !== 'string' || item.url === '') continue
    const source = { url: item.url }
    if (typeof item.title === 'string' && item.title !== '') source.title = item.title
    if (typeof item.description === 'string' && item.description !== '') {
      source.snippet = item.description.slice(0, 500)
      if (item.description.length > 500) source.summary = item.description.slice(0, 2000)
    }
    const publishedAt = publishedAtOf(item.page_age)
    if (publishedAt !== undefined) source.publishedAt = publishedAt
    sources.push(source)
    if (maxResults !== undefined && sources.length >= maxResults) break
  }
  if (web.results.length > 0 && sources.length === 0) {
    throw makeError('Brave Search response contained no usable results')
  }
  return { sources, truncated: false }
}

/**
 * Normalize Brave's page_age (ISO string) to a publication timestamp.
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
 * Build the Brave provider object the ctx.web registry accepts.
 * @param {{ baseURL: string, count: number, timeoutMs: number, language: string,
 *           apiKeyEnv: string, fetchImpl: typeof fetch, env: Record<string, string | undefined>,
 *           makeError: (message: string) => Error }} deps - config plus injected I/O.
 * @returns {object} the provider.
 */
export function createBraveProvider({ baseURL, count, timeoutMs, language, apiKeyEnv, fetchImpl, env, makeError }) {
  const readKey = () => {
    const key = env[apiKeyEnv]
    return typeof key === 'string' && key.trim() !== '' ? key.trim() : undefined
  }
  return {
    id: BRAVE_PROVIDER_ID,
    title: 'Brave Search',
    description: DESCRIPTION,
    available() {
      return typeof baseURL === 'string' && URL.canParse(baseURL) && readKey() !== undefined
    },
    async search(request, signal) {
      if (!URL.canParse(baseURL)) throw makeError('Brave baseURL is not a valid URL: ' + baseURL)
      const key = readKey()
      if (key === undefined) {
        throw makeError('Brave Search API key missing — set the ' + apiKeyEnv + ' environment variable')
      }
      const wanted = Number.isFinite(request.maxResults) && request.maxResults > 0
        ? Math.min(count, request.maxResults)
        : count
      const url = buildBraveUrl({ baseURL, query: request.query, count: wanted, language })
      const signals = [AbortSignal.timeout(timeoutMs)]
      if (signal !== undefined) signals.push(signal)
      const composed = signals.length > 1 ? AbortSignal.any(signals) : signals[0]

      let response
      try {
        response = await fetchImpl(url, {
          signal: composed,
          headers: { accept: 'application/json', 'x-subscription-token': key },
        })
      } catch (error) {
        if (signal !== undefined && signal.aborted) throw error
        throw makeError('Brave Search request failed: ' + (error instanceof Error ? error.message : String(error)))
      }
      if (response.status === 401 || response.status === 403) {
        throw makeError('Brave Search rejected the API key (HTTP ' + response.status + ')')
      }
      if (response.status === 429) {
        throw makeError('Brave Search rate limit reached (HTTP 429) — free tier allows 2,000 queries per month')
      }
      if (!response.ok) throw makeError('Brave Search responded with HTTP ' + response.status)

      let body
      try {
        body = await response.json()
      } catch (error) {
        if (signal !== undefined && signal.aborted) throw error
        throw makeError('Brave Search returned a non-JSON body')
      }
      return mapBraveResponse(body, request.maxResults, makeError)
    },
  }
}
