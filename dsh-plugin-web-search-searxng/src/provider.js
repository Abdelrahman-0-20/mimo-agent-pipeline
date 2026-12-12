/**
 * The SearXNG search provider factory — pure logic with injected I/O so
 * tests run against a fake fetch without touching the network.
 * @module dsh-plugin-web-search-searxng/provider
 */
import { SEARXNG_PROVIDER_ID, buildSearchUrl, mapSearxngResponse } from './response.js'

/** Picker description: what this provider suits and what it costs. */
const DESCRIPTION = {
  en: 'Queries a local SearXNG meta-search instance (Google/Bing/DuckDuckGo behind the scenes). Free and unlimited: no API key, no per-query billing. Requires the local SearXNG container to be running.',
  zh: '查询本地 SearXNG 元搜索实例（后台聚合 Google/Bing/DuckDuckGo）。免费无限制：无需 API Key、无按次计费。需要本地 SearXNG 容器处于运行状态。',
}

/**
 * Build the provider object the ctx.web registry accepts.
 * @param {{ baseURL: string, count: number, timeoutMs: number, language: string,
 *           fetchImpl: typeof fetch, makeError: (message: string) => Error }} deps - config plus injected I/O.
 * @returns {{ id: string, title: string, description: object, available: () => boolean,
 *            search: (request: { query: string, maxResults?: number }, signal?: AbortSignal) => Promise<object> }} the provider.
 */
export function createSearxngProvider({ baseURL, count, timeoutMs, language, fetchImpl, makeError }) {
  return {
    id: SEARXNG_PROVIDER_ID,
    title: 'SearXNG',
    description: DESCRIPTION,
    available() {
      return typeof baseURL === 'string' && URL.canParse(baseURL)
    },
    async search(request, signal) {
      if (!URL.canParse(baseURL)) throw makeError('SearXNG baseURL is not a valid URL: ' + baseURL)
      const wanted = Number.isFinite(request.maxResults) && request.maxResults > 0
        ? Math.min(count, request.maxResults)
        : count
      const url = buildSearchUrl({ baseURL, query: request.query, count: wanted, language })
      const signals = [AbortSignal.timeout(timeoutMs)]
      if (signal !== undefined) signals.push(signal)
      const composed = signals.length > 1 ? AbortSignal.any(signals) : signals[0]

      let response
      try {
        response = await fetchImpl(url, {
          signal: composed,
          headers: { accept: 'application/json' },
        })
      } catch (error) {
        if (signal !== undefined && signal.aborted) throw error
        throw makeError('SearXNG request failed: ' + (error instanceof Error ? error.message : String(error)))
      }
      if (!response.ok) throw makeError('SearXNG responded with HTTP ' + response.status)

      let body
      try {
        body = await response.json()
      } catch (error) {
        if (signal !== undefined && signal.aborted) throw error
        throw makeError('SearXNG returned a non-JSON body')
      }
      return mapSearxngResponse(body, request.maxResults, makeError)
    },
  }
}
