#!/usr/bin/env bash
# Install this plugin into the current dsh profile.
# NOTE: /usr/bin/dsh on PATH may be another shell — point DSH_CLI at the
# Harness CLI (source checkout wrapper) when the default misbehaves.
set -euo pipefail
cd "$(dirname "$0")"
DSH_CLI="${DSH_CLI:-dsh}"
"$DSH_CLI" plugin add "$(pwd)"
echo "Installed. Now pin the provider in the profile patch:"
echo "  add to ~/.dsh/profiles/web/cordis.patch.yml:"
echo "    - id: web"
echo "      config:"
echo "        searchProvider: auto"
echo "No API keys required — both engines (SearXNG, DuckDuckGo) are free."
