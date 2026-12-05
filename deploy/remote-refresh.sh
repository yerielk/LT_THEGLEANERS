set -euo pipefail
# Daily metadata refresh, run over SSH by .github/workflows/refresh-metadata.yml (same stdin rule as remote-deploy.sh).
cd ~/LT_THEGLEANERS
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm -T mcp npm run catalog:refresh </dev/null
