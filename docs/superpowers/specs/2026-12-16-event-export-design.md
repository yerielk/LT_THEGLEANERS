# 이벤트 로그를 S3로 내보내기 설계

2026-12-16. 인프라 고도화 8번. clickhouse-lab(PR #35)을 운영 데이터와 연결하는 가장 싼 길.

## 의도

운영에서 생기는 행동 이벤트를 잃지 않고 쌓아 두고, hanjoon이 Mac의 로컬 ClickHouse로 필요할 때 분석한다. 비용은 지금 수준을 유지한다. 나중에 웹 서비스의 추천이 최근 행동을 실시간으로 읽을 수 있는 자리도 함께 마련한다.

## 현재 상태 (2026-12-16, origin/main 7672a9f)

- `user_events`(LIKED, UNLIKED, SAVED, UNSAVED, WORK_VIEWED)는 앱이 `CLICKHOUSE_URL`이 있을 때만 ClickHouse로 보낸다(`src/lib/analytics/clickhouse.ts`의 `recordUserEvent`). 운영에는 ClickHouse가 없어서 운영의 행동 이벤트는 지금 어디에도 남지 않는다.
- 기록 위치: `toggleLike`, `ensureLike`, `toggleSave`, `ensureSave`(`src/lib/services/library.ts`), 작품 상세 렌더(`src/app/works/[id]/page.tsx`, 추천 패널에서 오면 `via: recommendation`).
- `recommendation_events`(추천 노출, 추천에서 추가)는 Postgres에 쓰고, 같은 행을 `sendRecommendationEvents`로 ClickHouse에도 보낸다(`src/lib/recommendation/engine.ts`, `src/lib/services/exhibitions.ts`).
- `agent_activity`(MCP 도구 호출)는 Postgres에만 있다(`mcp/tools.ts`의 `logActivity`). `actor` 칸에는 `agent (<사용자 이름>)`이 들어간다.
- 운영 서버는 t4g.small(메모리 1,834MB 중 여유 742MB, 스왑 482MB 사용 중, 디스크 4.9GB 남음). ClickHouse를 같은 서버에 올릴 여유가 없다.
- 매일 04:00 KST에 `deploy/backup-db.sh`가 cron으로 `pg_dump`를 S3에 올린다. 서버 역할 `lecta-web`은 백업 버킷 `postgres/`에 `PutObject`만 할 수 있다. 컨테이너에서도 인스턴스 역할을 쓸 수 있다(IMDS hop limit 2).
- 배포(`deploy/remote-deploy.sh`)가 `npm run db:setup`으로 drizzle 마이그레이션을 적용한다.

## 목표, 비목표, 반목표

**목표**
- 운영의 `user_events`, `recommendation_events`, `agent_activity`가 매일 S3에 하루 단위 파일로 쌓인다. S3가 영구 이벤트 로그다.
- `user_events`는 Postgres에 기록된다. 추천이 나중에 최근 행동을 ms 단위로 읽을 수 있다.
- 서비스 코드(`src/`, `mcp/`)는 ClickHouse를 전혀 모른다.
- Mac에서 명령 하나로 S3의 운영 이벤트를 로컬 ClickHouse에 올려 쿼리한다.

**비목표**
- 실시간 추천에서 `user_events`를 읽는 일 (다음 단계)
- Postgres의 오래된 이벤트 지우기 (지금 양으로는 필요 없음)
- Athena, Glue 카탈로그, 운영 ClickHouse 서버
- 내보내기 실패 알림 (6번의 SNS 토픽 `lecta-alerts`로 나중에 붙인다)
- `agent_activity`에 `user_id` 칸 추가

**반목표 (이렇게 되면 실패다)**
- 이벤트 기록이 실패해서 좋아요, 저장, 작품 페이지가 실패하거나 눈에 띄게 느려진다.
- S3에 사람 이름이나 이메일을 담은 칸(`agent_activity.actor`, 사용자 테이블의 이름, 이메일)이 영구히 남는다. 사용자가 직접 입력한 검색어는 예외로 받아들인다(아래 결정).
- 내보내기를 두 번 돌리면 S3 데이터가 두 배가 된다.
- 월 비용이 눈에 띄게 오른다.

## 방법 비교

| | A. Postgres에 쌓고 매일 S3로 내보내기 (선택) | B. 앱에서 Firehose로 바로 보내기 |
|---|---|---|
| 흐름 | 앱이 Postgres에 기록, 서버 cron이 전날 행을 NDJSON.gz로 S3에 올림 | 앱이 `PutRecordBatch`, Firehose가 5분 안팎 모아 S3에 씀 |
| 비용 | 0 | 월 몇 센트 (GB당 0.029 USD, 레코드마다 5KB로 올림) |
| 유실 | 없음 (DB에 먼저 기록) | Firehose 호출이 실패하면 사라짐 |
| 실시간 추천 | 같은 테이블을 읽으면 됨 | 따로 저장소 필요 |

뺀 안: 앱이 메모리에 모았다가 S3에 직접 쓰기(배포마다 컨테이너를 다시 만들어 모아 둔 이벤트가 사라짐), 같은 서버에 ClickHouse(메모리, 디스크 부족), ClickHouse용 EC2 추가(월 9.4-17 USD로 비용이 두세 배), Athena(혼자 Mac에서 쿼리하는 용도라 로컬 ClickHouse로 충분하고, 실시간 추천에는 몇 초 걸리는 비동기 쿼리라 맞지 않음).

**결정: A** (사용자 선택, 2026-12-16). 내보낼 테이블은 셋 다(사용자 결정). ClickHouse는 앱에서만 제거하고 로컬 분석 도구로 남긴다(사용자 결정).

**개인정보 관련 결정** (사용자, 2026-12-16)
- `agent_activity.safe_summary`는 그대로 내보낸다. 검색 도구(`search_works`, `search_curations`, `search_external_works`, 큐레이션 목록)는 사용자가 입력한 검색어 `query`를 담는데, 검색 분석 가치를 위해 받아들인다.
- `user_id`는 내부 id 그대로 내보낸다(해시하지 않음). Mac에서 다른 테이블과 조인하기 위해서다. 회원 탈퇴 시 S3 기록 삭제는 필요해질 때 따로 만든다.

## 설계

### 1. `user_events` 테이블 (Postgres)

| 칸 | 타입 |
|---|---|
| `event_id` | `uuid` 기본 키 |
| `user_id` | `text not null` |
| `event_type` | `text not null` (LIKED, UNLIKED, SAVED, UNSAVED, WORK_VIEWED) |
| `target_type` | `text not null` (WORK, CURATION) |
| `target_id` | `text not null` |
| `actor_kind` | `text not null` (user, demo, agent) |
| `props` | `jsonb not null default '{}'` (문자열 값만) |
| `created_at` | 기존 `ts()` 도우미, `not null default now()` |

인덱스 `user_events_user_created_idx (user_id, created_at)`, `user_events_created_idx (created_at)`(내보내기용). 외래 키는 두지 않는다. 로그라서 사용자나 작품이 지워져도 남아야 한다. 마이그레이션은 `npm run db:generate`로 만든 `drizzle/0011_*.sql`.

### 2. 앱에서 기록

- `recordUserEvent(actor, event, db = getDb()): Promise<void>`를 `src/lib/services/user-events.ts`에 둔다. `UserEvent`, `UserEventType` 타입은 지금 것을 그대로 옮긴다.
- 로그인하지 않은 사람(`actor.userId`가 없음)은 기록하지 않는다.
- 호출하는 쪽은 `await`한다. 함수는 절대 throw하지 않고, 실패하면 `[user-events]` 경고 한 줄만 남긴다. fire-and-forget을 쓰지 않는 이유: 서비스 함수는 테스트에서 PGlite `db`를 넘겨받는데, 기다리지 않은 insert가 테스트 DB가 닫힌 뒤에 돌면 불안정해진다. insert 한 번은 1ms 안팎이다.
- 기록 위치와 기록 조건(실제로 행이 추가되거나 지워졌을 때만, 이동은 `action: move`)은 #35와 같다. 서비스 함수가 받은 `db`를 그대로 넘긴다.

### 3. 앱에서 ClickHouse 제거

- `src/lib/recommendation/engine.ts`, `src/lib/services/exhibitions.ts`에서 `sendRecommendationEvents`와 그것 때문에 생긴 코드(`createdAt` 미리 정하기, 트랜잭션 밖의 `added` 변수)를 없애고 #35 이전 모양으로 되돌린다.
- `src/lib/analytics/clickhouse.ts`의 `insertAsync`, `sendRecommendationEvents`, `recordUserEvent`, `flushAnalytics`, `toClickHouseRow`, `RECOMMENDATION_EVENTS_DDL`, `USER_EVENTS_DDL`를 지운다. 남는 `clickhouseConfig`, `clickhouseQuery`는 스크립트만 쓰므로 `scripts/clickhouse.ts`로 옮긴다. `src/lib/analytics/`는 없어진다.
- 성공 조건: `grep -ri clickhouse src mcp`가 아무것도 찾지 못한다.

### 4. 매일 내보내기 (`deploy/export-events.sh`)

- 인자: 날짜 `YYYY-MM-DD` 하나(선택). 없으면 어제(KST). 형식이 다르면 아무것도 하지 않고 실패한다(날짜가 SQL에 들어가므로).
- 테이블마다 그 날짜(KST 00:00 이상 24:00 미만)의 행을 `created_at` 순으로 한 줄에 JSON 하나씩 뽑아 gzip으로 묶고 `s3://lecta-events-478715310167/<테이블>/dt=<날짜>/part.ndjson.gz`에 올린다. 같은 날짜를 다시 돌리면 같은 키를 덮어쓴다.
- 뽑는 방법: `docker compose ... exec -T postgres psql -U lecta -d lecta -At -v ON_ERROR_STOP=1 -c "SELECT row_to_json(t) FROM (...) t"`. `COPY ... TO STDOUT`는 텍스트 형식에서 역슬래시를 두 번 써서 JSON을 깨뜨리므로 쓰지 않는다.
- 칸: `user_events`, `recommendation_events`는 모든 칸. `agent_activity`는 `actor`를 뺀 모든 칸(`agent (<사용자 이름>)`이 들어 있다). `safe_summary`는 그대로 넣는다(위 결정).
- 행이 0개인 날도 빈 gzip을 올린다. 파일이 없으면 "그날 내보내기가 돌지 않았다"로 읽을 수 있게.
- 한 테이블이라도 뽑기에 실패하면 그 테이블은 올리지 않고, 나머지는 계속한 뒤 실패 코드로 끝난다.
- `backup-db.sh`와 같은 틀: `set -euo pipefail`, cron용 `PATH`, `LECTA_DIR`, `EVENTS_BUCKET` 환경 변수로 바꿀 수 있음, 임시 파일은 `trap`으로 정리, 테이블마다 결과 한 줄 출력.
- cron: `10 19 * * *`(UTC 19:10 = KST 04:10, 백업 10분 뒤), 출력은 `$HOME/export-events.log`. 런북대로 SSM 세션에서 설치한다.
- 처음 한 번: 운영에 있는 가장 이른 `created_at` 날짜부터 어제까지 날짜 인자로 반복 실행(백필). 런북에 명령을 적는다.

### 5. AWS (Terraform, `infra/prod`)

- 버킷 `lecta-events-478715310167`: 버전 관리 켬, 이전 버전은 30일 뒤 삭제(서버가 하루 파일을 잘못 덮어써도 30일 안에 되살릴 수 있음), SSE-S3, 퍼블릭 접근 차단 4개, `prevent_destroy`. 현재 버전에는 만료가 없다(영구 로그).
- 서버 역할 `lecta-web` 정책에 문장 하나 추가: `s3:PutObject` on `arn:aws:s3:::lecta-events-478715310167/*`. 읽기, 목록, 삭제는 없다.
- plan 기대값: 버킷 관련 5개 추가, 역할 정책 1개 변경, destroy 0.

### 6. Mac에서 분석 (`npm run ch:load-events`)

- `aws s3 sync s3://lecta-events-478715310167/ .data/lecta-events/`(로컬 자격 증명 `AWS_PROFILE=lecta`). `.data/`는 gitignore.
- `docker-compose.yml`의 ClickHouse에 `./.data/lecta-events`를 `/var/lib/clickhouse/user_files/lecta-events`로 읽기 전용 마운트.
- ClickHouse에 `lecta_prod` 데이터베이스를 만들고, 테이블마다 `CREATE OR REPLACE TABLE lecta_prod.<테이블> ... AS SELECT ... FROM file('lecta-events/<테이블>/dt=*/part.ndjson.gz', JSONEachRow, '<칸과 타입>')`. 정렬 키, 파티션, 타입은 `ch:load`의 같은 테이블과 맞춘다. 로컬 개발 데이터(`lecta` DB)와 섞이지 않는다.
- 끝에 테이블별 행 수와 날짜 범위를 출력한다.
- `ch:load`(로컬 Postgres 복사)는 `user_events`를 다른 테이블처럼 Postgres에서 복사하고, `recommendation_events`의 "없는 id만 채우기" 특례를 없앤다(앱이 더는 ClickHouse에 쓰지 않으므로).
- `docs/clickhouse-lab.md`를 새 구조에 맞게 고친다: 앱 직행 절 삭제, `user_events`가 Postgres에 있다는 것, 운영 데이터는 `ch:load-events`(앞서 적은 덤프 복원 방법은 전체 테이블이 필요할 때의 대안으로 유지).

### 7. 배포 순서

1. Terraform apply(버킷, 정책). 앱에는 영향 없음.
2. PR 머지, 배포. 마이그레이션이 `user_events`를 만들고 앱이 기록을 시작한다. 다운타임 없음(테이블 추가만).
3. SSM 세션에서 cron 설치, 백필 실행, S3 목록 확인.
4. Mac에서 `npm run ch:load-events`로 행 수 확인.

### 8. 되돌리기

PR을 revert하면 앱은 `user_events`를 쓰지 않는다(테이블은 남아도 무해). cron 줄을 지운다. 버킷은 `prevent_destroy`라 남는다(쌓인 로그 보존). 정책 문장은 revert 후 apply로 빠진다.

## 비용

S3 저장 하루 수 KB에서 수백 KB, PUT 하루 3번. 월 0.01 USD 미만. Postgres 디스크는 이벤트 한 행 200바이트 안팎으로, 100만 행에 약 200MB.

## 검증

- vitest: `recordUserEvent`가 PGlite에 행을 쓰고, 익명은 쓰지 않고, DB 오류에도 throw하지 않는다. `toggleLike`, `ensureLike`, `toggleSave`(저장, 중복 저장, 이동, 제거, 없는 것 제거), `ensureSave`가 기대한 이벤트 행을 남긴다.
- vitest(가짜 `docker`, `aws`, `backup-db.test.ts` 방식): `export-events.sh`가 기본으로 어제(KST)를 쓰고, 인자 날짜를 쓰고, 잘못된 날짜를 거부하고, 세 키로 올리고, `agent_activity` 쿼리에 `actor`가 없고, psql 실패 시 그 테이블만 건너뛰고 실패 코드로 끝나고, 0행이면 빈 gzip을 올린다.
- `grep -ri clickhouse src mcp` 결과 없음, `npm run typecheck`, `npm test`, `node scripts/design-check.mjs origin/main`.
- 로컬 e2e: `db:up`, `ch:up`, `ch:load`에서 `user_events` 행 수가 양쪽에서 같다.
- 운영: 백필 뒤 `aws s3 ls --recursive`에 세 테이블의 날짜 폴더, 다음 날 04:10 뒤 어제 파일 3개, Mac `ch:load-events`의 행 수가 운영 `select count(*)`와 같다.

## 빌더에게 맡기는 것

- drizzle 스키마 정의 세부, 마이그레이션 파일 이름
- `export-events.sh`의 출력 문구, 테이블 목록을 스크립트 안에 두는 형식
- `ch:load-events`의 칸 타입 매핑 세부(예: `props`를 `Map(String, String)`으로)
