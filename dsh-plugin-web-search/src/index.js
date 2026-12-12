/**
 * dsh-plugin-web-search — free self-hosted and keyless web search.
 *
 * Registers FOUR providers on the ctx.web seam so the EXISTING web_search
 * tool runs without the billed DeepSeek Search API — same tool, same result
 * shape, zero DeepSeek dependency:
 *
 *   searxng      local SearXNG container (primary; free, unlimited)
 *   brave        Brave Search API (secondary; free tier 2,000/month, key from env)
 *   duckduckgo   DDG HTML endpoint (last resort; keyless but captcha-prone)
 *   auto         failover composite over the autoOrder list (the pinned default)
 *
 * Selection: the profile patch pins the base `web` row's searchProvider to
 * "auto" (an id-targeted override). Pin any single id instead to lock one
 * engine. Disabling this plugin drops all four ids; the pinned id then
 * reports WEB_PROVIDER_CONFIGURED_MISSING and the harness guidance names
 * the fix — fail-visible, never a silent fallback to a billed endpoint.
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
import { BRAVE_PROVIDER_ID, createBraveProvider } from './brave.js'
import { DDG_PROVIDER_ID, createDdgProvider } from './duckduckgo.js'
import { AUTO_PROVIDER_ID, createAutoProvider } from './auto.js'

/**
 * Activate only after the web seam exists. Without this edge a cold boot can
 * start this fiber in parallel with the web row: ctx.get('web') would be
 * undefined and registration would silently fail while the fiber reports
 * active (the cold-boot race both mimo siblings were hardened against).
 */
export const inject = ['web']

/** Ids the composite may reference — unknown members are a config error. */
const KNOWN_IDS = ['searxng', 'brave', 'duckduckgo']

/** Validated row defaults: local SearXNG primary, Brave and DDG as support. */
const DEFAULTS = {
  baseURL: 'http://127.0.0.1:8888',
  count: 10,
  timeoutMs: 15000,
  language: '',
  braveApiKeyEnv: 'BRAVE_SEARCH_API_KEY',
  braveBaseURL: 'https://api.search.brave.com/res/v1',
  ddgBaseURL: 'https://html.duckduckgo.com',
  autoOrder: ['searxng', 'brave', 'duckduckgo'],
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

/** Copy an absolute-URL field from input to value, or record an issue. */
function absoluteUrl(input, key, issues, value) {
  if (input[key] === undefined) return
  if (typeof input[key] !== 'string' || input[key] === '' || !URL.canParse(input[key])) {
    issues.push(issue(key, key + ' must be an absolute URL'))
    return
  }
  value[key] = input[key]
}

/** Copy a non-empty-string field (an env-var NAME) from input to value. */
function envName(input, key, issues, value) {
  if (input[key] === undefined) return
  if (typeof input[key] !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(input[key])) {
    issues.push(issue(key, key + ' must be an environment variable name (UPPER_SNAKE_CASE)'))
    return
  }
  value[key] = input[key]
}

/**
 * Hand-rolled Standard Schema (synchronous, zero-dep) — mirrors
 * dsh-plugin-mimo-think's Config: DEFAULTS + typed validators + unknown-key
 * rejection. Returns { value } or { issues }; never throws for user config.
 */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'web-search',
    validate(raw) {
      if (raw !== undefined && (raw === null || typeof raw !== 'object' || Array.isArray(raw))) {
        return { issues: [{ path: [], message: 'config must be an object' }] }
      }
      const input = raw ?? {}
      const issues = []
      const value = { ...DEFAULTS, autoOrder: [...DEFAULTS.autoOrder] }

      absoluteUrl(input, 'baseURL', issues, value)
      absoluteUrl(input, 'braveBaseURL', issues, value)
      absoluteUrl(input, 'ddgBaseURL', issues, value)
      envName(input, 'braveApiKeyEnv', issues, value)
      integerInRange(input, 'count', issues, value, 1, 50)
      integerInRange(input, 'timeoutMs', issues, value, 1000, 120000)

      if (input.language !== undefined) {
        if (typeof input.language !== 'string') {
          issues.push(issue('language', 'language must be a string (empty omits the parameter)'))
        } else {
          value.language = input.language
        }
      }

      if (input.autoOrder !== undefined) {
        if (!Array.isArray(input.autoOrder) || input.autoOrder.length === 0) {
          issues.push(issue('autoOrder', 'autoOrder must be a non-empty array of engine ids'))
        } else if (input.autoOrder.some((id) => typeof id !== 'string' || !KNOWN_IDS.includes(id))) {
          issues.push(issue('autoOrder', 'autoOrder members must be one of: ' + KNOWN_IDS.join(', ')))
        } else if (new Set(input.autoOrder).size !== input.autoOrder.length) {
          issues.push(issue('autoOrder', 'autoOrder must not repeat engine ids'))
        } else {
          value.autoOrder = [...input.autoOrder]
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
 * Register all four search providers on the web seam.
 * @param {import('@deepseek-ai/cordis').Context} ctx - the plugin's context.
 * @param {object} config - validated row config.
 */
export function apply(ctx, config) {
  const web = ctx.get('web')
  if (web === undefined || typeof web.registerSearchProvider !== 'function') {
    console.warn('[web-search] web seam unavailable; providers NOT registered')
    return
  }
  const makeError = (message) => new WebError(message, 'WEB_PROVIDER_ERROR')
  const shared = {
    count: config.count,
    timeoutMs: config.timeoutMs,
    language: config.language,
    fetchImpl: (input, init) => globalThis.fetch(input, init),
    makeError,
  }
  const searxng = createSearxngProvider({ baseURL: config.baseURL, ...shared })
  const brave = createBraveProvider({
    baseURL: config.braveBaseURL,
    apiKeyEnv: config.braveApiKeyEnv,
    env: process.env,
    ...shared,
  })
  const duckduckgo = createDdgProvider({ baseURL: config.ddgBaseURL, ...shared })
  const providers = new Map([
    [searxng.id, searxng],
    [brave.id, brave],
    [duckduckgo.id, duckduckgo],
  ])
  const auto = createAutoProvider({ order: config.autoOrder, providers, makeError })

  const disposers = []
  for (const provider of [...providers.values(), auto]) {
    disposers.push(web.registerSearchProvider(provider))
  }
  ctx.on('dispose', () => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        // The registry may already be torn down; disposal is best-effort.
      }
    }
  })
  const engines = [...providers.values(), auto].map((p) => p.id).join(', ')
  console.log('[web-search] registered providers -> ' + engines + ' (auto order: ' + config.autoOrder.join(' > ') + ')')
}
