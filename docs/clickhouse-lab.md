# ClickHouse 실습 환경

Lecta의 Postgres에 쌓이는 이벤트성 테이블을 로컬 ClickHouse로 복사해서 분석 쿼리를 연습하는 환경이다. 운영 서비스와는 무관하며, 기본 `docker compose up`에는 포함되지 않는다(`analytics` 프로필).

## 실행

```bash
npm run db:up && npm run db:setup   # 로컬 Postgres (이미 떠 있으면 생략)
npm run ch:up                       # ClickHouse 기동 (http 8123, native 9000)
npm run ch:load                     # 테이블 생성 + Postgres → ClickHouse 적재, 끝에 양쪽 행 수 비교
AWS_PROFILE=lecta npm run ch:load-events   # 운영 이벤트 로그(S3)를 lecta_prod DB로 적재
npm run ch:client                   # clickhouse-client 접속 (lecta DB)
```

- `ch:load`는 모든 테이블을 `CREATE OR REPLACE TABLE ... AS SELECT ... FROM postgresql(...)`로 통째로 다시 만든다. 행은 ClickHouse가 Postgres에서 직접 읽어 오고, 스크립트는 SQL만 보낸다. 몇 번을 다시 실행해도 같은 결과가 나온다. 앱은 ClickHouse에 아무것도 보내지 않는다. 이벤트는 앱이 Postgres에 쓰고, `ch:load`가 복사한다.
- Postgres 주소는 `DATABASE_URL`에서 가져온다. ClickHouse는 컨테이너 안에서 돌기 때문에 `localhost`는 `host.docker.internal`로 바꿔서 접속한다. 직접 지정하려면 `CLICKHOUSE_PG_ADDR=host:port`를 쓴다.
- 운영 데이터로 실습하는 방법은 두 가지다. 둘 다 운영 서버에 접속하지 않고, 운영 DB 비밀번호도 쓰지 않는다.
  - 이벤트 로그만 필요하면 `AWS_PROFILE=lecta npm run ch:load-events`를 쓴다. 매일 S3(`lecta-events-478715310167`)에 올라가는 `user_events`, `recommendation_events`, `agent_activity`를 `.data/lecta-events/`로 받아(`aws s3 sync`) ClickHouse의 `lecta_prod` DB에 통째로 다시 만든다. 로컬 `lecta` DB는 건드리지 않아서 로컬에서 쌓은 이벤트와 섞이지 않는다. 이미 받아 둔 파일만 읽으려면 `npm run ch:load-events -- --no-sync`를 쓴다. `agent_activity`에는 `actor` 칸이 없다(내보내기에서 뺐다). 설정은 `infra/README.md` 6단계에 있다.
  - 모든 테이블이 필요하면 매일 S3에 올라가는 덤프(`infra/README.md` 2-2)를 로컬 Postgres의 별도 DB에 복원한 뒤 그 DB에서 `ch:load`로 적재한다. 로컬에서 쌓은 이벤트와 섞이지 않게 하려면 먼저 ClickHouse에서 해당 테이블을 `DROP`한다.

```bash
D=$(aws s3 ls s3://lecta-backups-478715310167/postgres/ | sort | tail -1 | awk '{print $4}')   # 가장 최근 덤프
aws s3 cp s3://lecta-backups-478715310167/postgres/$D /tmp/$D
docker compose exec -T postgres createdb -U lecta lecta_prod
docker compose exec -T postgres pg_restore -U lecta -d lecta_prod --no-owner < /tmp/$D
DATABASE_URL=postgres://lecta:lecta@localhost:5432/lecta_prod npm run ch:load
rm /tmp/$D    # 덤프에는 이메일 같은 개인정보가 있다. 다 쓰면 lecta_prod 도 dropdb 로 지운다
```
- 정리: `docker compose --profile analytics down`. 데이터까지 지우려면 `-v`를 붙인다. 이 경우 Postgres 볼륨도 함께 지워진다.

## 적재 테이블

이메일, 이름, 자유 서술 메모, 큐레이션 문서는 가져오지 않는다.

| 테이블 | ORDER BY | 비고 |
|---|---|---|
| `recommendation_events` | `(model_version, action, created_at)`, 월 파티션 | `seed_work_ids` → `Array(String)`, `score_breakdown` → `Map(String, Nullable(Float64))` |
| `agent_activity` | `(tool_name, created_at)`, 월 파티션 | MCP 도구 호출 1건당 1행. `status`는 `ok` 또는 `error:<code>` |
| `taste_signals` | `(signal_type, created_at)` | `structured_tags` → `Array(String)` |
| `likes`, `collections`, `collection_items`, `work_requests` | 대상 종류·상태 + 시각 | |
| `works`, `exhibitions`, `exhibition_items`, `users` | id 기준 | 조인용 차원 테이블 |
| `user_events` | `(user_id, created_at)`, 월 파티션 | 사용자 행동 로그. 앱이 Postgres에 쓰고 `ch:load`가 복사한다. `props` → `Map(String, String)` |

## user_events: 사용자 행동 로그

