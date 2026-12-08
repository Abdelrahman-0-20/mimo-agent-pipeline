# dsh-plugin-mimo-recall

Proactive memory recall for the **mimo-agent-pipeline**: instead of waiting for the agent to remember to search the memory graph, the top memory entities relevant to the latest user message are injected into the system prompt as a bounded section.

- **Dynamic by design** — the section's text is a function evaluated at every prompt assembly (DSH's `systemPrompt.section` accepts `text: string | (ctx) => string`), so it always reflects the newest message and the current memory file.
- **Role-scoped out** — relay children (planner/builder/verifier/scout) never receive it: role prompts stay lean (the division-of-labor rule).
- **Bounded and quiet** — top `maxEntities` (default5) entities, first observation truncated to160 chars; zero relevant overlap contributes an **empty section** (nothing is injected), and any error degrades to empty (recall must never break a prompt assembly).
- **Off by default** — `enabled: false` in code; the bundle patch wires the A/B switch (`MIMO_RECALL=1`).

## Config

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `false` | Master toggle |
| `maxEntities` | `5` | Top-N entities injected (1–20) |

State: none of its own — it reads `$DSH_HOME/memory.jsonl` (the memory MCP's store) read-only at assembly time.

## Tests

`npm test` — parsing (corrupt-as-empty), tokenization, coverage scoring (zero-overlap dropped, deterministic tie-break), bounded rendering, config validation.
