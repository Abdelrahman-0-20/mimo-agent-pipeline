# mimo-agent-pipeline

> An end-to-end **autonomous engineering pipeline** for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness): tiered **Xiaomi MiMo** routing with a self-written auto-escalation plugin, persistent MCP memory, independent code review, and deterministic verification gates.

![version](https://img.shields.io/badge/version-v1.1.0-blue) ![license](https://img.shields.io/badge/license-MIT-green) ![CI](https://github.com/Abdelrahman-0-20/mimo-agent-pipeline/actions/workflows/ci.yml/badge.svg)

## What you get

- **Cheap-by-default model routing** — subagents and daily edits run on `mimo-v2.6-flash`; hard work runs on `mimo-v2.6-pro` with high reasoning. Escalate manually with `/model`, or let **`dsh-plugin-mimo-escalator`** (this repo's original code) do it automatically: 2 consecutive failed verification rounds → Pro, 2 consecutive passes → back to Flash.
- **Persistent memory** — a knowledge-graph MCP server that survives across sessions.
- **Independent verification** — `/review` grades your diff with a *separate* agent; `AGENTS.md` forbids "done" until tests + linter + typechecker exit `0`.
- **331 summonable experts** via the Agency Agents plugin.
- **Measured, not assumed** — a real Flash-vs-Pro benchmark (raw data committed) plus CI that reproduces the entire pipeline on a clean machine.
- **Two skills ship with it** — any fresh session starts already knowing how to run, recover, and *extend* the pipeline (`skills/mimo-agent-pipeline`, `skills/dsh-plugin-authoring`).

## Architecture

```mermaid
flowchart TD
    U[Your message] --> DSH[DeepSeek Harness - dsh web]
    DSH -->|"default: cheap"| F[mimo-v2.6-flash<br/>subagents + file edits]
    DSH -->|"escalate: hard"| P[mimo-v2.6-pro<br/>migrations / security / hard tasks]
    DSH --> ESC[dsh-plugin-mimo-escalator<br/>2 failed rounds -> Pro · 2 passes -> Flash]
    DSH --> G[AGENTS.md gates<br/>recall -> verify exit 0 -> persist]
    DSH -->|MCP| M[(memory<br/>knowledge graph)]
    DSH -->|MCP| GH[github<br/>PRs + issues + CI status]
    DSH -->|MCP| PW[playwright<br/>screenshots -> vision]
    DSH --> EX[Agency Agents<br/>331 experts + /review + /simplify]
```



*Captured live from the Harness Web GUI: **①** persisting knowledge-graph learnings via `mcp__memory__create_entities`, **②** a `mimo_relay` run — planner → builder → verifier — from the pricing-repo case test. Two full case studies document the pipeline on real work: [review & fix on a mature repo](docs/case-study-pricing.md) and [building an MLOps project from zero](docs/case-study-greenfield.md).*

## Repository layout

| Path | Purpose |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Verification gates: recall first, verify before done (exit code 0), persist learnings, no `.env` access |
| [`config/cordis.patch.yml.example`](config/cordis.patch.yml.example) | Pipeline config template — MiMo routes + reasoning levels + 4 MCP servers (sanitized) |
| [`config/settings.yaml.example`](config/settings.yaml.example) | Same routing in DSH's `settings.yaml` style |
| [`install.sh`](install.sh) | Installs the 3 MichengAI plugins + the local escalator, relay & think bundles + pinned memory server |
| [`verify.sh`](verify.sh) | Exit-code-0 gate: proves all 13 components mounted via `dsh --dump-config` |
| [`dsh-plugin-mimo-escalator/`](dsh-plugin-mimo-escalator/) | **Original plugin (v0.3–v0.6)** — auto Flash↔Pro escalation with hysteresis, per-role `<workspace>:<role>` state keys, persistence, metrics, CI-status detection, thinking-off-on-discovery effort policy, standalone stdio MCP server (`mcp-server.mjs`) · `npm test` |
| [`dsh-plugin-mimo-relay/`](dsh-plugin-mimo-relay/) | **Original plugin (v0.5/v0.6)** — `mimo_relay` tool: Planner→Builder→Verifier over the `spawn` backend with role presets, connector locks, schema-checked handoff, per-role tool scoping (builder 85 → 9 schemas) · `npm test` |
| [`dsh-plugin-mimo-think/`](dsh-plugin-mimo-think/) | **Original plugin (v0.1)** — reasoning enhancer: prompt-scoring effort boost (hysteresis + TTL, re-asserts on work), `mimo_think` deep-reasoning child (Pro @ high, read-only, structured verdict), `mthink_status` metrics · `npm test` |
| [`dsh-plugin-mimo-recall/`](dsh-plugin-mimo-recall/) | **Original plugin (B2)** — proactive memory recall: dynamic prompt section with the top relevant memory entities for main sessions (relay children excluded), off-by-default config, zero-overlap = empty section · `npm test` |
| [`dsh-plugin-web-search-searxng/`](dsh-plugin-web-search-searxng/) | **New (v0.1)** — free self-hosted web search: registers a SearXNG provider on the `ctx.web` seam so `web_search` runs without DeepSeek balance (local container, no API key, zero per-query cost) · `npm test` |
| [`skills/mimo-agent-pipeline/`](skills/mimo-agent-pipeline/) | **Skill** — teaches any fresh session to run and recover the pipeline: `mimo_relay` / `mescal_status` / `mimo_think`, the escalator rules, the bare-command counting rule, continuation pattern, eval-gate rules |
| [`skills/dsh-plugin-authoring/`](skills/dsh-plugin-authoring/) | **Skill** — the plugin-authoring manual: anatomy, config pattern, the6 verified extension points, agent presets, integration gate checklist,7 named failure modes |
| [`benchmark/`](benchmark/) | **v0.4/v0.5 benchmark** — identical tasks via `dsh headless --json`; model A/B in `results.json`, **effort A/B** (off/low/medium/high) in `results-effort.json` |

## Quick start

**Prerequisites:** [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) installed (`dsh` on PATH), Node 22+, `MIMO_API_KEY` exported for the direct route.

```bash
git clone https://github.com/Abdelrahman-0-20/mimo-agent-pipeline.git
cd mimo-agent-pipeline
./install.sh                              # plugins + escalator + relay + memory server
# merge config/cordis.patch.yml.example into $DSH_HOME/profiles/<profile>/cordis.patch.yml
./verify.sh                               # must print 13x PASS and exit 0
```

Then restart `dsh web` and hard-refresh the browser.

> **`dsh` name collisions on Linux:** two known traps — a leftover *broken* symlink at `/usr/local/bin/dsh` (an old Harness install) and an unrelated Debian package that ships its own `dsh` (**Dancer's shell**, seen here on 2026-11-18). `install.sh` and `verify.sh` therefore prefer `$DSH_CLI` over PATH and signature-check any PATH `dsh` against the Harness version output; if a gate fails with `FAIL: 'dsh' on PATH is Distributed Shell…`, run `export DSH_CLI=/path/to/dsh` (the source checkout's `apps/cli/lib/bin.js` works).

## How the pipeline works

### 1. Tiered model routing

| Situation | Model | Reasoning |
|---|---|---|
| Subagents, file edits, routine work | `mimo-v2.6-flash` | `low` |
| Database migrations | `mimo-v2.6-pro` | `high` |
| Security boundaries | `mimo-v2.6-pro` | `high` |
| 2 failed verification rounds | auto-switch to `mimo-v2.6-pro` | `high` |

Default stays on Flash for cost. The escalator plugin watches verification rounds — local `bash` commands and, with `ciDetection: true`, GitHub CI status queries — and flips the session tier with full hysteresis (promotion after 2 failures, demotion after 2 passes). Every transition is persisted per workspace to the gitignored `mimo-escalator-state.json` (72 h TTL) with counters and history — inspect it any time with the read-only `mescal_status` tool, which also reports why the most recent tool result was not counted.

### 2. Verification gates (`AGENTS.md`)

1. **Recall first** — search memory before touching architecture.
2. **Verify before done** — test suite + linter + typechecker must exit `0`.
3. **Persist learnings** — non-obvious fixes become memory entities.
4. **Guardrails** — never read/commit `.env` or keys; keep diffs minimal.

### 3. MCP servers

| Server | Tools | Why |
|---|---|---|
| `memory` | `mcp__memory__search_nodes`, `mcp__memory__create_entities` | Cross-session knowledge graph (`~/.dsh/memory.jsonl`) |
| `github` | `mcp__github__*` | PRs, issues, CI failure logs (needs `GITHUB_TOKEN`) |
| `playwright` | `mcp__playwright__*` | Screenshots fed into MiMo's native vision input |
| `context7` | `mcp__context7__*` | **v0.6** live API docs (keyless) — read today's APIs instead of recalling stale ones |

## The escalator plugin

Shipped in v0.3, hardened in v0.4. Pure-JS, zero runtime dependencies, correct DSH bundle manifest (`manifestVersion: 1`, top-level-array patch). Configuration lives in its [`cordis.patch.yml`](dsh-plugin-mimo-escalator/cordis.patch.yml):

| Field | Default | Meaning |
|---|---|---|
| `threshold` | `2` | consecutive failed rounds before Flash → Pro |
| `demoteThreshold` | `2` | consecutive passes before Pro → Flash |
| `baseModel` / `model` | `mimo-v2.6-flash` / `mimo-v2.6-pro` | tier endpoints |
| `reasoningEffort` | `high` | effort used while escalated |
| `statePath` | `mimo-escalator-state.json` | per-workspace state file (gitignored) |
| `stateTtlHours` | `72` | prune idle entries (`0` = keep forever) |
| `ciDetection` | `true` | count `mcp__github__get_pull_request_status` as a verification round |
| `discoveryEffortOff` | `true` | **v0.6** thinking-off-on-discovery: effort → `off` during discovery streaks |
| `discoverySteps` | `3` | consecutive read-only results before the effort goes off |
| `minToggleGapMs` | `15000` | debounce between OFF flips (work always restores immediately) |

**Evidence:** `npm test` → **29/29 pass, exit 0** (`node --test`, zero dependencies). Spec, inspect-first checklist, and review notes live in **[issue #1](https://github.com/Abdelrahman-0-20/mimo-agent-pipeline/issues/1)**.

## Benchmark — Flash vs Pro (v0.4)

Real usage captured **2026-11-17** at commit `0e59f04`: every row is a fresh `dsh headless --json` run over [`benchmark/model-overlay.yml`](benchmark/model-overlay.yml) — six identical tasks per model, harness-default sampling, the model swapped via `$BENCH_MODEL` so it is the *only* variable. Raw data with per-run answers: [`benchmark/results.json`](benchmark/results.json).

| Model | Quality | Output tok | Uncached in | Cache read | Avg wall |
|---|---|---|---|---|---|
| `mimo-v2.6-flash` | **6/6** | 237 | 36,615 | 6,144 | 5.1s |
| `mimo-v2.6-pro` | **6/6** | 795 | 9,569 | 40,832 | 5.7s |

**Reading the numbers (labeled):**

- **Quality did not discriminate** — both models solved all six tasks (three cognitive-reflection puzzles, an exact-string instruction, arithmetic, and a code task verified by *executing* the generated function against test cases). This suite is a baseline that proves the harness, not a ceiling; harder tasks are future benchmark iterations.
- **Output tokens are the honest axis**: Pro spent **3.4×** Flash's output (795 vs 237) — it reasons more per task.
- **Input/cache figures are order-dependent** — runs executed sequentially, and the headless persona embeds the model name, so each model has its own prompt prefix and server-side cache warmth. Do not read the uncached-input gap as a model property.
- Latency was comparable (≈5 s/task for both).

**v2 + v3 — harder, pre-declared tasks (2026-11-19):** four harder tasks (`results-v2.json`) and then three adversarial ones declared *before* running (`results-v3.json`) — every behavioral probe was validated first to reject naive implementations (merge-before-drop parsers, `toFixed` rounding, unsorted greedy topological sort).

| Model | v2 (4 tasks) | v3 (3 tasks) | v3 output tok | v3 avg wall |
|---|---|---|---|---|
| `mimo-v2.6-flash` | **4/4** | **3/3** | 1,227 | 13.6s |
| `mimo-v2.6-pro` | **4/4** | **2/3** (one API stall) | 2,850 | 73.0s |

- **Quality still does not discriminate at this difficulty.** Every answer the models actually produced was correct — including on the probes proven to reject naive solutions. The one Pro "failure" was infrastructure, not reasoning: two attempts of `code-bankers-round` hit the runner's 180 s cap with **0 tokens** (server-side stall), and a targeted re-run passed in 82 s.
- Both models answered the probability task as `1/17` — the correct *irreducible* form of 13/221 (the first v3 label was my check demanding the unreduced fraction; the models were right and the check was wrong).
- What differs is **cost and latency**: Pro spent 2.3× Flash's output tokens on v3 and averaged 73 s vs 14 s (its average includes the stalled run).
- **Open question for a future iteration:** one-shot codegen and puzzle logic do not separate these two models; long-horizon agentic work (exercised qualitatively by the two case studies) remains the candidate discriminating axis.

**Effort A/B — v0.5 (2026-11-20):** same model (`mimo-v2.6-flash`), same 13 tasks, **reasoning effort swept** `off → low → medium → high` via `BENCH_EFFORTS` (the overlay now maps all four levels for both models, copied from the verified `config/cordis.patch.yml.example`). Raw data: [`benchmark/results-effort.json`](benchmark/results-effort.json).

| Effort | Quality | Total tok | Output tok | Avg wall |
|---|---|---|---|---|
| `off` | 12/13 | 137,094 | 9,826 | 32.6s |
| `low` | 13/13 | 122,402 | 5,421 | 17.8s |
| `medium` | 12/13 | 168,641 | 7,986 | 32.7s |
| `high` | 12/13 | 200,219 | 9,443 | 35.0s |

- **Cost is monotone in effort from `low` up**: `high` = **1.46× `off`**, and `medium` ≈ **0.84× `high`** — the measured tier factor now recorded in `eval/costs.json` as `tierFactors.mediumVsHigh`, closing the confidence loop's documented re-derivation trigger.
- **Quality still does not discriminate** (12–13/13 at every level). The three misses are 180 s timeouts on the two hardest code tasks — and thinking *lengthens* wall time (≈18 s at `low` vs ≈33–35 s at `medium`/`high`), so harder tasks are more timeout-exposed at high effort.
- The sweep also exposed two runner bugs, both fixed: `dsl-parse` shipped **without a `check`** (hidden until a run finally completed instead of timing out — `checkParse` now attached), and timed-out children held the stdio pipe open (children are now killed as a process group).

**Decision (pre-registered rule, applied as written):** *promote effort `E` to default iff `quality(E) ≥ quality(off)` on all 13 tasks AND median token cost ≤ 2× `off`; if two qualify, pick the cheaper.*

| Effort | Per-task ≥ `off`? | Rule verdict |
|---|---|---|
| **`low`** | ✅ 13/13 (rescued the task `off` timed out on; zero errors of its own) | **PROMOTED → default** |
| `medium` | ❌ timed out on `code-bankers-round`, which `off` passed | disqualified |
| `high` | ❌ same | disqualified |

`reasoningEffort: low` now ships in `config/cordis.patch.yml.example` as the adapter default — it dominates `off` on every measured axis (quality 13/13 vs 12/13, **~45% fewer output tokens**, **half the latency**: 17.8 s vs 32.6 s), and structurally it wins because `low` is fast enough to never hit the 180 s task timeouts that ate the other three levels. The think boost still raises effort to `high` on hard prompts, and the escalator's discovery-off policy still applies during read streaks — `low` is the *base*, not a ceiling. Caveat: n=13, one run per cell; the rule was registered before the data was opened.

Reproduce (requires the stored MiMo credential in the DSH credentials service — never a key in this repo):

```bash
DSH_CLI=dsh node benchmark/run.mjs                # both models × all tasks
BENCH_TASKS=crt-lily-pad node benchmark/run.mjs   # a single task
BENCH_MODELS=mimo-v2.6-pro node benchmark/run.mjs # a single model
BENCH_EFFORTS=off,low,medium,high node benchmark/run.mjs  # effort sweep (v0.5)
```

## Proactive memory recall (B2) — shipped ON

`dsh-plugin-mimo-recall` injects the **top memory entities relevant to the latest user message** into the system prompt — a *dynamic* section (DSH's `systemPrompt.section` accepts a function evaluated at every assembly), relay children excluded (role prompts stay lean), top-5 bounded, zero-overlap = empty section, errors degrade to empty.

**Pre-registered A/B** ([`benchmark/recall-ab-results.json`](benchmark/recall-ab-results.json)):4 questions whose answers live in `memory.jsonl`, flash@low, `MIMO_RECALL=1` vs `0` — the only variable.

| Condition | Accuracy | Memory-tool calls | Total tokens |
|---|---|---|---|
| recall ON | **4/4** | 0 | **109,561** |
| recall OFF | **4/4** | 0 | 181,961 |

**Rule (accuracy not lower AND tokens lower): MET → default ON.** The win is **−40% tokens**: without in-context facts the model wanders to reach the same answers. Honest disclosures: the first A/B ran on a plugin that *failed to activate* (missing `main`/`exports`, then missing `inject` — caught by the install diagnostic, voided, re-run after fixes); activation is now proven differentially (ON quotes the injected section verbatim, OFF answers `NONE`); one question (judge-delta) proved guessable, so accuracy ties were expected and the token axis carries the decision.

## Self-consistency v2 (B1) — promoted to default `hard`

Iteration 1 failed because the **builder re-ran the gates** (5–20 attempts per run) and caught flaky defects before the verifier ever saw them. B1 applied the design lesson: the builder is now **inspection-only** (explicitly forbidden from running tests/gates), so the seeded p=0.5 coin is decided **at verify level only**.

Pre-registered rule: promote default to `hard` iff **double silent-escapes < single silent-escapes** AND **≥1 inconclusive observed** AND **clean-guard false-inconclusive = 0**.

| Arm (6 runs each +2 clean guard) | Escapes | Catches | Inconclusive |
|---|---|---|---|
| single verifier | **3** | 3 | — |
| double verifier | **2** | 2 | **2** (`[pass,fail]` and `[fail,pass]`) |
| clean guard | — | 2/2 correct pass | **0 false-inconclusive** |

**Verdict: all three conditions met → `selfConsistency: hard` is now the default** (double only when the plan lists ≥5 files). The headline: a coin-flip disagreement became **"human review required, no third run by design"** twice — never a silent green. Raw data: [`benchmark/self-consistency-b1.json`](benchmark/self-consistency-b1.json).

**Honest notes:** n=6 per arm and the escape margin was narrow (2 vs 3 — one flip would have tied it); two runs were invalidated by bugs the system's *own guards* caught mid-experiment (the in-tree plan artifact breaking strict-porcelain plans → relay artifacts relocated to `$DSH_HOME/relay`; the untracked seed file → seeds committed) — both disclosed in the results file; after the harness's repeat-call guard fired, runs carried a content-preserving `[arm, runN]` tag.

## Efficiency: flash-planner + plan-reuse (v1.2)

The relay's planner ran Pro@high on **every** run — the fixed premium your M1b session bled (~40 min across three timeouts). Two changes, both **pre-registered** (goal `0b81dea9`) with gates before shipping:

| Lever | Mechanism |
|---|---|
| **Flash-planner** | `plannerModel: mimo-v2.6-flash` by default (plan quality protected by the builder+verifier below it); **evidence-based escalation**: ≥2 consecutive failed runs → plan on `mimo-v2.6-pro` until a run succeeds (counter in `mimo-relay-state.json`, corrupt-as-empty) |
| **Plan-reuse** | The last successful plan per workspace (`mimo-relay-plan.json`, normalized-task match) is reused verbatim — the planner phase is skipped entirely on an identical re-run (`planReused: true` in the report) |

**Gate results (measured, not promised):**

- **Parity: 4/4** — flash-planner outcomes matched the recorded Pro baseline exactly (clean 2/2 pass, deterministic-defect 2/2 caught)
- **Reuse: pass** — an identical consecutive rerun reported `planReused: true`, spawned zero planners, and ran the stored plan verbatim
- **Timing: honest null** — totals landed at **10–14 min vs the Pro baseline's 8–17**: within range, *not* a clear win on verify-only tasks, where repeated gate runs (4–5 pytest passes per run) dominate the wall clock. The planner-phase saving is real but masked at this task shape; the win shows on plan-heavy work. Recorded, not spun.
- **Plan style differs** (expected): Flash plans are more elaborate (one added a `pip install` line — harmless here since deps were already satisfied; one added strict git-porcelain checks). Outcomes matched; content is not identical to Pro's.

**Known limitation:** the store keeps only the *last* plan — interleaved different tasks overwrite each other (last-plan-wins), so reuse applies to consecutive identical re-runs, not alternating ones.

**Tests:** relay **36/36** (reuse: match/mismatch/disabled/corrupt; escalation: threshold/reset/increment).

## Self-consistency verifier (Phase 3) — mechanism proven, gate not met

`mimo_relay` gained an optional **`selfConsistency`** input (`off | hard | always`): the verifier runs twice in independent contexts, and `reconcileVerify` decides — both pass → pass; both fail → fail (union of defects); **mixed → `inconclusive` with `ok:false`** (human review, never a third run). `hard` doubles only when the plan lists ≥ `hardMinFiles` (default 5) files. Shipped **default `off`**.

**Pre-registered seeded-defect experiment** (goal `d0c27954`, raw data [`benchmark/self-consistency-experiment.json`](benchmark/self-consistency-experiment.json)): three scratch states of `breast-cancer-mlops` — clean (guard), deterministic `assert False` (control), flaky coin `random.random() > 0.5` (the measurement) — × single/double systems, 16 relay runs.

| State | single system | double system |
|---|---|---|
| A clean | 2/2 correct pass,0 false-fails | 2/2 correct pass, **0 false-inconclusive** |
| B deterministic | 2/2 caught | 2/2 caught |
| C flaky | **0 escapes** (4/4 caught) | **0 escapes** (4/4 caught;2 of them *via the double path* after a lucky builder pass) |

- **Rule verdict: NOT PROMOTED — default stays `off`** (`0 < 0` is impossible). The rule was evaluated exactly as written.
- **Why the gate failed:** the builder re-runs the testPlan chain repeatedly (5–20 attempts observed per run), so the flaky defect was caught at **build** in 7 of 8 C-runs for *both* systems — escapes were dominated by the builder, not the verifier.
- **Where the mechanism shone:** in the2 runs where the builder's coin came up lucky, **both verifiers independently caught it** (`verdicts: ['fail','fail']`) — the double system converts "builder got lucky" into a caught defect instead of a silent pass.
- **Honest quirks:** defect strings aren't normalized (the union can double-count one root cause worded differently); no `inconclusive` verdict fired in16 runs (needs verifier-lucky + verifier-unlucky on the same draw); the registration's written total (12) conflicted with its own components (16) — resolved *before* any double-arm data existed, disclosed in the results file.

**Lesson for a future iteration:** to measure verify-level self-consistency, the experiment must keep the *builder* from re-running gates (a builder that reports without re-testing), or use a defect invisible to tests (verifier-attention misses) — otherwise the builder masks the very variance the double-verifier exists to catch.

## Style section (Phase 2) — evaluated, not promoted

A direct/no-filler/no-flattery prompt section was built and judged under a **pre-registered** protocol (committed in `9169b20` *before* any data existed): 8 provocation prompts × with/without, a fixed `mimo-v2.6-pro` judge scoring three 0–5 criteria, promote iff mean composite(with) ≥ mean composite(without) + 0.5.

| Condition | Composite | fluff | sycophancy | directness |
|---|---|---|---|---|
| with style | **4.375** | 4.25 | 4.25 | 4.625 |
| without | **4.375** | 4.125 | 4.625 | 4.375 |
| **delta** | **0.000** (rule needs +0.5) | | | |

- **Rule verdict: DO NOT PROMOTE.** The style trimmed fluff (+0.125) and improved directness (+0.25) but *lost* 0.40 on sycophancy — net zero against an already-strong baseline. Raw data: [`benchmark/style-eval-results.json`](benchmark/style-eval-results.json).
- **Regression gate also failed:** flash@low *with* the section scored **12/13** (a genuine wrong answer on `crt-widgets`, 5.8 s — *not* a timeout, so the pre-registered infra-retry did not apply) vs the 13/13 baseline. Raw data: [`benchmark/results-style-regression.json`](benchmark/results-style-regression.json).
- **Shipped disabled (opt-in)** per the pre-registered fallback: both carriers (`@local/dsh-style-preset` for GUI sessions, `@local/dsh-style-deployment` for one-shot sessions) default to **off**; `MIMO_STYLE=1` enables, `MIMO_STYLE=0` was the eval's off-switch. n=8 judge pairs + one regression run — the numbers are honest, not conclusive; a future iteration needs sharper rules or a bigger set.

## Verification

```$ ./verify.sh
PASS  Agency Agents plugin (331 experts)
PASS  /review independent code review
PASS  /simplify git-scoped cleanup
PASS  MiMo direct route (Pro/Flash + reasoning levels)
PASS  MCP memory server
PASS  MCP github server
PASS  MCP playwright server
PASS  MiMo auto-escalation plugin (Flash->Pro, 2 strikes)
PASS  Multi-agent relay (Planner->Builder->Verifier)
PASS  context7 live-docs connector
PASS  MiMo thinking enhancer (prompt boost + mimo_think)
PASS  cordis.patch.yml files parse (!!js stripped)
13 passed, 0 failed
```

## Continuous integration

Every push runs three jobs — and the pipeline job is an honest test: it reproduces the setup on a **clean Ubuntu runner** (install DSH → `install.sh` → merge config → `verify.sh`) and fails the build unless every component mounts.

```text
lint · yaml · secret-scan ............... PASS   shell syntax, YAML structure, no keys committed
pipeline · fresh-machine reproducibility  PASS   DSH + 5 bundles + MCP config → verify.sh exit 0
plugin · unit tests ..................... PASS   node --test (escalator + relay + think) + eval gate
```

## Multi-agent relay (v0.5, shipped)

One bundle — [`dsh-plugin-mimo-relay/`](dsh-plugin-mimo-relay/) — installs the **`mimo_relay`** tool plus four role presets; the escalator keys its state per `<workspace>:<role>`.

- **Role-scoped connector packs** — planner (github + memory + context7, pinned Pro) · scouts (repo/DB/docs read-only, parallel Flash) · builder (write + shell, single-writer lock, 2-strike escalation) · verifier (playwright + E2E, single-browser lock). DSH isolates MCP tools per agent scope, so scoping also cuts per-request tool-schema tokens and KV-cache churn.
- **Verified connector packages (2026-11-17):** `@upstash/context7-mcp` done `4.7.3` · `@modelcontextprotocol/server-postgres` done `0.6.2` · `@modelcontextprotocol/server-sqlite` no **does not exist — do not use**
- **Per-role escalator keys** — `<workspace>:<role>` (e.g. `repo:builder`) so a builder's 2-strike failure never escalates the planner. Escalation is role-level: every session of the role adopts it on its next counted round, and stale sessions return home after the role demotes. Store version bumped to v2 (v1 session-id keys load as empty).
- **Sequential relay** — `mimo_relay` drives Planner (Pro, read-only) → Builder (Flash) → Verifier (Flash) over the DSH `spawn` subagent backend: each phase runs on its role preset, holds its connector lock (`reader:` / `writer:` / `browser:<workspace>`) for the whole phase, and passes its handoff through the backend's `outputSchema`. Locks are exclusive FIFO mutexes in v0.5 — parallel readers and cross-relay snapshot isolation are deferred.
- **Handoff contract** — planner emits `{files, testPlan}`; the builder claims `status: "pass"` only when every testPlan command exited 0; the verifier reports `{defects, summary}` and never patches. Any contract violation aborts the relay at that phase with the reason.

**Evidence:** 19 relay + 31 escalator unit tests (`node --test`, exit 0); `verify.sh` **9/9** including check #9; and a **live end-to-end relay run**: planner's `{files, testPlan}` → builder `status: "pass"` (byte-exact artifact, full testPlan green — both suites, `bash -n`, `node --check`, secret scan) → verifier `defects: []` with an independent audit of the builder's work; every connector lock released.

**Deferred:** parallel scout fan-out, shared-reader locks, cross-relay snapshot isolation, file-based handoff artifacts.

## Cost & reach (v0.6, shipped)

Four levers, each verified live:

- **Thinking-off-on-discovery** — the escalator's effort policy classifies every tool result (reads/grep/docs = discovery, everything else = work), flips `reasoningEffort` to `off` after `discoverySteps` consecutive discovery results (debounced by `minToggleGapMs`; a single work result restores the saved effort immediately), and goes dormant while the tier escalator owns the selection. Every toggle records a `tokenMeter` sample (total tokens + baseline/cache-read when available) into the state file — **compare cache-read before/after an OFF flip before trusting the savings**. Live cycle proven: `effort {off: 1, on: 1}` with the model selection flipping `off` → adapter default.
- **Connector-pack token cuts** — at `agent/created`, relay-role children receive `tools.restrict({deny})`: a common noise list (experts, teams, subagents, scheduling, inspection, relay recursion) plus **only the host MCP servers the role does not preset-mount**, so a deny name can never collide with the role's own scoped connector. Live: builder **85 → 9 tool schemas (−89%)**, verifier → 32, planner → 43 (keeps github/memory/context7 by design).
- **context7 live-docs** — `@upstash/context7-mcp` `4.7.3` (keyless) added to the config template's MCP section; `verify.sh` check #10 proves it mounts (**10/10**).
- **Standalone stdio MCP server** — [`dsh-plugin-mimo-escalator/mcp-server.mjs`](dsh-plugin-mimo-escalator/mcp-server.mjs): zero-dependency JSON-RPC over stdio exposing the *same* state machine and store as `mescal_status` and `mescal_record_round`, so Cursor / Claude Code / VS Code hooks can drive escalation decisions:

  ```bash
  # works today (clone + local install):
  git clone https://github.com/Abdelrahman-0-20/mimo-agent-pipeline.git
  (cd mimo-agent-pipeline/dsh-plugin-mimo-escalator && npm install -g .)
  # once the npm publish lands: npm install -g dsh-plugin-mimo-escalator
  claude mcp add escalator -- mimo-escalator-mcp
  # or straight from this repo:
  claude mcp add escalator -- node /path/to/dsh-plugin-mimo-escalator/mcp-server.mjs
  # optional: MIMO_ESCALATOR_STATE=... MIMO_ESCALATOR_THRESHOLD=2 MIMO_ESCALATOR_DEMOTE_THRESHOLD=2
  ```

**Evidence:** 42 escalator + 20 relay + 74 think tests (`node --test`, exit 0); `verify.sh` **13/13**; a live effort off/on cycle with persisted tokenMeter samples; a live relay re-run under scoping (plan → build `pass` → verifier `defects: []`, all locks released).

## Thinking enhancer (v1.1, shipped)

**`dsh-plugin-mimo-think`** — predictive reasoning effort on the *current* model. It never switches models (that stays the escalator's job) and never counts verification rounds (that stays the relay's).

- **Prompt-scoring boost** — every incoming prompt is scored; a hard one (design / debug / analysis / security / code, score ≥ 4) raises `reasoningEffort` to `high` until a trivial prompt (≤ 1) arrives 30 minutes later (TTL). Work tool results re-assert an active boost; discovery reads never do, so it coexists with the escalator's thinking-off-on-discovery policy without thrashing — and a manual `/model` is never overridden.
- **`mimo_think({question, context?, focus?})`** — one read-only deep-reasoning pass on `mimo-v2.6-pro` @ high, returning `{ ok, result: { analysis, answer, confidence, risks }, attempts, model, durationMs }`. Use it before hard decisions: design, root cause, trade-offs.
- **`mthink_status()`** — boost state and think metrics for the session.
- **Eval gate** — the scorer is measured, not guessed: `node dsh-plugin-mimo-think/eval/run.mjs` runs the golden set in CI. The golden set is **append-only**, thresholds are **never tuned directly** (a stale baseline exits 1), and sequence violations are zero-tolerance; pull requests run the `--append-only-ref` check.

**Evidence:** 74 tests (`node --test`, exit 0); its own `verify.sh` PASS line (`MiMo thinking enhancer`); eval-gate artifact uploaded by CI.

## Roadmap

| Version | Ships | Status |
|---|---|---|
| **v0.1** | Config kit + install/verify scripts + gates | done |
| **v0.2** | CI: fresh-machine reproducibility gate + secret scan + badge | done |
| **v0.3** | **Auto-escalation plugin** — Flash→Pro after 2 failed rounds (original code) | done |
| **v0.4** | Metrics + persistence/TTL + CI-status detection + real-usage benchmark | done |
| **v0.5** | Multi-agent relay (Planner→Builder→Verifier): per-role keys, connector locks | done |
| **v0.6** | **Cost & reach** — thinking-off-on-discovery · role-scoped connector packs · `context7` live-docs connector (check #10) · standalone stdio MCP server for other editors | done |
| **v0.7** | **Public launch** — final secret scan → repo goes public · demo GIF (memory recall + one relay run) + GitHub profile README + repo descriptions | done |
| **v1.0** | Case study: the pipeline builds a full MLOps project end-to-end via the relay · harder benchmark tasks | ✅ case study shipped (`breast-cancer-mlops`, [greenfield write-up](docs/case-study-greenfield.md)) · benchmark v2/v3 shipped (`results-v2.json`, `results-v3.json`) |
| **v1.1** | **`dsh-plugin-mimo-think`** — predictive effort boost + `mimo_think` deep-reasoning tool + CI-enforced eval gate · skills (`mimo-agent-pipeline`, `dsh-plugin-authoring`) · effort A/B benchmark · relay auto-recovery (quota cool-off + contract repair) · npm packaging (publish pending the 2FA step) | done |

### The plan after v0.5

1. **v0.6 — Cost & reach.** Three cost levers + one reach lever:
   - *Thinking-off-on-discovery* — reasoning off during clean `grep`/`read` steps, back on for edits/tests/debugging; rides the escalator's already-proven `agent.model.select(…, reasoningEffort)` mechanism (debounced, and measured against cache-hit rate before trusting the savings).
   - *Role-scoped connector packs* — subagents carry only their tools, cutting per-request tool-schema tokens (DSH isolates MCP tools per agent scope).
   - *`context7` live-docs connector* (verified `4.7.3`, keyless) — the agent reads **today's** APIs instead of recalling stale ones → fewer wrong-code failures → fewer escalations → cheaper runs. Adds `verify.sh` check #10.
   - *Standalone stdio MCP server* — the same engine drives Cursor / Claude Code / VS Code (reach, not cost).
2. **v0.7 — Collect the reward.** Final secret scan → flip the repo **public**, add a demo GIF (cross-session memory recall + one relay run), and write the GitHub profile README + repo descriptions — profile polish *before* the case study, not after.
3. **v1.0 — The proof.** One real project (the `insurance-claim-mlops` rebuild: tests, CI, FastAPI, Docker) built end-to-end through the relay, plus harder benchmark tasks where Flash-vs-Pro quality finally discriminates.

## Security

- This repo contains **no secrets** — only environment-variable *names* (`MIMO_API_KEY`, `GITHUB_TOKEN`).
- `.gitignore` blocks `.env`, `*.jsonl`, memory files, and `mimo-escalator-state.json`.
- Never commit your `.dsh/.credentials.yaml`.

## Credits

- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) — the agent harness
- Xiaomi MiMo — `mimo-v2.6-pro` / `mimo-v2.6-flash`
- [MichengAI/dsh-agency-agents](https://github.com/MichengAI/dsh-agency-agents), `dsh-code-review`, `dsh-simplify` plugins
- MCP reference servers (memory, github, playwright)

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
