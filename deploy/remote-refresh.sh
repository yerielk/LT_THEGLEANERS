set -euo pipefail
# Daily metadata refresh and cover colour backfill, run over SSH by .github/workflows/refresh-metadata.yml (same stdin rule as remote-deploy.sh).
cd ~/LT_THEGLEANERS
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm -T mcp npm run catalog:refresh </dev/null
# 읽지 못한 표지는 30일 동안 다시 시도하지 않는다. 실패해도 refresh 결과는 그대로 둔다
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm -T mcp npm run palettes:extract -- 400 </dev/null || echo "palettes:extract skipped"
