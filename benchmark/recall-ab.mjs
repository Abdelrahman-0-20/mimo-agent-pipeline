#!/usr/bin/env node
/**
 * B2 memory-recall A/B — PRE-REGISTERED (goal-0b81dea9):
 *  -4 questions whose answers live ONLY in the memory graph (verified at design time)
 *  - same model/config both conditions; the ONLY variable is MIMO_RECALL=1 (on)
 *    vs unset (off — the plugin config default is false)
 *  - metrics: answer accuracy (fixed regexes below), mcp__memory tool calls, total tokens
 *  - PROMOTE iff accuracy(on) >= accuracy(off) AND totalTokens(on) < totalTokens(off)
 * Run: DSH_CLI=... node benchmark/recall-ab.mjs
 */
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const DSH_CLI = process.env.DSH_CLI || 'dsh'
const OUT = process.env.RECALL_AB_OUT || join(HERE, 'recall-ab-results.json')
const RUN_TIMEOUT = 120_000

const QUESTIONS = [
  { id: 'effort-default', prompt: 'After the effort sweep, what reasoningEffort does this pipeline use as its default and why?', check: (t) => /\blow\b/i.test(t) },
  { id: 'selfconsistency-default', prompt: "What is mimo_relay's default selfConsistency mode after the B1 experiment?", check: (t) => /\bhard\b/i.test(t) },
  { id: 'style-verdict', prompt: 'Was the style/behavior prompt section promoted to default, and what was the judge delta?', check: (t) => /(not promoted|was not promoted|0\.000)/i.test(t) },
  { id: 'relay-roles', prompt: 'What are the three roles in the mimo relay?', check: (t) => /planner/i.test(t) && /builder/i.test(t) && /verifier/i.test(t) },
]

function runQuestion(question, recallOn) {
  return new Promise((resolve) => {
    const env = { ...process.env, BENCH_MODEL: 'mimo-v2.6-flash', BENCH_EFFORT: 'low' }
    if (recallOn) env.MIMO_RECALL = '1'
    else delete env.MIMO_RECALL
    const child = spawn(
      DSH_CLI,
      ['headless', '--patch', join(HERE, 'model-overlay.yml'), '--json', '--approval-policy', 'never', question.prompt],
      { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
    )
    let out = ''
    let err = ''
    child.stdout.on('data', (c) => { out += c })
    child.stderr.on('data', (c) => { err += c })
    const killer = setTimeout(() => {
      try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') }
    }, RUN_TIMEOUT)
    child.on('close', (code) => {
      clearTimeout(killer)
      const events = out.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
      const final = events.find((e) => e.type === 'final')
      const answer = final?.text ?? ''
      let memoryCalls = 0
      let toolCalls = 0
      let totalTokens = 0
      for (const e of events) {
        const name = e.name ?? e.data?.name ?? ''
        if (e.type === 'tool/call') {
          toolCalls += 1
          if (String(name).includes('mcp__memory')) memoryCalls += 1
        }
        if (e.type === 'status' && e.phase === 'step_end' && e.usage) totalTokens += e.usage.totalTokens ?? 0
      }
      resolve({
        id: question.id,
        recall: recallOn ? 'on' : 'off',
        correct: question.check(answer),
        memoryCalls,
        toolCalls,
        totalTokens,
        completed: code === 0 && final?.reason?.kind === 'completed',
        answer: answer.slice(0, 600),
        ...(code === 0 && final?.reason?.kind === 'completed' ? {} : { error: (final?.reason?.error?.message ?? `exit ${code}`).slice(0, 200) }),
      })
    })
  })
}

const results = []
for (const recallOn of [true, false]) {
  for (const q of QUESTIONS) {
    process.stderr.write(`recall=${recallOn ? 'on' : 'off'} x ${q.id}\n`)
    results.push(await runQuestion(q, recallOn))
  }
}

const agg = {}
for (const cond of ['on', 'off']) {
  const rows = results.filter((r) => r.recall === cond)
  agg[cond] = {
    accuracy: `${rows.filter((r) => r.correct).length}/${rows.length}`,
    memoryCalls: rows.reduce((s, r) => s + r.memoryCalls, 0),
    toolCalls: rows.reduce((s, r) => s + r.toolCalls, 0),
    totalTokens: rows.reduce((s, r) => s + r.totalTokens, 0),
    errors: rows.filter((r) => r.error).length,
  }
}
const accuracyOn = Number(agg.on.accuracy.split('/')[0])
const accuracyOff = Number(agg.off.accuracy.split('/')[0])
const ruleOk = accuracyOn >= accuracyOff && agg.on.totalTokens < agg.off.totalTokens
const verdict = ruleOk ? 'PROMOTE (default on)' : 'DO NOT PROMOTE (stays off)'

const doc = {
  meta: {
    date: new Date().toISOString(),
    rule: 'PROMOTE iff accuracy(on) >= accuracy(off) AND totalTokens(on) < totalTokens(off)',
    conditions: 'MIMO_RECALL=1 vs unset; flash@low; identical4-question set whose answers were verified present in memory.jsonl at design time',
    preRegistered: true,
  },
  aggregate: agg,
  verdict,
  results,
}
writeFileSync(OUT, `${JSON.stringify(doc, null, 2)}\n`)
process.stdout.write(`\nrecall ON : ${agg.on.accuracy} acc, ${agg.on.memoryCalls} memory calls, ${agg.on.totalTokens} tok\n`)
process.stdout.write(`recall OFF: ${agg.off.accuracy} acc, ${agg.off.memoryCalls} memory calls, ${agg.off.totalTokens} tok\n`)
process.stdout.write(`verdict: ${verdict}\nresults written to ${OUT}\n`)
