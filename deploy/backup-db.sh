#!/usr/bin/env bash
# Daily Postgres dump to S3, run by the server's crontab (infra/README.md, 2단계).
# The server role may only put objects under postgres/, so a bad run can add a file but never delete one.
set -euo pipefail
# cron runs with PATH=/usr/bin:/bin; the AWS CLI is a snap.
export PATH="$PATH:/snap/bin:/usr/local/bin"

LECTA_DIR="${LECTA_DIR:-$HOME/LT_THEGLEANERS}"
BACKUP_BUCKET="${BACKUP_BUCKET:-lecta-backups-478715310167}"
DATE="$(TZ=Asia/Seoul date +%F)"

tmp="$(mktemp "${TMPDIR:-/tmp}/lecta-dump.XXXXXX")"
trap 'rm -f "$tmp"' EXIT

cd "$LECTA_DIR"
docker compose -f docker-compose.prod.yml --env-file .env.production \
  exec -T postgres pg_dump -U lecta -Fc lecta > "$tmp"

# An empty file would replace the day's dump with nothing.
if [ ! -s "$tmp" ]; then
  echo "backup-db: pg_dump produced no output" >&2
  exit 1
fi

aws s3 cp "$tmp" "s3://$BACKUP_BUCKET/postgres/lecta-$DATE.dump" --only-show-errors
echo "backup-db: uploaded postgres/lecta-$DATE.dump ($(wc -c < "$tmp" | tr -d ' ') bytes)"
