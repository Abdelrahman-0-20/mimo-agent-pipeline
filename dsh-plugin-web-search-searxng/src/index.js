/**
 * dsh-plugin-web-search-searxng — free self-hosted web search.
 *
 * Registers a SearXNG search provider on the ctx.web seam (the same registry
 * the built-in web_search tool resolves through), so the EXISTING web_search
 * tool runs against a local SearXNG container instead of the billed DeepSeek
 * Search API — same tool, same result shape, zero per-query cost.
 *
 * Selection: the profile patch pins the base `web` row's searchProvider to
 * "searxng" (an id-targeted override, the same mechanism the profile already
 * uses for ui-settings-general and llm-pi-ai). Disabling this plugin drops the
 * provider; the pinned id then reports WEB_PROVIDER_CONFIGURED_MISSING and the
 * harness guidance names the fix — fail-visible, never a silent fallback.
 *
 * Extension points, verified against the DSH source checkout:
 *  - ctx.web.registerSearchProvider (packages/web/web/src/index.ts) — returns
 *    a disposer; duplicate ids throw WEB_DUPLICATE_PROVIDER.
 *  - WebSearchProvider contract (packages/web/web/src/types.ts) — id, title,
 *    LocalizedText description (required "en"), available() with NO network,
 *    optional ready(), search(request, signal).
 *  - selection (packages/web/web/src/index.ts) — configured id > single usable
 *    provider > WEB_PROVIDER_AMBIGUOUS; DSH_WEB_SEARCH_PROVIDER env override
 *    feeds the same field.
 *  - WebError(message, 'WEB_PROVIDER_ERROR') — the failure code the DeepSeek
 *    provider itself throws (web-deepseek-api/src/transport.ts invalidResponse).
 */
import { WebError } from '@deepseek-ai/dsh-web'
import { createSearxngProvider } from './provider.js'

/**
 * Activate only after the web seam exists. Without this edge a cold boot can
 * start this fiber in parallel with the web row: ctx.get('web') would be
 * undefined and registration would silently fail while the fiber reports
 * active (the cold-boot race both mimo siblings were hardened against).
 */
export const inject = ['web']

/** Validated row defaults — one local SearXNG on the loopback interface. */
const DEFAULTS = {
  baseURL: 'http://127.0.0.1:8888',
  count: 10,
  timeoutMs: 15000,
  language: '',
}

/** @param {string} path - config key. @param {string} message - human explanation. */
function issue(path, message) {
  return { path: [path], message }
}

/** Copy a bounded integer field from input to value, or record an issue. */
function integerInRange(input, key, issues, value, min, max) {
  if (input[key] === undefined) return
  const candidate = input[key]
  if (typeof candidate !== 'number' || !Number.isInteger(candidate) || candidate < min || candidate > max) {
    issues.push(issue(key, key + ' must be an integer between ' + min + ' and ' + max))
    return
  }
  value[key] = candidate
}

/**
 * Hand-rolled Standard Schema (synchronous, zero-dep) — mirrors
 * dsh-plugin-mimo-think's Config: DEFAULTS + typed validators + unknown-key
 * rejection. Returns { value } or { issues }; never throws for user config.
 */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'searxng-search',
    validate(raw) {
      if (raw !== undefined && (raw === null || typeof raw !== 'object' || Array.isArray(raw))) {
        return { issues: [{ path: [], message: 'config must be an object' }] }
      }
      const input = raw ?? {}
      const issues = []
      const value = { ...DEFAULTS }

      if (input.baseURL !== undefined) {
        if (typeof input.baseURL !== 'string' || input.baseURL === '') {
          issues.push(issue('baseURL', 'baseURL must be a non-empty string'))
        } else if (!URL.canParse(input.baseURL)) {
          issues.push(issue('baseURL', 'baseURL must be an absolute URL (e.g. http://127.0.0.1:8888)'))
        } else {
          value.baseURL = input.baseURL
        }
      }

      integerInRange(input, 'count', issues, value, 1, 50)
      integerInRange(input, 'timeoutMs', issues, value, 1000, 120000)

      if (input.language !== undefined) {
        if (typeof input.language !== 'string') {
          issues.push(issue('language', 'language must be a string (empty omits the parameter)'))
        } else {
          value.language = input.language
        }
      }

      const known = new Set(Object.keys(DEFAULTS))
      for (const key of Object.keys(input)) {
        if (!known.has(key)) issues.push(issue(key, 'unknown option "' + key + '"'))
      }

      return issues.length > 0 ? { issues } : { value }
    },
  },
}

/**
 * Register the SearXNG provider on the web seam.
 * @param {import('@deepseek-ai/cordis').Context} ctx - the plugin's context.
 * @param {object} config - validated row config.
 */
export function apply(ctx, config) {
  const web = ctx.get('web')
  if (web === undefined || typeof web.registerSearchProvider !== 'function') {
    console.warn('[searxng-search] web seam unavailable; provider NOT registered')
    return
  }
  const provider = createSearxngProvider({
    ...config,
    fetchImpl: (input, init) => globalThis.fetch(input, init),
    makeError: (message) => new WebError(message, 'WEB_PROVIDER_ERROR'),
  })
  const dispose = web.registerSearchProvider(provider)
  ctx.on('dispose', () => {
    try {
      dispose()
    } catch {
      // The registry may already be torn down; disposal is best-effort.
    }
  })
  console.log('[searxng-search] registered search provider "searxng" -> ' + config.baseURL)
}
