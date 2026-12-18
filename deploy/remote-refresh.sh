set -euo pipefail
# Daily metadata refresh and cover colour backfill, run over SSH by .github/workflows/refresh-metadata.yml (same stdin rule as remote-deploy.sh).
cd ~/LT_THEGLEANERS
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm -T mcp npm run catalog:refresh </dev/null
# Wikidata에서 원작·각색 관계를 받아 work_links를 갱신한다. 실패하면 어제 데이터를 그대로 둔다
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm -T mcp npm run links:wikidata </dev/null || echo "links:wikidata skipped"
# 공개 전시와 에디토리얼의 노트를 임베딩해 work_reason_vectors를 갱신한다. 실패하면 어제 벡터를 그대로 둔다
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm -T mcp npm run reasons:embed </dev/null || echo "reasons:embed skipped"
# 읽지 못한 표지는 30일 동안 다시 시도하지 않는다. 실패해도 refresh 결과는 그대로 둔다
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm -T mcp npm run palettes:extract -- 400 </dev/null || echo "palettes:extract skipped"
# Kakao 책에는 분류가 없어서 Claude가 제목과 소개글로 장르를 붙인다. 장르가 없는 책만 다루고, 실패해도 refresh 결과는 그대로 둔다
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm -T mcp npm run genres:backfill </dev/null || echo "genres:backfill skipped"
