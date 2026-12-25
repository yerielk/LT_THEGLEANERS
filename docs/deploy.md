# 배포 가이드 (서버 1대)

EC2 또는 Lightsail 한 대에 `docker-compose.prod.yml`로 웹, MCP 서버, PostgreSQL, Caddy(HTTPS)를 함께 올린다.

```
인터넷 → Caddy :443 (인증서 자동 발급)
          ├─ /mcp*  → mcp:3333   (MCP 서버)
          └─ 그 외  → web:3000   (Next.js)
                       └─ postgres:5432 (외부에 열지 않음)
```

## 1. 서버 준비

- 인스턴스: Ubuntu 24.04, 메모리 2GB 이상(t4g.small 이상). 이미지 빌드에 메모리가 들어서 1GB면 스왑을 2GB 잡는다.
- 보안 그룹: 80, 443만 전체 허용. 22는 닫혀 있다. 서버 접속은 `aws ssm start-session --target i-019341bc049beddda`(hanjoon만, `infra/README.md` 4단계).
- 탄력적 IP를 붙이고, 도메인의 A 레코드를 그 IP로 연결한다.
- Docker 설치: `curl -fsSL https://get.docker.com | sh`, 이후 `sudo usermod -aG docker $USER`로 권한을 주고 다시 로그인한다.

## 2. 카카오 설정

Kakao Developers → 내 애플리케이션에서 다음을 설정한다.

- 플랫폼 → Web: 사이트 도메인 `https://<도메인>`
- 카카오 로그인: 활성화, Redirect URI `https://<도메인>/api/auth/callback/kakao`
- 동의항목: 닉네임, 프로필 사진

## 3. `.env.production`

레포 루트에 만든다. `.env.*`는 git에 올라가지 않는다.

| 변수 | 값 |
| --- | --- |
| `DOMAIN` | `lecta.example.com` (스킴 없이) |
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` |
| `BETTER_AUTH_URL` | `https://lecta.example.com` |
| `BETTER_AUTH_SECRET` | `openssl rand -hex 32` |
| `KAKAO_CLIENT_ID` | REST API 키 |
| `KAKAO_CLIENT_SECRET` | Client Secret을 켰을 때만 |
| `LECTA_ADMIN_USER_IDS` | Agent lab을 볼 사용자 id, 쉼표로 구분 (5단계) |

`DEMO_MODE`는 넣지 않는다. `BETTER_AUTH_URL`이 localhost가 아니면 웹 서버가 시작을 거부한다.

## 4. 실행

```bash
git clone https://github.com/yerielk/LT_THEGLEANERS.git && cd LT_THEGLEANERS
git checkout feat/auth-postgres
dc() { docker compose -f docker-compose.prod.yml --env-file .env.production "$@"; }

# 서버는 빌드하지 않는다. CI(deploy.yml)가 ECR 에 올린 이미지를 받아 실행한다.
# ECR 로그인, 이미지 받기, db:setup(마이그레이션 + 카탈로그 seed), 실행, 헬스체크를 이 순서로 한다. 여러 번 실행해도 안전.
IMAGE_TAG=<ECR 에 올라간 커밋 SHA> bash deploy/remote-deploy.sh
curl https://<도메인>/api/health # {"status":"ok", ...}
```

## 5. 관리자 지정

카카오로 한 번 로그인한 뒤 id를 확인해 `LECTA_ADMIN_USER_IDS`에 넣고 웹만 다시 띄운다.

```bash
dc exec postgres psql -U lecta -d lecta -c "select id, name, created_at from users order by created_at desc limit 5"
dc up -d web
```

## 6. 업데이트와 백업

```bash
# main 에 머지하면 GitHub Actions 가 이미지를 빌드해 ECR 에 올리고 SSM 으로 서버에 배포한다.
# 같은 커밋(또는 이전 커밋)을 수동으로 다시 올릴 때:
IMAGE_TAG=<커밋 SHA> bash deploy/remote-deploy.sh
```

배포가 실패했을 때:

