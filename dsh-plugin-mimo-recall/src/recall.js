/**
 * Pure recall core for dsh-plugin-mimo-recall (B2): parse the memory MCP's
 * JSONL store, score entities against the latest user message, render a
 * bounded prompt section. No I/O here — the glue reads the file.
 */

/** Words too common to discriminate (kept tiny on purpose). */
const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had',
  'has', 'her', 'was', 'one', 'our', 'out', 'get', 'how', 'why', 'what',
  'when', 'does', 'did', 'this', 'that', 'with', 'from', 'they', 'have',
  'will', 'been', 'were', 'them', 'then', 'than', 'into', 'just', 'like',
])

/**
 * Parse newline-delimited memory JSON. Malformed lines are skipped
 * (corrupt-as-empty, matching the store conventions used across the pipeline).
 * @param {string} text raw memory.jsonl contents
 * @returns {{name: string, entityType: string, observations: string[]}[]}
 */
export function parseMemoryJsonl(text) {
  const entities = []
  for (const line of String(text).split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    let entry
    try { entry = JSON.parse(trimmed) } catch { continue }
    if (entry?.type !== 'entity' || typeof entry.name !== 'string') continue
    entities.push({
      name: entry.name,
      entityType: typeof entry.entityType === 'string' ? entry.entityType : '',
      observations: Array.isArray(entry.observations) ? entry.observations.map(String) : [],
    })
  }
  return entities
}

/**
 * Lowercase word tokens, length >=4, stopwords removed.
 * @param {string} text
 * @returns {string[]}
 */
export function tokenize(text) {
  return [...new Set(String(text).toLowerCase().match(/[a-z0-9]{4,}/g) ?? [])]
    .filter((w) => !STOPWORDS.has(w))
}

/**
 * Score entities by distinct query-term coverage of name + observations.
 * Entities with zero overlap are dropped (a recall section of noise is worse
 * than no section).
 * @param {{name: string, observations: string[]}[]} entities
 * @param {string} query
 * @returns {{entity: {name: string, entityType: string, observations: string[]}, score: number}[]}
 */
export function scoreEntities(entities, query) {
  const terms = tokenize(query)
  if (terms.length === 0) return []
  const hits = []
  for (const entity of entities) {
    const haystack = `${entity.name} ${entity.observations.join(' ')}`.toLowerCase()
    const covered = terms.filter((t) => haystack.includes(t))
    if (covered.length > 0) hits.push({ entity, score: covered.length })
  }
  hits.sort((a, b) => b.score - a.score || a.entity.name.localeCompare(b.entity.name))
  return hits
}

/**
 * Render the top-N hits as a compact prompt section (empty string when there
 * is nothing relevant — an empty section contributes nothing at assembly).
 * @param {{entity: {name: string, observations: string[]}, score: number}[]} hits
 * @param {number} maxEntities
 * @returns {string}
 */
export function renderRecall(hits, maxEntities) {
  const top = hits.slice(0, Math.max(0, maxEntities))
  if (top.length === 0) return ''
  const lines = top.map(({ entity }) => {
    const first = (entity.observations[0] ?? '').replace(/\s+/g, ' ').slice(0, 160)
    return first ? `- ${entity.name}: ${first}` : `- ${entity.name}`
  })
  return ['Relevant prior decisions from memory (do not re-derive; cite when useful):', ...lines].join('\n')
}
