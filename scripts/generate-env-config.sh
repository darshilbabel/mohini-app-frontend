#!/bin/bash

# Generate env-config.js from environment variables at runtime
# This script should be run when deploying or starting the application
#
# Emits only REACT_APP_* vars actually set in the environment. Unset vars are
# omitted so src/utils/env.ts falls through to build-time values
# (import.meta.env) and then to its own defaults.

set -euo pipefail

# Output file
OUTPUT_FILE="${1:-./public/env-config.js}"

echo "Generating runtime environment configuration..."

# Escape a value for use inside a double-quoted JS string
js_escape() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  s="${s//$'\n'/\\n}"
  s="${s//$'\r'/\\r}"
  s="${s//</\\u003c}"
  printf '%s' "$s"
}

{
  echo "// Runtime environment configuration"
  echo "// Generated at: $(date)"
  echo "// This file is auto-generated. Do not edit manually."
  echo "window._env_ = {"
  for key in $(compgen -e | grep '^REACT_APP_' | sort); do
    printf '  %s: "%s",\n' "$key" "$(js_escape "${!key}")"
  done
  echo "};"
} > "$OUTPUT_FILE"

echo "✓ Environment configuration generated at: $OUTPUT_FILE"
