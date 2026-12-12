/**
 * Auto composite: fires EVERY available engine in autoOrder in parallel and
 * merges the results (priority follows autoOrder, duplicates removed by URL).
 * One engine failing, timing out, or hitting a captcha never loses the
 * search — the others still answer. Caller cancellation propagates unchanged.
 * @module dsh-plugin-web-search/auto
 */

/** Registry id of the composite provider. */
export const AUTO_PROVIDER_ID = 'auto'

/** Picker description: what this provider suits and what it costs. */
const DESCRIPTION = {
  en: 'Fires every available engine in autoOrder in parallel and merges their results (autoOrder sets priority, duplicates removed by URL). Default: SearXNG plus DuckDuckGo — both free; if one fails or is captcha-blocked the other still answers.',
  zh: '按 autoOrder 并行查询所有可用引擎并合并结果（autoOrder 决定优先级，按 URL 去重）。默认：SearXNG 加 DuckDuckGo——两者均免费；任一引擎失败或被验证码拦截时，另一个仍会给出结果。',
}

/**
 * Normalize a URL for duplicate detection: fragment dropped, trailing slash
 * trimmed. Unparseable URLs fall back to the raw string.
 * @param {string} url - the source URL.
 * @returns {string} the dedupe key.
 */
export function normalizeUrlForDedupe(url) {
  try {
    const parsed = new URL(url)
    parsed.hash = ''
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return String(url)
  }
}

/**
 * Merge per-engine result lists into one: autoOrder priority preserved,
 * cross-engine duplicates dropped by normalized URL.
 * @param {readonly { id: string, sources: readonly object[] }[]} perEngine - engine results in priority order.
 * @param {number | undefined} maxResults - request-layer bound applied here.
 * @returns {{ sources: readonly object[], truncated: false }} the merged result.
 */
export function mergeResults(perEngine, maxResults) {
  const seen = new Set()
  const sources = []
  for (const { sources: list } of perEngine) {
    for (const source of list) {
      const key = normalizeUrlForDedupe(source.url)
      if (seen.has(key)) continue
      seen.add(key)
      sources.push(source)
      if (maxResults !== undefined && sources.length >= maxResults) {
        return { sources, truncated: false }
      }
    }
  }
  return { sources, truncated: false }
}

/**
 * Build the composite provider.
 * @param {{ order: readonly string[], providers: ReadonlyMap<string, object>,
 *           makeError: (message: string) => Error }} deps - order, registry, and error factory.
 * @returns {object} the provider.
 */
export function createAutoProvider({ order, providers, makeError }) {
  return {
    id: AUTO_PROVIDER_ID,
    title: 'Auto (parallel merge)',
    description: DESCRIPTION,
    available() {
      return order.some((id) => {
        const provider = providers.get(id)
        return provider !== undefined && provider.available()
      })
    },
    async search(request, signal) {
      const members = order
        .map((id) => ({ id, provider: providers.get(id) }))
        .filter((member) => member.provider !== undefined && member.provider.available())
      if (members.length === 0) {
        if (order.length === 0) throw makeError('no search engines configured in autoOrder')
        throw makeError('no available search engines (checked: ' + order.join(', ') + ')')
      }

      const settled = await Promise.allSettled(
        members.map((member) => member.provider.search(request, signal)),
      )

      // Caller cancellation: rethrow the abort reason, never an engine error.
      if (signal !== undefined && signal.aborted) {
        const rejected = settled.find((entry) => entry.status === 'rejected')
        throw rejected !== undefined ? rejected.reason : signal.reason
      }

      const succeeded = []
      const failures = []
      settled.forEach((entry, index) => {
        const id = members[index].id
        if (entry.status === 'fulfilled') {
          succeeded.push({ id, sources: entry.value.sources })
        } else {
          failures.push(id + ': ' + (entry.reason instanceof Error ? entry.reason.message : String(entry.reason)))
        }
      })

      if (succeeded.length === 0) {
        throw makeError('every search engine failed — ' + failures.join(' | '))
      }
      // A success with zero sources is a truthful empty result, not a failure.
      return mergeResults(succeeded, request.maxResults)
    },
  }
}
