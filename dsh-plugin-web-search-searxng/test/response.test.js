import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSearchUrl, mapSearxngResponse } from '../src/response.js'

const makeError = (message) => Object.assign(new Error(message), { code: 'TEST_PROVIDER_ERROR' })

test('buildSearchUrl sets format=json and q, normalizes trailing slash', () => {
  const url = buildSearchUrl({ baseURL: 'http://127.0.0.1:8888/', query: 'double master degree', count: 5 })
  assert.equal(url.origin, 'http://127.0.0.1:8888')
  assert.equal(url.pathname, '/search')
  assert.equal(url.searchParams.get('format'), 'json')
  assert.equal(url.searchParams.get('q'), 'double master degree')
  assert.equal(url.searchParams.get('count'), '5')
  assert.equal(url.searchParams.get('language'), null)
})

test('buildSearchUrl adds language only when non-empty and encodes the query', () => {
  const withLang = buildSearchUrl({ baseURL: 'http://h', query: 'a b&c', language: 'en' })
  assert.equal(withLang.searchParams.get('language'), 'en')
  assert.equal(withLang.searchParams.get('q'), 'a b&c')
  const withoutLang = buildSearchUrl({ baseURL: 'http://h', query: 'x', language: '' })
  assert.equal(withoutLang.searchParams.get('language'), null)
})

const fixture = {
  query: 'test',
  answers: ['an instant answer'],
  results: [
    { url: 'https://a.example/x', title: 'Alpha', content: 'short snippet', publishedDate: null },
    { url: 'https://b.example/y', title: 'Beta', content: 'x'.repeat(600), publishedDate: '2026-01-02' },
    { url: 'https://c.example/z', title: 'Gamma', content: 'g', publishedDate: 1767225600 },
    { title: 'no url — skipped' },
    'not an object — skipped',
  ],
}

test('mapSearxngResponse projects sources, dates, and bounds', () => {
  const result = mapSearxngResponse(fixture, 10, makeError)
  assert.equal(result.truncated, false)
  assert.equal(result.content, 'an instant answer')
  assert.equal(result.sources.length, 3)
  assert.deepEqual(result.sources[0], { url: 'https://a.example/x', title: 'Alpha', snippet: 'short snippet' })
  // long content: snippet bounded, summary present
  assert.equal(result.sources[1].snippet.length, 500)
  assert.equal(result.sources[1].summary.length, 600)
  assert.equal(result.sources[1].publishedAt, '2026-01-02')
  // unix seconds normalize to ISO
  assert.equal(result.sources[2].publishedAt, '2026-01-01T00:00:00.000Z')
})

test('mapSearxngResponse honors maxResults', () => {
  const result = mapSearxngResponse(fixture, 2, makeError)
  assert.equal(result.sources.length, 2)
})

test('mapSearxngResponse accepts an empty result list', () => {
  const result = mapSearxngResponse({ results: [] }, undefined, makeError)
  assert.deepEqual(result.sources, [])
  assert.equal(result.content, undefined)
})

test('mapSearxngResponse throws on invalid bodies', () => {
  for (const bad of [null, 42, {}, { results: 'nope' }]) {
    assert.throws(() => mapSearxngResponse(bad, undefined, makeError), /invalid response body/)
  }
})

test('mapSearxngResponse throws when every item is unusable', () => {
  assert.throws(
    () => mapSearxngResponse({ results: [{ title: 'x' }, null] }, undefined, makeError),
    /no usable results/,
  )
})
