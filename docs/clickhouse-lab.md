# ClickHouse 실습 환경

Lecta의 Postgres에 쌓이는 이벤트성 테이블을 로컬 ClickHouse로 복사해서 분석 쿼리를 연습하는 환경이다. 운영 서비스와는 무관하며, 기본 `docker compose up`에는 포함되지 않는다(`analytics` 프로필).

## 실행

```bash
npm run db:up && npm run db:setup   # 로컬 Postgres (이미 떠 있으면 생략)
npm run ch:up                       # ClickHouse 기동 (http 8123, native 9000)
npm run ch:load                     # 테이블 생성 + Postgres → ClickHouse 적재, 끝에 양쪽 행 수 비교
npm run ch:client                   # clickhouse-client 접속 (lecta DB)
```

- `ch:load`는 대부분의 테이블을 `CREATE OR REPLACE TABLE ... AS SELECT ... FROM postgresql(...)`로 통째로 다시 만든다. `recommendation_events`만 예외로, 앱이 직접 쓰는 테이블이라 지우지 않고 ClickHouse에 없는 id만 채운다(아래 "직접 적재" 참고). 행은 ClickHouse가 Postgres에서 직접 읽어 오고, 스크립트는 SQL만 보낸다. 몇 번을 다시 실행해도 같은 결과가 나온다.
- Postgres 주소는 `DATABASE_URL`에서 가져온다. ClickHouse는 컨테이너 안에서 돌기 때문에 `localhost`는 `host.docker.internal`로 바꿔서 접속한다. 직접 지정하려면 `CLICKHOUSE_PG_ADDR=host:port`를 쓴다.
- 운영 데이터로 실습하려면 매일 S3에 올라가는 덤프(`infra/README.md` 2-2)를 로컬 Postgres의 별도 DB에 복원한 뒤 그 DB에서 적재한다. 운영 서버에 접속하지 않고, 운영 DB 비밀번호도 쓰지 않는다. 로컬에서 쌓은 `recommendation_events`와 섞이지 않게 하려면 먼저 ClickHouse에서 `DROP TABLE recommendation_events`를 한다.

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
| `recommendation_events` | `(model_version, action, created_at)`, 월 파티션 | 앱이 직접 적재. DDL은 `src/lib/analytics/clickhouse.ts`. `seed_work_ids` → `Array(String)`, `score_breakdown` → `Map(String, Nullable(Float64))` |
| `agent_activity` | `(tool_name, created_at)`, 월 파티션 | MCP 도구 호출 1건당 1행. `status`는 `ok` 또는 `error:<code>` |
| `taste_signals` | `(signal_type, created_at)` | `structured_tags` → `Array(String)` |
| `likes`, `collections`, `collection_items`, `work_requests` | 대상 종류·상태 + 시각 | |
| `works`, `exhibitions`, `exhibition_items`, `users` | id 기준 | 조인용 차원 테이블 |
| `user_events` | `(user_id, created_at)`, 월 파티션 | ClickHouse에만 있는 행동 로그. `ch:load`는 테이블만 만들고 채우지 않는다 |

## recommendation_events 직접 적재

`recommendation_events`는 앱에서만 쓰고 분석에서만 읽는 로그라서, 생길 때 ClickHouse로 바로 보낸다.

```bash
CLICKHOUSE_URL=http://localhost:8123 npm run dev   # 또는 .env에 CLICKHOUSE_URL 추가 (MCP 서버도 같은 방식)
```

- 보내는 곳: 추천 노출(`EXPOSED`, `src/lib/recommendation/engine.ts`)과 추천에서 추가(`ADDED`, `addItem`). `ADDED`는 트랜잭션이 커밋된 뒤에 보내므로, 롤백된 이벤트가 ClickHouse에만 남는 일은 없다.
- 형식: HTTP `INSERT ... FORMAT JSONEachRow`에 `async_insert=1`을 켠다. ClickHouse는 INSERT 한 번마다 데이터 파트를 하나씩 만들기 때문에, 이벤트를 한 건씩 넣으면 파트가 폭증한다(`too many parts`). async insert는 서버가 작은 INSERT를 모아 한 번에 쓴다. `wait_for_async_insert=1`이라 실제로 써질 때까지 응답을 기다리고, 실패하면 에러를 돌려받는다.
- 장애 격리: 앱은 응답을 기다리지 않고(fire-and-forget), 실패하면 `[analytics]` 경고 로그만 남긴다. ClickHouse가 꺼져 있거나 테이블이 없어도 추천은 정상 동작한다.
- `CLICKHOUSE_URL`이 없으면 아무것도 보내지 않는다. 운영에는 ClickHouse가 없으므로 지금은 Postgres 기록도 그대로 둔다(이중 쓰기). Postgres가 원본이고, 전송에 실패한 행은 `ch:load`를 실행하면 id 기준으로 채워진다.
- 운영에 ClickHouse를 두게 되면, Postgres 쪽 insert를 없애고 ClickHouse만 쓰는 것이 다음 단계다. 그때는 이벤트 유실을 어디까지 허용할지(재시도, 로컬 버퍼, Kafka)를 함께 정해야 한다.

## user_events: 사용자 행동 로그

CDP용 행동 이력이다. Postgres의 `likes`, `collection_items`는 "지금 좋아요 중인가" 같은 현재 상태만 들고 있어서 취소하면 행이 사라진다. `user_events`는 무엇을 언제 했는지를 지우지 않고 쌓는다. 앱이 직접 쓰고 Postgres에는 사본이 없다. 그래서 `CLICKHOUSE_URL`을 켠 동안의 행동만 남는다.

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

- `rec_action` enum의 `CLICKED`, `DISMISSED`를 기록하는 코드가 아직 없다. 지금은 노출(`EXPOSED`)과 추가(`ADDED`)만 있어서, 퍼널의 클릭 단계는 볼 수 없다.
- `ADDED` 행의 `model_version`은 `"coldstart-v1"`로 하드코딩돼 있다(`src/lib/services/exhibitions.ts`). `EXPOSED`는 `ALGORITHM_VERSION`을 쓰므로, 알고리즘 버전이 바뀌면 버전별 전환율이 어긋난다.
- 새로 만든 로컬 DB에는 이벤트가 없다. 앱이나 MCP를 직접 써서 쌓거나, 운영 데이터를 터널로 가져와야 한다.
