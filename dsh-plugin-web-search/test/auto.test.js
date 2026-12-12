import test from 'node:test'
import assert from 'node:assert/strict'
import { AUTO_PROVIDER_ID, createAutoProvider } from '../src/auto.js'

const makeError = (message) => Object.assign(new Error(message), { code: 'WEB_PROVIDER_ERROR' })

function stub(id, { available = true, result, failure } = {}) {
  return {
    id,
    available: () => available,
    search: (request, signal) => {
      if (failure !== undefined) return Promise.reject(new Error(failure))
      if (signal !== undefined && signal.aborted) return Promise.reject(signal.reason)
      return Promise.resolve(result ?? { sources: [{ url: 'https://' + id + '.example/' }], truncated: false })
    },
  }
}

function build(members, order = members.map((m) => m.id)) {
  const providers = new Map(members.map((m) => [m.id, m]))
  return { auto: createAutoProvider({ order, providers, makeError }), providers }
}

test('composite id and availability mirror its members', () => {
  assert.equal(AUTO_PROVIDER_ID, 'auto')
  const { auto } = build([stub('searxng', { available: false }), stub('brave', { available: false })])
  assert.equal(auto.available(), false)
  const ok = build([stub('searxng', { available: false }), stub('brave')])
  assert.equal(ok.auto.available(), true)
  assert.equal(createAutoProvider({ order: [], providers: new Map(), makeError }).available(), false)
})

test('first available engine in order wins', async () => {
  const { auto } = build([stub('brave'), stub('searxng')])
  const result = await auto.search({ query: 'x' })
  assert.equal(result.sources[0].url, 'https://brave.example/')
})

test('failover skips unavailable engines and lands on the next success', async () => {
  const { auto } = build([stub('searxng', { available: false }), stub('brave', { failure: 'HTTP 429' }), stub('duckduckgo')])
  const result = await auto.search({ query: 'x' })
  assert.equal(result.sources[0].url, 'https://duckduckgo.example/')
})

test('all engines failing aggregates every reason', async () => {
  const { auto } = build([stub('searxng', { failure: 'ECONNREFUSED' }), stub('brave', { available: false })])
  await assert.rejects(auto.search({ query: 'x' }), (error) => {
    assert.equal(error.code, 'WEB_PROVIDER_ERROR')
    assert.match(error.message, /searxng: ECONNREFUSED/)
    assert.match(error.message, /brave: unavailable/)
    return true
  })
})

test('empty configuration reports no engines', async () => {
  const { auto } = build([])
  await assert.rejects(auto.search({ query: 'x' }), /no search engines configured/)
})

test('caller cancellation propagates unchanged', async () => {
  const controller = new AbortController()
  controller.abort()
  const failing = stub('searxng')
  failing.search = (request, signal) => Promise.reject(signal.reason)
  const { auto } = build([failing])
  await assert.rejects(auto.search({ query: 'x' }, controller.signal), (error) => error.name === 'AbortError')
})
