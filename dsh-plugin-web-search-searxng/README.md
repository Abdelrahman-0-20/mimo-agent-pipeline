# dsh-plugin-web-search-searxng

Free, self-hosted **web search** for DeepSeek Harness. Registers a [SearXNG](https://searxng.org) provider on the `ctx.web` seam, so the **existing `web_search` tool** runs against a local meta-search instance instead of the billed DeepSeek Search API — same tool, same result shape, **zero per-query cost**.

## Why

The built-in `web_search` resolves through the base bundle's pinned `web` row (`searchProvider: deepseek-search-api`), which bills against the DeepSeek account balance (HTTP 402 when it is empty). This plugin adds a provider that costs nothing: a local SearXNG container aggregating Google/Bing/DuckDuckGo.

## How it fits DSH

| Seam piece | Value |
|---|---|
| Registry id | `searxng` |
| Registration | `ctx.web.registerSearchProvider` (disposer on `dispose`) |
| Contract | `WebSearchProvider` — `available()` is a pure URL check, no network |
| Failures | `WebError(msg, 'WEB_PROVIDER_ERROR')` — the DeepSeek provider's own code |
| Selection | profile patch pins `web.searchProvider: searxng` (id-targeted override) |
| Env override | `DSH_WEB_SEARCH_PROVIDER=searxng` feeds the same field |

**Fail-visible, not fail-silent:** if the plugin is disabled while the pin stays, selection reports `WEB_PROVIDER_CONFIGURED_MISSING` with guidance — no silent fallback to a billed endpoint.

## Install

```bash
# 1. SearXNG container (JSON format enabled — see searxng-settings/settings.yml)
docker run -d --name searxng -p 127.0.0.1:8888:8080 \
  -v "$PWD/searxng-settings/settings.yml:/etc/searxng/settings.yml:ro" \
  searxng/searxng:latest

# 2. Plugin
DSH_CLI=<harness-cli> ./install.sh

# 3. Pin the provider — add to ~/.dsh/profiles/web/cordis.patch.yml:
#      - id: web
#        config:
#          searchProvider: searxng
```

## Config (row `searxng-search`)

| Key | Default | Bounds | Meaning |
|---|---|---|---|
| `baseURL` | `http://127.0.0.1:8888` | absolute URL | SearXNG root; `/search` is appended |
| `count` | `10` | 1–50 | results requested per query |
| `timeoutMs` | `15000` | 1000–120000 | per-search network timeout |
| `language` | `""` | any string | SearXNG `language` param; empty omits it |

Unknown keys are rejected by `Config['~standard'].validate` (hand-rolled, zero-dep, mirrors dsh-plugin-mimo-think).

## Verification gates

```bash
./verify.sh   # bash -n · schema-aware js-yaml parse · npm test · secret scan
```

## Division of labor

escalator = model tier · think = reasoning effort · relay = three-role orchestration · **this plugin = search transport only** — it never touches models, effort, or tool scoping.

## Tests

`node --test` — zero deps: URL building, response projection (dates, bounds, malformed-item skipping), provider behavior against a fake `fetch` (HTTP/network/JSON failures → `WEB_PROVIDER_ERROR`, caller cancellation rethrown unchanged).
