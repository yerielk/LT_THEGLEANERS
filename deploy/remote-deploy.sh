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
# --no-deps: 일회성 작업이 떠 있는 postgres 를 다시 만들지 않게 한다.
task() { dc run --rm -T --no-deps mcp npm run "$@" </dev/null; }

# web 과 mcp 가 DB 까지 연결됐는지 컨테이너 안에서 확인한다 (web 포트는 밖에 열려 있지 않다). 4초 간격으로 30번까지 기다린다.
probe() { dc exec -T "$1" node -e "fetch('$2',{signal:AbortSignal.timeout(5000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" </dev/null 2>/dev/null; }
healthy() {
  local try
  for try in $(seq 30); do
    if probe web http://127.0.0.1:3000/api/health && probe mcp http://127.0.0.1:3333/health; then return 0; fi
    sleep 4
  done
  return 1
}
# 직전 배포의 이미지("previous")로 되돌린다. DB 마이그레이션은 되돌리지 않는다.
# if/|| 안에서 불리면 set -e 가 꺼지므로 실패를 직접 돌려준다.
rollback() {
  local name
  for name in web mcp; do
    docker image inspect "$registry/lecta-$name:previous" >/dev/null 2>&1 || { echo "rollback: no previous lecta-$name image" >&2; return 1; }
  done
  for name in web mcp; do
    docker tag "$registry/lecta-$name:previous" "$registry/lecta-$name:deployed" || return 1
  done
  dc up -d </dev/null || return 1
  healthy
}

# 서버는 빌드하지 않는다. CI 가 ECR 에 올린 이미지를 받아 마이그레이션한 뒤 "deployed" 로 태그하고 띄운다.
aws ecr get-login-password --region ap-northeast-2 | docker login --username AWS --password-stdin "$registry"
for name in web mcp; do
  docker pull "$registry/lecta-$name:$sha" </dev/null
done

# 1. 마이그레이션 먼저. 새 이미지를 SHA 태그로 한 번 실행한다. 그동안 기존 컨테이너와 "deployed" 태그는 그대로다.
#    postgres 는 꺼져 있을 때만 띄운다 (첫 배포). 여러 번 실행해도 안전
dc up -d --no-recreate --wait postgres </dev/null
if ! IMAGE_TAG="$sha" task db:setup; then
  echo "deploy: db:setup failed for $sha. The running containers were not touched." >&2
  exit 1
fi

# 2. 새 이미지로 교체. 직전 이미지는 되돌릴 수 있게 "previous" 로 남긴다 (첫 배포에는 없다)
for name in web mcp; do
  if docker image inspect "$registry/lecta-$name:deployed" >/dev/null 2>&1; then
    docker tag "$registry/lecta-$name:deployed" "$registry/lecta-$name:previous"
  fi
  docker tag "$registry/lecta-$name:$sha" "$registry/lecta-$name:deployed"
done

# 3. 띄우고 헬스체크. 어느 쪽이든 실패하면 직전 이미지로 되돌리고, 배포는 실패로 끝낸다
if ! dc up -d </dev/null || ! healthy; then
  echo "deploy: $sha is not healthy, rolling back" >&2
  dc logs --tail 50 web mcp </dev/null >&2 || true
  if rollback; then
    echo "deploy: rolled back to the previous images. $sha is not deployed." >&2
  else
    echo "deploy: ROLLBACK FAILED, the site may be down. See docs/deploy.md section 6." >&2
  fi
  exit 1
fi

# Caddyfile 은 파일로 마운트돼서 내용만 바뀌면 up -d 가 caddy 를 다시 띄우지 않는다. 바뀐 경우에만 새로 띄운다 (1초 안팎 끊김)
caddy_sum=$(sha256sum deploy/Caddyfile | cut -d' ' -f1)
if [ "$(cat .caddyfile.sha256 2>/dev/null)" != "$caddy_sum" ]; then
  dc up -d --force-recreate caddy </dev/null && echo "$caddy_sum" > .caddyfile.sha256
fi
# 추천에 쓰는 보조 데이터 (30초 안팎). 실패해도 배포는 계속한다 (다음 배포에서 이어서 채움)
# 표지 색 추출은 이미지 호스트를 기다리느라 오래 걸려서 배포가 아니라 매일 refresh 에서 돈다 (remote-refresh.sh)
task tags:backfill || echo "tags:backfill skipped"
# 이전 배포의 이미지("previous" 와 옛 SHA 태그) 정리 (디스크 보호). 이후의 롤백은 ECR 에서 다시 받으면 된다
docker image ls --format '{{.Repository}}:{{.Tag}}' | grep "^$registry/lecta-" | grep -v -e ":deployed$" -e ":$sha$" | xargs -r docker rmi || true
docker image prune -f
