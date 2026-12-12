#!/usr/bin/env bash
# mimo-agent-pipeline installer — plugins + pinned memory MCP server
set -euo pipefail

PROFILE="${DSH_PROFILE:-web}"
REG="https://registry.npmjs.org/"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

log()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31mFAIL:\033[0m %s\n' "$*" >&2; exit 1; }

# locate the dsh CLI: DSH_CLI override first, then a PATH `dsh` that must
# actually be DeepSeek Harness (an unrelated Debian "dsh" — Dancer's shell —
# can sit on PATH and otherwise hijack this lookup).
if [ -n "${DSH_CLI:-}" ]; then DSH_BIN="$DSH_CLI"
elif command -v dsh >/dev/null 2>&1 && dsh --version 2>/dev/null | head -1 | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+'; then DSH_BIN=dsh
elif command -v dsh >/dev/null 2>&1; then
  fail "'dsh' on PATH is $(dsh --version 2>&1 | head -1 | cut -c1-60), not DeepSeek Harness — export DSH_CLI=/path/to/dsh"
else fail "dsh not found on PATH — install DeepSeek Harness or export DSH_CLI=/path/to/dsh"
fi

log "Installing plugins into profile '$PROFILE'"
"$DSH_BIN" plugin --profile "$PROFILE" add @michengai/dsh-agency-agents@latest --registry="$REG"
"$DSH_BIN" plugin --profile "$PROFILE" add @michengai/dsh-code-review@latest  --registry="$REG"
"$DSH_BIN" plugin --profile "$PROFILE" add @michengai/dsh-simplify@latest     --registry="$REG"

log "Installing local escalator bundle (dsh-plugin-mimo-escalator)"
"$DSH_BIN" plugin --profile "$PROFILE" add "$SCRIPT_DIR/dsh-plugin-mimo-escalator"

log "Installing local relay bundle (dsh-plugin-mimo-relay)"
"$DSH_BIN" plugin --profile "$PROFILE" add "$SCRIPT_DIR/dsh-plugin-mimo-relay"

log "Installing local think bundle (dsh-plugin-mimo-think)"
"$DSH_BIN" plugin --profile "$PROFILE" add "$SCRIPT_DIR/dsh-plugin-mimo-think"

log "Installing local recall bundle (dsh-plugin-mimo-recall)"
"$DSH_BIN" plugin --profile "$PROFILE" add "$SCRIPT_DIR/dsh-plugin-mimo-recall"

log "Installing local searxng search bundle (dsh-plugin-web-search-searxng)"
"$DSH_BIN" plugin --profile "$PROFILE" add "$SCRIPT_DIR/dsh-plugin-web-search-searxng"

log "Installing pinned memory MCP server (@modelcontextprotocol/server-memory@2026.7.4)"
npm install -g @modelcontextprotocol/server-memory@2026.7.4

log "Next steps:"
cat <<'EOF'
  1. Merge config/cordis.patch.yml.example into $DSH_HOME/profiles/<profile>/cordis.patch.yml
  2. Export MIMO_API_KEY (direct route) and GITHUB_TOKEN (GitHub MCP) on the host
  3. Run ./verify.sh   — must exit 0
  4. Restart dsh web, hard-refresh the browser
EOF