CDP용 행동 이력이다. Postgres의 `likes`, `collection_items`는 "지금 좋아요 중인가" 같은 현재 상태만 들고 있어서 취소하면 행이 사라진다. `user_events`는 무엇을 언제 했는지를 지우지 않고 쌓는다. 앱이 `recordUserEvent`(`src/lib/services/user-events.ts`)로 Postgres의 `user_events` 테이블에 쓰고, `ch:load`가 ClickHouse로 복사한다. 기록에 실패해도 요청은 그대로 진행하고 `[user-events]` 경고 로그만 남긴다.

| event_type | 기록 위치 | props |
|---|---|---|
| `LIKED`, `UNLIKED` | `toggleLike`, `ensureLike` (`src/lib/services/library.ts`) | |
| `SAVED`, `UNSAVED` | `toggleSave`, `ensureSave` | `SAVED`만 `shelf_id`, 폴더 이동이면 `action: move`. 이미 그 폴더에 있으면 기록하지 않는다 |
| `WORK_VIEWED` | 작품 상세 페이지 렌더 (`src/app/works/[id]/page.tsx`) | 추천 패널에서 들어오면 `via: recommendation` |

- 로그인한 사용자(로컬은 데모 사용자 포함)만 기록한다. 익명 방문은 남기지 않고, 이름이나 이메일도 보내지 않는다. `actor_kind`로 사람이 한 행동(`user`)과 MCP 에이전트가 대신 한 행동(`agent`)을 구분한다.
- `ORDER BY (user_id, created_at)`라서 한 사용자의 이력을 읽을 때 그 사용자의 granule만 읽는다(`EXPLAIN indexes = 1`로 확인할 수 있다). 분석용으로 `action` 기준 정렬을 쓰는 `recommendation_events`와 다른 점이다.
- 작품 상세 페이지는 동적 렌더이고 `loading.js`가 없어서 `<Link>` prefetch가 렌더하지 않는다. 그래서 렌더 1번이 조회 1번이다. 이 페이지에 `loading.js`를 추가하거나 Cache Components를 켜면 prefetch로 조회가 부풀 수 있으니 다시 확인해야 한다.

## 예시 쿼리

```sql
-- 알고리즘 버전별 노출 → 추가 전환율
SELECT model_version, countIf(action = 'EXPOSED') AS exposed, countIf(action = 'ADDED') AS added,
       round(added / nullIf(exposed, 0), 3) AS add_rate
FROM recommendation_events GROUP BY model_version;

-- 점수 항목별로, 추가된 후보와 노출만 된 후보의 평균 비교
SELECT k, avgIf(v, action = 'ADDED') AS avg_when_added, avgIf(v, action = 'EXPOSED') AS avg_when_exposed
FROM recommendation_events
ARRAY JOIN mapKeys(score_breakdown) AS k, mapValues(score_breakdown) AS v
GROUP BY k;

-- MCP 도구별 호출 수, 실패 수, 지연 p50/p95
SELECT tool_name, count() AS calls, countIf(status != 'ok') AS errors,
       quantiles(0.5, 0.95)(duration_ms) AS p50_p95_ms
FROM agent_activity GROUP BY tool_name;

-- 매체별 추천 노출 수
SELECT w.medium, count() AS exposures
FROM recommendation_events r JOIN works w ON w.id = r.candidate_work_id
WHERE r.action = 'EXPOSED' GROUP BY w.medium ORDER BY exposures DESC;

-- 한 사용자의 최근 행동 타임라인
SELECT created_at, event_type, target_id, props FROM user_events
WHERE user_id = 'u_demo' ORDER BY created_at DESC LIMIT 50;

-- 이벤트 로그에서 현재 좋아요 상태 재구성 (마지막 이벤트가 LIKED인 작품)
SELECT target_id, argMax(event_type, created_at) AS last FROM user_events
WHERE user_id = 'u_demo' AND event_type IN ('LIKED', 'UNLIKED')
GROUP BY target_id HAVING last = 'LIKED';

-- 작품 조회 중 추천 패널을 거쳐 들어온 비율
SELECT countIf(props['via'] = 'recommendation') AS from_rec, count() AS views
FROM user_events WHERE event_type = 'WORK_VIEWED';
```

## 알려진 한계

- `CLICKED`는 추천 패널의 링크가 `ex`(전시 id)와 `mv`(모델 버전)를 달고 있을 때 작품 페이지가 기록한다. `DISMISSED`를 기록하는 코드는 아직 없다.
- `ADDED`의 `model_version`은 클라이언트가 보낸 값이고, 보내지 않으면 `"unknown"`이다. `EXPOSED`는 그 시점에 활성인 모델 버전을 담는다. 기준 모델은 `coldstart-v2`, 학습한 모델은 `learned-v2-YYYYMMDD`다. 이전 버전(`coldstart-v1`) 행은 그대로 남아 있다.

```sql
-- 모델 버전별 추가율
SELECT model_version, countIf(action = 'EXPOSED') AS exposed, countIf(action = 'CLICKED') AS clicked, countIf(action = 'ADDED') AS added,
       round(added / nullIf(exposed, 0), 3) AS add_rate
FROM recommendation_events GROUP BY model_version ORDER BY model_version;
```

- 새로 만든 로컬 DB에는 이벤트가 없다. 앱이나 MCP를 직접 써서 쌓거나, `ch:load-events`로 운영 로그를 가져와야 한다.
