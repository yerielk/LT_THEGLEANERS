set -euo pipefail
cd ~/LT_THEGLEANERS
git checkout main
git pull --ff-only                      # 서버 코드가 갈라져 있으면 멈춤 (덮어쓰지 않음)
bash deploy/render-env.sh </dev/null    # .env.production 은 Parameter Store(/lecta/prod)에서 만든다. 실패하면 배포를 멈춘다
sha="${IMAGE_TAG:?IMAGE_TAG (commit sha built by CI) is required}"
unset IMAGE_TAG                         # 이후 compose 는 로컬 "deployed" 태그를 쓴다 (refresh, backup 과 같은 이름)
registry=478715310167.dkr.ecr.ap-northeast-2.amazonaws.com
dc() { docker compose -f docker-compose.prod.yml --env-file .env.production "$@"; }
# 이 스크립트는 ssh 'bash -s' 의 표준입력으로 들어온다. docker compose run 이 표준입력을 읽으면
# 남은 스크립트를 먹어 버려서 그 뒤 줄이 실행되지 않는다. -T 와 </dev/null 로 표준입력을 막는다.
task() { dc run --rm -T mcp npm run "$@" </dev/null; }
# 서버는 빌드하지 않는다. CI 가 ECR 에 올린 이미지를 받아 "deployed" 로 태그하고 띄운다.
aws ecr get-login-password --region ap-northeast-2 | docker login --username AWS --password-stdin "$registry"
for name in web mcp; do
  docker pull "$registry/lecta-$name:$sha" </dev/null
  docker tag "$registry/lecta-$name:$sha" "$registry/lecta-$name:deployed"
done
dc up -d </dev/null
# Caddyfile 은 파일로 마운트돼서 내용만 바뀌면 up -d 가 caddy 를 다시 띄우지 않는다. 바뀐 경우에만 새로 띄운다 (1초 안팎 끊김)
caddy_sum=$(sha256sum deploy/Caddyfile | cut -d' ' -f1)
if [ "$(cat .caddyfile.sha256 2>/dev/null)" != "$caddy_sum" ]; then
  dc up -d --force-recreate caddy </dev/null && echo "$caddy_sum" > .caddyfile.sha256
fi
task db:setup                           # 여러 번 실행해도 안전
# 추천에 쓰는 보조 데이터 (30초 안팎). 실패해도 배포는 계속한다 (다음 배포에서 이어서 채움)
# 표지 색 추출은 이미지 호스트를 기다리느라 오래 걸려서 배포가 아니라 매일 refresh 에서 돈다 (remote-refresh.sh)
task tags:backfill || echo "tags:backfill skipped"
# 이전 배포의 SHA 태그 이미지 정리 (디스크 보호). 롤백은 ECR 에서 다시 받으면 된다
docker image ls --format '{{.Repository}}:{{.Tag}}' | grep "^$registry/lecta-" | grep -v -e ":deployed$" -e ":$sha$" | xargs -r docker rmi || true
docker image prune -f
