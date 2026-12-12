import test from 'node:test'
import assert from 'node:assert/strict'
import { AUTO_PROVIDER_ID, createAutoProvider, mergeResults, normalizeUrlForDedupe } from '../src/auto.js'

const makeError = (message) => Object.assign(new Error(message), { code: 'WEB_PROVIDER_ERROR' })

function stub(id, { available = true, sources, failure } = {}) {
  return {
    id,
    available: () => available,
    search: (request, signal) => {
      if (failure !== undefined) return Promise.reject(new Error(failure))
      if (signal !== undefined && signal.aborted) return Promise.reject(signal.reason)
      return Promise.resolve({ sources: sources ?? [{ url: 'https://' + id + '.example/' }], truncated: false })
    },
  }
}

function build(members, order = members.map((m) => m.id)) {
  const providers = new Map(members.map((m) => [m.id, m]))
  return { auto: createAutoProvider({ order, providers, makeError }) }
}

test('composite id and availability mirror its members', () => {
  assert.equal(AUTO_PROVIDER_ID, 'auto')
  const none = build([stub('searxng', { available: false }), stub('duckduckgo', { available: false })])
  assert.equal(none.auto.available(), false)
  const some = build([stub('searxng', { available: false }), stub('duckduckgo')])
  assert.equal(some.auto.available(), true)
  assert.equal(createAutoProvider({ order: [], providers: new Map(), makeError }).available(), false)
})

test('normalizeUrlForDedupe drops fragments and trailing slashes', () => {
  assert.equal(normalizeUrlForDedupe('https://a.example/x/#frag'), normalizeUrlForDedupe('https://a.example/x/'))
  assert.equal(normalizeUrlForDedupe('https://a.example/x'), 'https://a.example/x')
})

test('mergeResults keeps autoOrder priority and removes cross-engine duplicates', () => {
  const merged = mergeResults([
    { id: 'searxng', sources: [{ url: 'https://one.example/' }, { url: 'https://two.example/' }] },
    { id: 'duckduckgo', sources: [{ url: 'https://one.example' }, { url: 'https://three.example/' }] },
  ], undefined)
  assert.deepEqual(merged.sources.map((s) => s.url), ['https://one.example/', 'https://two.example/', 'https://three.example/'])
  assert.equal(merged.truncated, false)
})

test('mergeResults honors maxResults', () => {
  const merged = mergeResults([
    { id: 'a', sources: [{ url: 'https://1.example/' }, { url: 'https://2.example/' }] },
    { id: 'b', sources: [{ url: 'https://3.example/' }] },
  ], 2)
  assert.equal(merged.sources.length, 2)
})

test('both engines succeeding merges their sources', async () => {
  const { auto } = build([
    stub('searxng', { sources: [{ url: 'https://s.example/a' }, { url: 'https://shared.example/' }] }),
    stub('duckduckgo', { sources: [{ url: 'https://d.example/b' }, { url: 'https://shared.example/' }] }),
  ])
  const result = await auto.search({ query: 'x' })
  assert.deepEqual(result.sources.map((s) => s.url), ['https://s.example/a', 'https://shared.example/', 'https://d.example/b'])
})

test('one engine failing never loses the search', async () => {
  const { auto } = build([
    stub('searxng', { failure: 'ECONNREFUSED' }),
    stub('duckduckgo', { sources: [{ url: 'https://d.example/b' }] }),
  ])
  const result = await auto.search({ query: 'x' })
  assert.equal(result.sources.length, 1)
  assert.equal(result.sources[0].url, 'https://d.example/b')
})

test('every engine failing aggregates every reason', async () => {
  const { auto } = build([
    stub('searxng', { failure: 'ECONNREFUSED' }),
    stub('duckduckgo', { failure: 'CAPTCHA' }),
  ])
  await assert.rejects(auto.search({ query: 'x' }), (error) => {
    assert.equal(error.code, 'WEB_PROVIDER_ERROR')
    assert.match(error.message, /searxng: ECONNREFUSED/)
    assert.match(error.message, /duckduckgo: CAPTCHA/)
    return true
  })
})

test('all engines succeeding with zero sources returns an honest empty result', async () => {
  const { auto } = build([stub('searxng', { sources: [] }), stub('duckduckgo', { sources: [] })])
  const result = await auto.search({ query: 'x' })
  assert.deepEqual(result.sources, [])
})

test('no available engines reports what was checked', async () => {
  const { auto } = build([stub('searxng', { available: false }), stub('duckduckgo', { available: false })])
  await assert.rejects(auto.search({ query: 'x' }), /no available search engines \(checked: searxng, duckduckgo\)/)
})

test('empty configuration reports no engines', async () => {
  const { auto } = build([])
  await assert.rejects(auto.search({ query: 'x' }), /no search engines configured/)
})

test('caller cancellation propagates unchanged, never as an engine error', async () => {
  const controller = new AbortController()
  controller.abort()
  const { auto } = build([stub('searxng'), stub('duckduckgo')])
  await assert.rejects(auto.search({ query: 'x' }, controller.signal), (error) => error.name === 'AbortError')
})
