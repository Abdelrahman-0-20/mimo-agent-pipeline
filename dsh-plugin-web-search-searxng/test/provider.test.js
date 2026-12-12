import test from 'node:test'
import assert from 'node:assert/strict'
import { createSearxngProvider } from '../src/provider.js'

const makeError = (message) => Object.assign(new Error(message), { code: 'WEB_PROVIDER_ERROR' })

function fakeFetch(handler) {
  const calls = []
  const fetchImpl = (url, init) => {
    calls.push({ url: String(url), init })
    return handler(String(url), init)
  }
  return { calls, fetchImpl }
}

const okBody = { results: [{ url: 'https://a.example/', title: 'A', content: 'c' }] }
const okResponse = (body = okBody) => ({ ok: true, status: 200, json: async () => body })

function provider(overrides = {}) {
  return createSearxngProvider({
    baseURL: 'http://127.0.0.1:8888',
    count: 10,
    timeoutMs: 5000,
    language: '',
    fetchImpl: fakeFetch(() => Promise.resolve(okResponse())).fetchImpl,
    makeError,
    ...overrides,
  })
}

test('available() is a pure URL check, no network', () => {
  assert.equal(provider().available(), true)
  assert.equal(provider({ baseURL: 'not a url' }).available(), false)
})

test('search() builds the JSON endpoint and maps the response', async () => {
  const { calls, fetchImpl } = fakeFetch(() => Promise.resolve(okResponse()))
  const p = provider({ fetchImpl })
  const result = await p.search({ query: 'hello world', maxResults: 3 })
  assert.equal(calls.length, 1)
  const url = new URL(calls[0].url)
  assert.equal(url.pathname, '/search')
  assert.equal(url.searchParams.get('format'), 'json')
  assert.equal(url.searchParams.get('q'), 'hello world')
  assert.equal(url.searchParams.get('count'), '3')
  assert.equal(calls[0].init.headers.accept, 'application/json')
  assert.ok(calls[0].init.signal instanceof AbortSignal)
  assert.equal(result.sources.length, 1)
  assert.equal(result.truncated, false)
})

test('search() maps HTTP failures to WEB_PROVIDER_ERROR', async () => {
  const p = provider({ fetchImpl: () => Promise.resolve({ ok: false, status: 503, json: async () => ({}) }) })
  await assert.rejects(p.search({ query: 'x' }), (error) => error.code === 'WEB_PROVIDER_ERROR' && /HTTP 503/.test(error.message))
})

test('search() maps network failures to WEB_PROVIDER_ERROR', async () => {
  const p = provider({ fetchImpl: () => Promise.reject(new TypeError('fetch failed')) })
  await assert.rejects(p.search({ query: 'x' }), (error) => error.code === 'WEB_PROVIDER_ERROR' && /fetch failed/.test(error.message))
})

test('search() maps non-JSON bodies to WEB_PROVIDER_ERROR', async () => {
  const p = provider({ fetchImpl: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError('bad json')) }) })
  await assert.rejects(p.search({ query: 'x' }), (error) => error.code === 'WEB_PROVIDER_ERROR' && /non-JSON/.test(error.message))
})

test('search() rethrows caller cancellation unchanged', async () => {
  const controller = new AbortController()
  controller.abort()
  const p = provider({
    fetchImpl: (url, init) => {
      if (init.signal.aborted) return Promise.reject(init.signal.reason)
      return Promise.resolve(okResponse())
    },
  })
  await assert.rejects(p.search({ query: 'x' }, controller.signal), (error) => error.name === 'AbortError')
})

test('search() rejects an unparsable configured baseURL at call time', async () => {
  const p = provider({ baseURL: 'not a url' })
  await assert.rejects(p.search({ query: 'x' }), (error) => error.code === 'WEB_PROVIDER_ERROR' && /valid URL/.test(error.message))
})
