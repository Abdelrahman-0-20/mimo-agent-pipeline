#!/usr/bin/env bash
# Integration gate: syntax, schema-aware YAML parse, unit tests, secret scan.
set -euo pipefail
cd "$(dirname "$0")"
export npm_config_cache="${npm_config_cache:-/tmp/npm-cache-dsh}"

echo "check: bash -n install.sh verify.sh"
bash -n install.sh verify.sh

echo "check: cordis.patch.yml parses (schema-aware, !!js stripped)"
npx -y js-yaml@5.5.0 <(sed 's/!!js //g' cordis.patch.yml) >/dev/null

echo "check: npm test"
npm test

echo "check: secret scan"
if grep -rniE '(api[_-]?key|secret|token)[^a-z]{0,4}[=:][^a-z]{0,4}[A-Za-z0-9_-]{20,}' src test cordis.patch.yml package.json; then
  echo "FAIL: possible secret"
  exit 1
fi

echo "PASS"
