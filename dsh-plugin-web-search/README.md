# dsh-plugin-web-search

Free web search for DeepSeek Harness: **two engines queried in parallel** with merged results and mutual failover. Registers three providers on the `ctx.web` seam, so the **existing `web_search` tool** runs without the billed DeepSeek Search API — same tool, same result shape, zero DeepSeek dependency, zero cost.

| Provider id | Engine | Cost | Requirement |
|---|---|---|---|
| `searxng` | Local [SearXNG](https://searxng.org) meta-search (Google/Bing/DDG behind the scenes) | Free forever, unlimited | Docker container on `127.0.0.1:8888` |
| `duckduckgo` | [DuckDuckGo](https://duckduckgo.com/) HTML endpoint | Free, no key, no quota | Best-effort: captcha-prone from some networks |
| `auto` | **Parallel merge** over `autoOrder` (pinned default) | — | At least one member available |

No API keys exist anywhere in this plugin — configuration holds base URLs and the failover order only.

## How the engines work together

`auto` fires **every available engine at the same time**, waits for all of them, and merges the sources:

1. **Priority** follows `autoOrder` (SearXNG's results first, DuckDuckGo-only results appended).
2. **Duplicates are removed by normalized URL** — when both engines return the same page it appears once.
3. **Mutual support** — if SearXNG is down *or* DuckDuckGo answers a captcha, the other engine's results still return; only if **every** engine fails does the tool raise one error listing each engine's exact reason.
4. **Cancellation is sacred** — an abort from the caller propagates unchanged and never triggers a fallback.

## Why

The built-in `web_search` resolves through the base bundle's pinned `web` row (`searchProvider: deepseek-search-api`), which bills against the DeepSeek account balance (HTTP 402 when it is empty). This plugin replaces the endpoint with two engines that cost nothing, queried together for coverage and redundancy.

## How it fits DSH

| Seam piece | Value |
|---|---|
| Registration | `ctx.web.registerSearchProvider` per provider (disposers on `dispose`) |
| Contract | `WebSearchProvider` — `available()` is a pure check, no network |
| Failures | `WebError(msg, 'WEB_PROVIDER_ERROR')` — the DeepSeek provider's own code |
| Selection | profile patch pins `web.searchProvider: auto` (id-targeted override); pin `searxng` or `duckduckgo` to lock one engine |
| Env override | `DSH_WEB_SEARCH_PROVIDER=<id>` feeds the same field |

Fail-visible, not fail-silent: if the plugin is disabled while the pin stays, selection reports `WEB_PROVIDER_CONFIGURED_MISSING` with guidance — no silent fallback to a billed endpoint.

## Install

```bash
# 1. SearXNG container (JSON format enabled — see searxng-settings/settings.yml)
docker run -d --name searxng -p 127.0.0.1:8888:8080 \
  -v "$PWD/searxng-settings/settings.yml:/etc/searxng/settings.yml:ro" \
  searxng/searxng:latest
docker update --restart unless-stopped searxng

# 2. Plugin
DSH_CLI=<harness-cli> ./install.sh

# 3. Pin the provider — add to ~/.dsh/profiles/web/cordis.patch.yml:
#      - id: web
#        config:
#          searchProvider: auto
```

## Config (row `web-search`)

| Key | Default | Bounds | Meaning |
|---|---|---|---|
| `baseURL` | `http://127.0.0.1:8888` | absolute URL | SearXNG root; `/search` is appended |
| `ddgBaseURL` | `https://html.duckduckgo.com` | absolute URL | DuckDuckGo HTML root; `/html/` is appended |
| `count` | `10` | 1–50 | results requested per query (per engine) |
| `timeoutMs` | `15000` | 1000–120000 | per-engine network timeout |
| `language` | `""` | any string | engine language hint; empty omits it |
| `autoOrder` | `[searxng, duckduckgo]` | unique known ids | merge priority (parallel fire order does not matter) |

Unknown keys are rejected by `Config['~standard'].validate` (hand-rolled, zero-dep, mirrors dsh-plugin-mimo-think).

## Verification gates

```bash
./verify.sh   # bash -n · schema-aware js-yaml parse · npm test · secret scan
```

## Division of labor

escalator = model tier · think = reasoning effort · relay = three-role orchestration · **this plugin = search transport only** — it never touches models, effort, or tool scoping.

## Tests

`node --test` — zero dependencies: URL building per engine, response projection (dates, bounds, entity decoding, malformed-item skipping), DuckDuckGo captcha detection (HTML fixtures), parallel-merge semantics (priority, cross-engine dedupe, one-engine-down survival, failure aggregation, cancellation), and the shared provider behavior against a fake `fetch`.