- `db:setup`이 실패하면 배포를 멈춘다. 기존 컨테이너는 그대로 돈다.
- 새 컨테이너가 약 2분 안에 헬스체크(`web`의 `/api/health`, `mcp`의 `/health`)를 통과하지 못하면 직전 이미지로 되돌리고 배포는 실패로 끝난다. 로그에 `ROLLBACK FAILED`가 있으면 되돌리기도 실패한 것이니, 정상이던 커밋 SHA로 위 명령을 다시 실행한다.
- 되돌리는 것은 이미지뿐이다. DB 마이그레이션, `.env.production`, 서버의 git 체크아웃은 새 버전 그대로다. 마이그레이션 중에도, 되돌린 뒤에도 옛 코드가 새 스키마로 돌기 때문에 컬럼 삭제나 이름 변경은 그 컬럼을 쓰지 않는 코드를 먼저 배포한 다음 배포에서 한다.

외부 카탈로그 메타데이터는 약관상 보관 기한이 있다(TMDB 90일, 카카오 책 1일). `.github/workflows/refresh-metadata.yml`이 매일 03:00(KST)에 SSM으로 `npm run catalog:refresh`를 실행해 기한이 지난 작품을 다시 받아 온다. Actions 탭에서 수동으로도 돌릴 수 있다.

같은 스크립트(`deploy/remote-refresh.sh`)가 `catalog:refresh` 뒤에 두 단계를 더 돌린다. `links:wikidata`는 Wikidata에서 원작·각색 관계를 받아 `work_links`를 갱신하고, `reasons:embed`는 공개 전시와 에디토리얼 노트를 임베딩해 `work_reason_vectors`를 갱신한다. 둘 다 실패해도 나머지 단계는 계속 돌고, 추천 엔진은 어제 데이터를 그대로 쓴다.

임베딩 모델은 `mcp` 서비스의 `model-cache` 볼륨(`/app/.data/models`)에 저장한다. 첫 실행은 모델(약 150 MB)을 받느라 오래 걸리고, 이후에는 볼륨의 캐시를 쓴다. 메모리는 t4g.small(2GB)에서 돌아가는 수준이다. 임베딩 작업은 `run --rm` 컨테이너에서 돌고 끝나면 메모리를 돌려주지만, 웹·DB와 동시에 올라가므로 메모리가 모자라 실패하면 `reasons:embed skipped`만 남고 엔진은 어제 벡터를 그대로 쓴다. 자세한 내용은 [taste-engine-v2.md](taste-engine-v2.md)에 있다.

시드(손으로 넣은 132개)와 같은 작품이 외부 카탈로그에서 한 번 더 들어온 경우("Parasite"와 TMDB "기생충")는 아래로 확인하고 합친다. 기본은 목록만 출력하고, `--apply`를 붙이면 합친다. 합치기 전에 백업을 먼저 받는다.

```bash
dc run --rm -T mcp npm run catalog:dedupe </dev/null
dc run --rm -T mcp npm run catalog:dedupe -- --apply </dev/null
```

매일 백업: 서버 crontab이 04:00(KST)에 `deploy/backup-db.sh`를 실행해 DB 덤프를 S3(`lecta-backups-478715310167`, 30일 보관)에 올린다. 디스크 전체는 EBS 스냅샷으로 매일 7개를 보관한다. 설정과 복구 절차는 `infra/README.md` 2단계에 있다.

```bash
0 19 * * * $HOME/LT_THEGLEANERS/deploy/backup-db.sh >> $HOME/backup-db.log 2>&1   # 서버 시간대가 UTC일 때
```

매일 이벤트 로그 내보내기: 같은 서버 crontab이 04:10(KST)에 `deploy/export-events.sh`를 실행해 `user_events`, `recommendation_events`, `agent_activity`의 전날(KST) 행을 S3(`lecta-events-478715310167`)에 올린다. 설정, 지난 데이터 채우기, 실패 시 재실행은 `infra/README.md` 6단계에 있다.

```bash
10 19 * * * $HOME/LT_THEGLEANERS/deploy/export-events.sh >> $HOME/export-events.log 2>&1   # 서버 시간대가 UTC일 때
```

## 알아둘 점

- 요청 한도(rate limit)는 프로세스 메모리에 있다. 서버를 여러 대로 늘리면 Redis 같은 공유 저장소로 옮겨야 한다.
- 작품 이미지는 Wikimedia의 비자유 이미지를 직접 링크한다. 공개 서비스로 운영하기 전에 사용 근거를 확인한다.
- AI 앱은 `https://<도메인>/mcp`에 개인 MCP 키(`Authorization: Bearer`)로 연결한다. claude.ai 웹의 커스텀 커넥터는 OAuth를 요구할 수 있어 별도 확인이 필요하다.
