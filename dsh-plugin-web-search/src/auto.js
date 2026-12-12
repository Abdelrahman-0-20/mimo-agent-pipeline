/**
 * Auto-failover composite: walks the configured engine order and returns the
 * first available engine's success. Failures are collected, never swallowed;
 * caller cancellation propagates unchanged.
 * @module dsh-plugin-web-search/auto
 */

/** Registry id of the composite provider. */
export const AUTO_PROVIDER_ID = 'auto'

/** Picker description: what this provider suits and what it costs. */
const DESCRIPTION = {
  en: 'Tries each configured engine in order (default: SearXNG, Brave, DuckDuckGo) and returns the first success; every failure is reported in the final error. Always at least as available as its best member.',
  zh: '按配置顺序依次尝试各引擎（默认：SearXNG、Brave、DuckDuckGo），返回首个成功结果；所有失败都会汇总进最终错误。可用性至少等于最优成员。',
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
    title: 'Auto (failover)',
    description: DESCRIPTION,
    available() {
      return order.some((id) => {
        const provider = providers.get(id)
        return provider !== undefined && provider.available()
      })
    },
    async search(request, signal) {
      const failures = []
      for (const id of order) {
        const provider = providers.get(id)
        if (provider === undefined) continue
        if (!provider.available()) {
          failures.push(id + ': unavailable')
          continue
        }
        try {
          return await provider.search(request, signal)
        } catch (error) {
          if (signal !== undefined && signal.aborted) throw error
          failures.push(id + ': ' + (error instanceof Error ? error.message : String(error)))
        }
      }
      if (failures.length === 0) {
        throw makeError('no search engines configured in autoOrder')
      }
      throw makeError('every search engine failed — ' + failures.join(' | '))
    },
  }
}
