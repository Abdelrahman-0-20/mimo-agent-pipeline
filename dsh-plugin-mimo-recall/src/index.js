/**
 * dsh-plugin-mimo-recall — proactive memory recall for the mimo-agent-pipeline.
 *
 * On every prompt assembly of a MAIN session, a dynamic section injects the
 * memory entities most relevant to the latest user message (scored by term
 * coverage over the memory MCP's JSONL store). Relay children (planner /
 * builder / verifier / scout) are excluded so role prompts stay lean.
 *
 * Config.enabled gates everything (default false — the A/B switch lives in
 * the bundle patch as an env expression). An empty section contributes
 * nothing at assembly, so disabled/no-match is free.
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseMemoryJsonl, scoreEntities, renderRecall } from './recall.js'

/** Ordering only: agents must exist before apply lists them (cold-boot rule). */
export const inject = ['agents']

/** Presets whose prompts must never grow a recall section. */
const ROLE_PRESETS = new Set(['planner', 'builder', 'verifier', 'scout'])

/** Prompt slot: after file references (900), before tool guidance (1000). */
const RECALL_ORDER = 950

const DEFAULTS = {
  enabled: false,
  maxEntities: 5,
}

function issue(path, message) {
  return { path, message }
}

/** Hand-rolled Standard Schema — synchronous, zero dependencies (house pattern). */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'mimo-pipeline',
    validate(value) {
      const input = value && typeof value === 'object' ? value : {}
      const issues = []
      const out = { ...DEFAULTS }
      if (input.enabled !== undefined) {
        if (typeof input.enabled !== 'boolean') issues.push(issue('enabled', 'enabled must be a boolean'))
        else out.enabled = input.enabled
      }
      if (input.maxEntities !== undefined) {
        if (!Number.isInteger(input.maxEntities) || input.maxEntities < 1 || input.maxEntities > 20) {
          issues.push(issue('maxEntities', 'maxEntities must be an integer between1 and20'))
        } else out.maxEntities = input.maxEntities
      }
      const unknown = Object.keys(input).filter((k) => !(k in DEFAULTS))
      for (const key of unknown) issues.push(issue(key, `unknown config key: ${key}`))
      return issues.length > 0 ? { issues } : { value: out }
    },
  },
}

/**
 * Register the recall section for one agent and keep its latest message.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{enabled: boolean, maxEntities: number}} config
 * @param {object} agent
 * @param {Map<object, string>} lastMessage
 */
function installRecall(ctx, config, agent, lastMessage) {
  return agent.ctx.inject(['systemPrompt'], (scope) => {
    scope.systemPrompt.section({
      name: 'mimo:recall',
      order: RECALL_ORDER,
      text: () => {
        if (!config.enabled) return ''
        try {
          const preset = ctx.get('agentPresets')?.presetForSession(agent.session)
          if (preset !== null && preset !== undefined && ROLE_PRESETS.has(preset)) return ''
          const message = lastMessage.get(agent)
          if (!message) return ''
          const memoryPath = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'memory.jsonl')
          const entities = parseMemoryJsonl(readFileSync(memoryPath, 'utf8'))
          return renderRecall(scoreEntities(entities, message), config.maxEntities)
        } catch {
          return '' // recall must never break a prompt assembly
        }
      },
    })
  })
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{enabled: boolean, maxEntities: number}} config
 */
export function apply(ctx, config) {
  const lastMessage = new Map()
  const fibers = new Map()

  const install = (agent) => {
    if (fibers.has(agent)) return
    fibers.set(agent, installRecall(ctx, config, agent, lastMessage))
  }

  for (const agent of ctx.agents.list()) install(agent)

  ctx.on('agent/created', ({ agent }) => { install(agent) })
  ctx.on('agent/inbox/inserted', ({ agent, message }) => {
    const blocks = Array.isArray(message?.content) ? message.content : []
    const text = blocks.filter((b) => b?.type === 'text').map((b) => b.text).join(' ')
    if (text.trim() !== '') lastMessage.set(agent, text.slice(0, 4000))
  })
  ctx.on('agent/disposed', ({ agent }) => {
    lastMessage.delete(agent)
    const fiber = fibers.get(agent)
    fibers.delete(agent)
    if (fiber && typeof fiber.dispose === 'function') {
      Promise.resolve(fiber.dispose()).catch(() => {})
    }
  })
}
