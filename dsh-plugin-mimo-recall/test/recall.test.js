import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMemoryJsonl, tokenize, scoreEntities, renderRecall } from '../src/recall.js'
import { Config } from '../src/index.js'

test('parseMemoryJsonl: keeps entities, skips malformed and non-entity lines', () => {
  const text = [
    JSON.stringify({ type: 'entity', name: 'Relay design', entityType: 'technique', observations: ['builder never patches'] }),
    'not json at all',
    JSON.stringify({ type: 'relations', from: 'a', to: 'b' }),
    JSON.stringify({ type: 'entity', name: 'Effort sweep', observations: ['low promoted', 42] }),
  ].join('\n')
  const entities = parseMemoryJsonl(text)
  assert.equal(entities.length, 2)
  assert.equal(entities[0].name, 'Relay design')
  assert.deepEqual(entities[1].observations, ['low promoted', '42'])
})

test('parseMemoryJsonl: corrupt input yields empty (corrupt-as-empty)', () => {
  assert.deepEqual(parseMemoryJsonl('{broken'), [])
  assert.deepEqual(parseMemoryJsonl(''), [])
})

test('tokenize: lowercases, dedupes, drops stopwords and short words', () => {
  const tokens = tokenize('The the relay Relay builds build tests')
  assert.deepEqual(tokens.sort(), ['build', 'builds', 'relay', 'tests'])
})

test('scoreEntities: coverage-ranked, zero-overlap dropped, deterministic tie-break', () => {
  const entities = [
    { name: 'alpha relay', entityType: '', observations: ['builder verifier planner roles'] },
    { name: 'beta relay', entityType: '', observations: ['nothing related here'] },
    { name: 'gamma', entityType: '', observations: ['relay builder verifier planner roles'] },
    { name: 'delta', entityType: '', observations: ['unrelated entirely'] },
  ]
  const hits = scoreEntities(entities, 'what are the relay roles for the planner and verifier builder?')
  assert.ok(hits.length >= 2)
  assert.equal(hits[0].entity.name, 'alpha relay', 'more distinct terms wins')
  assert.ok(hits.every((h) => h.score > 0), 'zero-overlap entities dropped')
  assert.ok(!hits.some((h) => h.entity.name === 'delta'))
  assert.deepEqual(scoreEntities(entities, ''), [])
})

test('renderRecall: bounded top-N, compact lines, empty when no hits', () => {
  const hits = [
    { entity: { name: 'a', entityType: '', observations: ['first fact ' + 'x'.repeat(300)] }, score: 3 },
    { entity: { name: 'b', entityType: '', observations: [] }, score: 1 },
    { entity: { name: 'c', entityType: '', observations: ['third'] }, score: 1 },
  ]
  const text = renderRecall(hits, 2)
  assert.match(text, /Relevant prior decisions from memory/)
  assert.match(text, /^- a: /m)
  assert.match(text, /^- b$/m)
  assert.ok(!text.includes('\n- c'), 'top-N respected')
  const firstLine = text.split('\n')[1]
  assert.ok(firstLine.length <= 3 + 1 + 2 + 160 + 8, 'observation truncated')
  assert.equal(renderRecall([], 5), '', 'no hits contributes nothing')
})

const validate = (value) => Config['~standard'].validate(value)

test('Config: defaults, typed validation, unknown-key rejection', () => {
  assert.deepEqual(validate(undefined), { value: { enabled: false, maxEntities: 5 } })
  assert.deepEqual(validate({}), { value: { enabled: true === true ? false : false, maxEntities: 5 } })
  assert.ok(validate({ enabled: 'yes' }).issues?.some((i) => i.path === 'enabled'))
  assert.ok(validate({ maxEntities: 0 }).issues?.some((i) => i.path === 'maxEntities'))
  assert.ok(validate({ maxEntities: 99 }).issues?.some((i) => i.path === 'maxEntities'))
  assert.ok(validate({ bogus: 1 }).issues?.some((i) => i.path === 'bogus'))
  assert.deepEqual(validate({ enabled: true, maxEntities: 3 }), { value: { enabled: true, maxEntities: 3 } })
})
