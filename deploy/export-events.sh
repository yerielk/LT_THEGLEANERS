#!/usr/bin/env bash
# Daily export of the three event tables to S3, run by the server's crontab (10 19 * * * UTC = 04:10 KST).
# Usage: export-events.sh [YYYY-MM-DD]   (default: yesterday, Korean time)
# Each table becomes <table>/dt=<date>/part.ndjson.gz, one JSON object per line. Rerunning a date overwrites the same keys.
# The server role may only put objects in the events bucket, so a bad run can add a file but never delete one.
set -euo pipefail
# cron runs with PATH=/usr/bin:/bin; the AWS CLI is a snap.
export PATH="$PATH:/snap/bin:/usr/local/bin"

LECTA_DIR="${LECTA_DIR:-$HOME/LT_THEGLEANERS}"
EVENTS_BUCKET="${EVENTS_BUCKET:-lecta-events-478715310167}"

# GNU date on the server, BSD date on a Mac. BSD date rolls 02-31 over to 03-03, so compare the round trip.
if date -d 2000-01-01 +%F >/dev/null 2>&1; then
  parse_date() { date -d "$1" +%F 2>/dev/null; }
  yesterday() { TZ=Asia/Seoul date -d yesterday +%F; }
else
  parse_date() { date -j -f %F "$1" +%F 2>/dev/null; }
  yesterday() { TZ=Asia/Seoul date -v-1d +%F; }
fi

D="${1:-$(yesterday)}"
if ! [[ "$D" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || [ "$(parse_date "$D" || true)" != "$D" ]; then
  echo "export-events: bad date '$D', expected YYYY-MM-DD" >&2
  exit 2
fi

tmp="$(mktemp "${TMPDIR:-/tmp}/lecta-events.XXXXXX")"
trap 'rm -f "$tmp" "$tmp.gz"' EXIT

cd "$LECTA_DIR"

failed=""
for table in user_events recommendation_events agent_activity; do
  cols="*"
  # actor is who ran the tool; it stays out of the export.
  if [ "$table" = "agent_activity" ]; then
    cols="id, tool_name, request_id, target_type, target_id, status, duration_ms, safe_summary, created_at"
  fi
  # row_to_json keeps each row on one line (newlines and backslashes are escaped); COPY would double the backslashes.
  # The ::timestamp matters: DATE AT TIME ZONE casts to timestamptz first and shifts the day by 18 hours.
  sql="SELECT row_to_json(t) FROM (SELECT $cols FROM $table WHERE created_at >= (DATE '$D')::timestamp AT TIME ZONE 'Asia/Seoul' AND created_at < (DATE '$D' + 1)::timestamp AT TIME ZONE 'Asia/Seoul' ORDER BY created_at) t"
  if ! docker compose -f docker-compose.prod.yml --env-file .env.production \
    exec -T postgres psql -U lecta -d lecta -At -v ON_ERROR_STOP=1 -c "$sql" > "$tmp"; then
    failed="$failed $table"
    continue
  fi
  gzip -c "$tmp" > "$tmp.gz"
  if ! aws s3 cp "$tmp.gz" "s3://$EVENTS_BUCKET/$table/dt=$D/part.ndjson.gz" --only-show-errors; then
    failed="$failed $table"
    continue
  fi
  echo "export-events: $table dt=$D $(grep -c '' "$tmp" || true) rows"
done

if [ -n "$failed" ]; then
  echo "export-events: failed:$failed" >&2
  exit 1
fi
