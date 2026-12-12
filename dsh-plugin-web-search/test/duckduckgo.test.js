import test from 'node:test'
import assert from 'node:assert/strict'
import { DDG_PROVIDER_ID, buildDdgUrl, createDdgProvider, mapDdgHtml, resolveDdgHref } from '../src/duckduckgo.js'

const makeError = (message) => Object.assign(new Error(message), { code: 'WEB_PROVIDER_ERROR' })

const HTML = `
<html><body>
<div class="result">
  <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.example.com%2Fpage&rut=abc">Example &amp; Title</a>
  <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.example.com%2Fpage">First <b>snippet</b> text</a>
</div>
<div class="result">
  <a rel="nofollow" class="result__a" href="https://direct.example.org/x">Direct link</a>
  <a class="result__snippet" href="https://direct.example.org/x">Second snippet</a>
</div>
</body></html>
`

const CHALLENGE = '<html><body><div class="anomaly-modal">Unfortunately, bots</div></body></html>'

test('provider id and availability', () => {
  assert.equal(DDG_PROVIDER_ID, 'duckduckgo')
  assert.equal(provider().available(), true)
  assert.equal(provider({ baseURL: 'nope' }).available(), false)
})

function provider(overrides = {}) {
  return createDdgProvider({
    baseURL: 'https://html.duckduckgo.com',
    count: 10,
    timeoutMs: 5000,
    fetchImpl: () => Promise.resolve({ ok: true, status: 200, text: async () => HTML }),
    makeError,
    ...overrides,
  })
}

test('buildDdgUrl targets /html/ with q', () => {
  const url = buildDdgUrl({ baseURL: 'https://html.duckduckgo.com/', query: 'two masters' })
  assert.equal(url.pathname, '/html/')
  assert.equal(url.searchParams.get('q'), 'two masters')
})

test('resolveDdgHref unwraps the uddg redirect and passes direct links through', () => {
  assert.equal(resolveDdgHref('//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa&rut=x'), 'https://example.com/a')
  assert.equal(resolveDdgHref('https://direct.example.org/x'), 'https://direct.example.org/x')
})

test('mapDdgHtml extracts titles, urls, and snippets with entities decoded', () => {
  const result = mapDdgHtml(HTML, 10, makeError)
  assert.equal(result.sources.length, 2)
  assert.equal(result.sources[0].url, 'https://www.example.com/page')
  assert.equal(result.sources[0].title, 'Example & Title')
  assert.equal(result.sources[0].snippet, 'First snippet text')
  assert.equal(result.sources[1].url, 'https://direct.example.org/x')
  assert.equal(result.sources[1].title, 'Direct link')
})

test('mapDdgHtml honors maxResults', () => {
  assert.equal(mapDdgHtml(HTML, 1, makeError).sources.length, 1)
})

test('mapDdgHtml detects the captcha challenge page', () => {
  assert.throws(() => mapDdgHtml(CHALLENGE, undefined, makeError), /CAPTCHA/)
})

test('mapDdgHtml throws when no results can be extracted', () => {
  assert.throws(() => mapDdgHtml('<html><body>nothing here</body></html>', undefined, makeError), /no results/)
})

test('search() maps HTTP 202 to a CAPTCHA error', async () => {
  const p = provider({ fetchImpl: () => Promise.resolve({ ok: true, status: 202, text: async () => CHALLENGE }) })
  await assert.rejects(p.search({ query: 'x' }), (error) => error.code === 'WEB_PROVIDER_ERROR' && /CAPTCHA/.test(error.message))
})

test('search() sends a browser user-agent', async () => {
  const calls = []
  const p = provider({ fetchImpl: (url, init) => { calls.push(init); return Promise.resolve({ ok: true, status: 200, text: async () => HTML }) } })
  await p.search({ query: 'x' })
  assert.match(calls[0].headers['user-agent'], /Mozilla/)
})
