import test from 'node:test'
import assert from 'node:assert/strict'
import { BRAVE_PROVIDER_ID, buildBraveUrl, createBraveProvider, mapBraveResponse } from '../src/brave.js'

const makeError = (message) => Object.assign(new Error(message), { code: 'WEB_PROVIDER_ERROR' })

function provider(overrides = {}) {
  return createBraveProvider({
    baseURL: 'https://api.search.brave.com/res/v1',
    count: 10,
    timeoutMs: 5000,
    language: '',
    apiKeyEnv: 'BRAVE_SEARCH_API_KEY',
    env: { BRAVE_SEARCH_API_KEY: 'bsk-test-key' },
    fetchImpl: () => Promise.resolve({ ok: true, status: 200, json: async () => okBody }),
    makeError,
    ...overrides,
  })
}

const okBody = { web: { results: [
  { url: 'https://a.example/', title: 'Alpha', description: 'short description', page_age: '2026-01-02T00:00:00Z' },
  { url: 'https://b.example/', title: 'Beta', description: 'x'.repeat(600) },
  { title: 'no url — skipped' },
] } }

test('provider id and availability follow the API key', () => {
  assert.equal(BRAVE_PROVIDER_ID, 'brave')
  assert.equal(provider().available(), true)
  assert.equal(provider({ env: {} }).available(), false)
  assert.equal(provider({ env: { BRAVE_SEARCH_API_KEY: '  ' } }).available(), false)
  assert.equal(provider({ baseURL: 'not a url' }).available(), false)
})

test('buildBraveUrl sets q, count, and optional search_lang', () => {
  const url = buildBraveUrl({ baseURL: 'https://api.search.brave.com/res/v1/', query: 'double master', count: 5, language: 'en' })
  assert.equal(url.pathname, '/res/v1/web/search')
  assert.equal(url.searchParams.get('q'), 'double master')
  assert.equal(url.searchParams.get('count'), '5')
  assert.equal(url.searchParams.get('search_lang'), 'en')
  const bare = buildBraveUrl({ baseURL: 'https://x', query: 'q', language: '' })
  assert.equal(bare.searchParams.get('search_lang'), null)
})

test('mapBraveResponse projects sources and bounds them', () => {
  const result = mapBraveResponse(okBody, 10, makeError)
  assert.equal(result.truncated, false)
  assert.equal(result.sources.length, 2)
  assert.equal(result.sources[0].publishedAt, '2026-01-02T00:00:00Z')
  assert.equal(result.sources[1].snippet.length, 500)
  assert.equal(result.sources[1].summary.length, 600)
  assert.equal(mapBraveResponse(okBody, 1, makeError).sources.length, 1)
})

test('mapBraveResponse throws on invalid bodies', () => {
  for (const bad of [null, 42, {}, { web: {} }, { web: { results: 'nope' } }]) {
    assert.throws(() => mapBraveResponse(bad, undefined, makeError), /invalid response body/)
  }
})

test('search() sends the key as X-Subscription-Token', async () => {
  const calls = []
  const p = provider({ fetchImpl: (url, init) => { calls.push({ url: String(url), init }); return Promise.resolve({ ok: true, status: 200, json: async () => okBody }) } })
  const result = await p.search({ query: 'hello', maxResults: 2 })
  assert.equal(calls[0].init.headers['x-subscription-token'], 'bsk-test-key')
  assert.equal(result.sources.length, 2)
})

test('search() without a key fails with the env name in the message', async () => {
  const p = provider({ env: {} })
  await assert.rejects(p.search({ query: 'x' }), (error) => error.code === 'WEB_PROVIDER_ERROR' && /BRAVE_SEARCH_API_KEY/.test(error.message))
})

test('search() maps auth and rate-limit statuses to named errors', async () => {
  const unauthorized = provider({ fetchImpl: () => Promise.resolve({ ok: false, status: 401, json: async () => ({}) }) })
  await assert.rejects(unauthorized.search({ query: 'x' }), /rejected the API key/)
  const limited = provider({ fetchImpl: () => Promise.resolve({ ok: false, status: 429, json: async () => ({}) }) })
  await assert.rejects(limited.search({ query: 'x' }), /rate limit/)
})
