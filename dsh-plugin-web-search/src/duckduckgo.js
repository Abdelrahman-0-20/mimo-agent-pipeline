/**
 * DuckDuckGo HTML provider — pure logic with injected I/O.
 * Best-effort by design: html.duckduckgo.com serves captchas to some clients,
 * which this provider detects and reports instead of returning empty results.
 * @module dsh-plugin-web-search/duckduckgo
 */

/** Registry id of the DuckDuckGo provider. */
export const DDG_PROVIDER_ID = 'duckduckgo'

/** Browser-like UA: the HTML endpoint rejects the default undici/Node UA. */
export const DDG_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

/** Picker description: what this provider suits and what it costs. */
const DESCRIPTION = {
  en: 'Scrapes the DuckDuckGo HTML endpoint — no API key, no quota. Captcha-prone: when DuckDuckGo challenges the client the provider reports it and failover moves on.',
  zh: '抓取 DuckDuckGo HTML 端点——无 API Key、无配额。易触发验证码：当 DuckDuckGo 挑战客户端时，提供方会明确报告并由故障转移继续。',
}

/**
 * Build the DuckDuckGo HTML search URL for one query.
 * @param {{ baseURL: string, query: string }} options - search options.
 * @returns {URL} endpoint with the q param.
 */
export function buildDdgUrl({ baseURL, query }) {
  const base = String(baseURL).replace(/\/+$/, '')
  const url = new URL(base + '/html/')
  url.searchParams.set('q', String(query))
  return url
}

/** Decode the handful of HTML entities that appear in DDG result text. */
function decodeEntities(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
}

/** Strip tags from a result fragment. */
function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
}

/**
 * Resolve a DDG href to the destination URL, following the /l/?uddg= redirect.
 * @param {string} href - the raw href.
 * @returns {string} the destination URL (or the href itself when already direct).
 */
export function resolveDdgHref(href) {
  try {
    const target = href.startsWith('//') ? 'https:' + href : href
    const parsed = new URL(target)
    if (parsed.hostname.endsWith('duckduckgo.com') && parsed.pathname.startsWith('/l/')) {
      const uddg = parsed.searchParams.get('uddg')
      if (uddg !== null && uddg !== '') return uddg
    }
    return target
  } catch {
    return href
  }
}

/**
 * Parse DuckDuckGo HTML results into the web seam's search result.
 * @param {string} html - untrusted response body.
 * @param {number | undefined} maxResults - request-layer bound applied here.
 * @param {(message: string) => Error} makeError - builds the provider-level failure.
 * @returns {{ sources: readonly object[], truncated: false }} the portable result.
 * @throws on a captcha/challenge page or when no results can be extracted.
 */
export function mapDdgHtml(html, maxResults, makeError) {
  const text = String(html)
  const titles = [...text.matchAll(/<a[^>]*class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)]
  const snippets = [...text.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g)]

  if (titles.length === 0) {
    if (/anomaly-modal|challenge-form|captcha/i.test(text)) {
      throw makeError('DuckDuckGo presented a CAPTCHA to this client — another engine should answer')
    }
    throw makeError('DuckDuckGo returned no results (blocked or empty)')
  }

  const sources = []
  for (let i = 0; i < titles.length; i++) {
    const href = titles[i][1]
    if (href === '') continue
    const source = { url: resolveDdgHref(href) }
    const title = stripTags(titles[i][2])
    if (title !== '') source.title = title
    const snippet = snippets[i] === undefined ? '' : stripTags(snippets[i][1])
    if (snippet !== '') {
      source.snippet = snippet.slice(0, 500)
      if (snippet.length > 500) source.summary = snippet.slice(0, 2000)
    }
    sources.push(source)
    if (maxResults !== undefined && sources.length >= maxResults) break
  }
  if (sources.length === 0) throw makeError('DuckDuckGo returned no usable results')
  return { sources, truncated: false }
}

/**
 * Build the DuckDuckGo provider object the ctx.web registry accepts.
 * @param {{ baseURL: string, count: number, timeoutMs: number,
 *           fetchImpl: typeof fetch, makeError: (message: string) => Error }} deps - config plus injected I/O.
 * @returns {object} the provider.
 */
export function createDdgProvider({ baseURL, count, timeoutMs, fetchImpl, makeError }) {
  return {
    id: DDG_PROVIDER_ID,
    title: 'DuckDuckGo',
    description: DESCRIPTION,
    available() {
      return typeof baseURL === 'string' && URL.canParse(baseURL)
    },
    async search(request, signal) {
      if (!URL.canParse(baseURL)) throw makeError('DuckDuckGo baseURL is not a valid URL: ' + baseURL)
      const url = buildDdgUrl({ baseURL, query: request.query })
      const signals = [AbortSignal.timeout(timeoutMs)]
      if (signal !== undefined) signals.push(signal)
      const composed = signals.length > 1 ? AbortSignal.any(signals) : signals[0]

      let response
      try {
        response = await fetchImpl(url, {
          signal: composed,
          headers: { accept: 'text/html', 'user-agent': DDG_USER_AGENT },
        })
      } catch (error) {
        if (signal !== undefined && signal.aborted) throw error
        throw makeError('DuckDuckGo request failed: ' + (error instanceof Error ? error.message : String(error)))
      }
      if (response.status === 202) {
        throw makeError('DuckDuckGo presented a CAPTCHA to this client (HTTP 202) — another engine should answer')
      }
      if (!response.ok) throw makeError('DuckDuckGo responded with HTTP ' + response.status)

      let html
      try {
        html = await response.text()
      } catch (error) {
        if (signal !== undefined && signal.aborted) throw error
        throw makeError('DuckDuckGo response body unreadable: ' + (error instanceof Error ? error.message : String(error)))
      }
      const wanted = Number.isFinite(request.maxResults) && request.maxResults > 0
        ? Math.min(count, request.maxResults)
        : count
      return mapDdgHtml(html, wanted, makeError)
    },
  }
}
