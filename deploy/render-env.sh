#!/usr/bin/env bash
# Renders .env.production from Parameter Store (/lecta/prod/<NAME> -> NAME=value). Run by remote-deploy.sh.
# Usage: deploy/render-env.sh [--check]
#   --check  compare only: touch nothing, exit 1 and list the differing variable NAMES if the file would change.
# The old file is kept as .env.production.bak when the content changes. Values are never printed.
# An empty value cannot be stored in Parameter Store, so an unset parameter means "empty" (e.g. LECTA_ADMIN_USER_IDS).
set -euo pipefail
export PATH="$PATH:/snap/bin:/usr/local/bin"
umask 077

LECTA_DIR="${LECTA_DIR:-$HOME/LT_THEGLEANERS}"
PARAM_PATH="${PARAM_PATH:-/lecta/prod}"
REQUIRED="DOMAIN BETTER_AUTH_URL BETTER_AUTH_SECRET POSTGRES_PASSWORD"
mode="${1:-}"
if [ -n "$mode" ] && [ "$mode" != "--check" ]; then echo "render-env: unknown argument '$mode'" >&2; exit 2; fi

target="$LECTA_DIR/.env.production"
tmp="$(mktemp "$LECTA_DIR/.env.production.XXXXXX")"   # same directory, so the final mv is atomic
trap 'rm -f "$tmp"' EXIT

raw="$(aws ssm get-parameters-by-path --path "$PARAM_PATH" --with-decryption --region ap-northeast-2 \
  --query 'Parameters[].[Name,Value]' --output text)"
if [ -z "$raw" ]; then echo "render-env: no parameters under $PARAM_PATH" >&2; exit 1; fi

# Exactly two tab-separated fields per line; a value with a tab or newline would break that, so refuse it.
printf '%s\n' "$raw" | awk -F'\t' -v p="$PARAM_PATH/" '
  NF != 2 || index($1, p) != 1 { bad = 1; exit }
  { print substr($1, length(p) + 1) "=" $2 }
  END { exit bad }' | LC_ALL=C sort > "$tmp" \
  || { echo "render-env: unexpected parameter output (value with a tab or newline?)" >&2; exit 1; }

for key in $REQUIRED; do
  grep -q "^$key=" "$tmp" || { echo "render-env: required parameter $PARAM_PATH/$key is missing" >&2; exit 1; }
done

# Compare ignoring comments, blank lines, empty values and order.
normalize() { grep -Ev '^[[:space:]]*(#|$)|^[^=]+=$' "$1" | LC_ALL=C sort || true; }
if [ -f "$target" ]; then
  diff_keys="$(LC_ALL=C comm -3 <(normalize "$target") <(normalize "$tmp") | sed 's/^[[:space:]]*//' | cut -d= -f1 | LC_ALL=C sort -u | paste -sd' ' -)"
else
  diff_keys="(no existing file)"
fi

if [ -z "$diff_keys" ]; then
  echo "render-env: .env.production already matches $PARAM_PATH"
  exit 0
fi
if [ "$mode" = "--check" ]; then
  echo "render-env: differs in: $diff_keys"
  exit 1
fi

if [ -f "$target" ]; then cp -p "$target" "$target.bak"; fi
chmod 600 "$tmp"
mv "$tmp" "$target"
echo "render-env: wrote $(wc -l < "$target" | tr -d ' ') variables from $PARAM_PATH (changed: $diff_keys)"
