# dsh-plugin-web-search

Free web search for DeepSeek Harness with **three engines** and automatic failover. Registers four providers on the `ctx.web` seam, so the **existing `web_search` tool** runs without the billed DeepSeek Search API — same tool, same result shape, zero DeepSeek dependency.

| Provider id | Engine | Cost | Requirement |
|---|---|---|---|
| `searxng` | Local [SearXNG](https://searxng.org) meta-search (Google/Bing/DDG behind the scenes) | Free, unlimited | Docker container on `127.0.0.1:8888` |
| `brave` | [Brave Search API](https://brave.com/search/api/) | Free tier 2,000 queries/month | `BRAVE_SEARCH_API_KEY` exported |
| `duckduckgo` | DuckDuckGo HTML endpoint | Free, no key | Best-effort: captcha-prone from some IPs |
| `auto` | Failover composite over `autoOrder` | — | At least one member available |

## Why

The built-in `web_search` resolves through the base bundle's pinned `web` row (`searchProvider: deepseek-search-api`), which bills against the DeepSeek account balance (HTTP 402 when it is empty). This plugin replaces the endpoint with engines that cost nothing, and `auto` chains them so a single engine outage or captcha never breaks search.

## How it fits DSH

| Seam piece | Value |
|---|---|
| Registration | `ctx.web.registerSearchProvider` per provider (disposers on `dispose`) |
| Contract | `WebSearchProvider` — `available()` is a pure check, no network |
| Failures | `WebError(msg, 'WEB_PROVIDER_ERROR')` — the DeepSeek provider's own code |
| Selection | profile patch pins `web.searchProvider: auto` (id-targeted override); pin any single id to lock one engine |
| Env override | `DSH_WEB_SEARCH_PROVIDER=<id>` feeds the same field |

Failover semantics: `auto` walks `autoOrder`, skips engines whose `available()` is false (for example Brave without a key), returns the first success, and if everything fails raises one error listing every engine's reason. Caller cancellation propagates unchanged and never triggers a fallback.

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

# 4. Optional: Brave engine (free tier, 2-minute signup at brave.com/search/api)
export BRAVE_SEARCH_API_KEY=...   # in the same place GITHUB_TOKEN lives
```

## Config (row `web-search`)

| Key | Default | Bounds | Meaning |
|---|---|---|---|
| `baseURL` | `http://127.0.0.1:8888` | absolute URL | SearXNG root; `/search` is appended |
| `braveBaseURL` | `https://api.search.brave.com/res/v1` | absolute URL | Brave API base; `/web/search` is appended |
| `ddgBaseURL` | `https://html.duckduckgo.com` | absolute URL | DuckDuckGo HTML root; `/html/` is appended |
| `braveApiKeyEnv` | `BRAVE_SEARCH_API_KEY` | UPPER_SNAKE_CASE | environment variable NAME — the value never enters config or git |
| `count` | `10` | 1–50 | results requested per query |
| `timeoutMs` | `15000` | 1000–120000 | per-search network timeout |
| `language` | `""` | any string | engine language hint; empty omits it |
| `autoOrder` | `[searxng, brave, duckduckgo]` | unique known ids | failover order |

Unknown keys are rejected by `Config['~standard'].validate` (hand-rolled, zero-dep, mirrors dsh-plugin-mimo-think).

## Verification gates

```bash
./verify.sh   # bash -n · schema-aware js-yaml parse · npm test (36 tests) · secret scan
```

## Division of labor

escalator = model tier · think = reasoning effort · relay = three-role orchestration · **this plugin = search transport only** — it never touches models, effort, or tool scoping.

## Tests

`node --test` — zero dependencies: URL building per engine, response projection (dates, bounds, entity decoding, malformed-item skipping), Brave auth and rate-limit mapping, DuckDuckGo captcha detection (HTML fixtures), auto failover order/skip/aggregation/cancellation, and the shared provider behavior against a fake `fetch`.
