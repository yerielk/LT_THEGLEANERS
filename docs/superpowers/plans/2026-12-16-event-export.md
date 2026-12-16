# 이벤트 로그 S3 내보내기 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `user_events`를 Postgres에 기록하고, 세 이벤트 테이블을 매일 S3로 내보내며, 앱에서 ClickHouse 코드를 걷어내고, Mac에서 S3 로그를 로컬 ClickHouse로 읽는다.

**Architecture:** 앱은 `recordUserEvent`로 Postgres `user_events`에 쓴다(실패해도 요청은 계속). 서버 cron이 `deploy/export-events.sh`로 전날(KST) 행을 NDJSON.gz로 묶어 새 버킷에 올린다. ClickHouse는 `scripts/`와 로컬 compose에만 남는다.

**Tech Stack:** drizzle-orm(Postgres 17, 테스트는 PGlite), bash, vitest, Terraform(`hashicorp/aws` 6.75), ClickHouse 25.8(로컬).

**Spec:** `docs/superpowers/specs/2026-12-16-event-export-design.md`

## Global Constraints

- 계정 `478715310167`, 리전 `ap-northeast-2`, 자격 증명 `AWS_PROFILE=lecta`. 코드에 프로파일 이름을 넣지 않는다(로컬 스크립트는 환경 변수에 맡긴다).
- 버킷 `lecta-events-478715310167`. 키 `<테이블>/dt=YYYY-MM-DD/part.ndjson.gz`. 테이블 순서 `user_events`, `recommendation_events`, `agent_activity`.
- 날짜 경계는 KST(`Asia/Seoul`). 기본 날짜는 어제(KST).
- `agent_activity`는 `actor`를 뺀 모든 칸. 나머지 두 테이블은 모든 칸. `safe_summary`, `user_id`는 그대로.
- cron `10 19 * * *`(KST 04:10), 로그 `$HOME/export-events.log`.
- 서버 역할 `lecta-web`에 `s3:PutObject` on `arn:aws:s3:::lecta-events-478715310167/*`만 추가.
- 버킷: 버전 관리 켬, 이전 버전 30일 뒤 삭제, SSE-S3(AES256), 퍼블릭 접근 차단 4개, `prevent_destroy`. 현재 버전 만료 없음.
- `user_events` 기록 실패는 throw하지 않고 `[user-events]`로 시작하는 `console.warn` 한 줄.
- 완료 조건: `grep -ri clickhouse src mcp`가 아무것도 찾지 못한다.
- 리소스 이름, 설명, 문서에 em dash 금지. 마크다운 범위는 `-`. `node scripts/design-check.mjs origin/main` 통과.
- 사용자가 커밋, 푸시, PR, 머지, apply, 서버 cron 설치까지 이번 작업에 한해 위임했다(2026-12-16). 구현 서브에이전트는 커밋하지 않고, 컨트롤러가 diff와 테스트를 확인한 뒤 커밋한다.

## Review Focus

1. **`props`에 문자열이 아닌 값**: 타입이 `Record<string, string>`이라 막히지만, ClickHouse 쪽 `Map(String, String)` 변환이 빈 객체 `{}`에서도 깨지지 않아야 한다. (Task 5 로컬 e2e에서 `props`가 빈 행과 값이 있는 행을 함께 확인)
2. **역슬래시나 따옴표, 줄바꿈이 든 값**(검색어 `safe_summary.query` 등): NDJSON 한 줄이 한 행으로 남아야 한다. `row_to_json`은 줄바꿈을 `\n`으로 이스케이프한다. `COPY`를 쓰면 역슬래시가 두 배가 된다. (Task 3 테스트: 가짜 psql 출력에 역슬래시가 든 줄이 그대로 올라가는지)
3. **같은 날짜를 두 번 내보내기**: 같은 키를 덮어써서 S3 행 수가 늘지 않는다. (Task 3 테스트: 두 번 실행해도 업로드 키 3개가 같다)
4. **자정 근처 이벤트**: KST 23:59 이벤트는 그날 파일, 00:00은 다음 날 파일. (Task 3 테스트는 SQL에 `Asia/Seoul`과 `+ 1` 경계가 있는지만 본다. Task 6에서 운영 백필 후 날짜별 행 수 합이 Postgres 전체 행 수와 같은지로 확인)
5. **배포 직후 `user_events` 테이블이 아직 없을 때의 요청**: 마이그레이션 전에 새 코드가 돌면 insert가 실패해도 요청은 성공해야 한다. (Task 1 테스트 "never throws when the insert fails")

---

### Task 1: Postgres `user_events`와 `recordUserEvent`

**Files:**
- Modify: `src/lib/schema.ts` (`userEvents` 테이블)
- Create: `drizzle/0011_*.sql`, `drizzle/meta/*` (`npm run db:generate`가 만든다. 로컬 Postgres가 필요 없으면 그대로, 필요하면 `npm run db:up` 후)
- Create: `src/lib/services/user-events.ts`
- Modify: `src/lib/services/library.ts`, `src/app/works/[id]/page.tsx` (import를 새 모듈로, `await`, 서비스가 받은 `db` 전달)
- Test: `tests/user-events.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // src/lib/schema.ts
  export const userEvents = pgTable("user_events", {
    eventId: uuid("event_id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    eventType: text("event_type").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    actorKind: text("actor_kind").notNull(),
    props: jsonb("props").$type<Record<string, string>>().notNull().default({}),
    createdAt: ts("created_at").notNull().defaultNow(),
  }, (t) => [index("user_events_user_created_idx").on(t.userId, t.createdAt), index("user_events_created_idx").on(t.createdAt)]);

  // src/lib/services/user-events.ts
  export type UserEventType = "LIKED" | "UNLIKED" | "SAVED" | "UNSAVED" | "WORK_VIEWED";
  export type UserEvent = { type: UserEventType; targetType: "WORK" | "CURATION"; targetId: string; props?: Record<string, string> };
  export function recordUserEvent(actor: Actor, event: UserEvent, db?: Db): Promise<void>; // 기본 getDb(), 절대 reject하지 않음
  ```
- 기록 위치와 조건은 지금 `library.ts`의 `recordUserEvent(...)` 호출과 같다. 호출을 `await recordUserEvent(actor, {...}, db)`로 바꾼다. 작품 페이지는 `await recordUserEvent(actor, {...})`.

- [ ] **Step 1: 실패하는 테스트** (`tests/user-events.test.ts`, `freshDb()`와 `demo`, `anon` 헬퍼 사용. agent는 `{ ...demo, kind: "agent", label: "agent (x)" }`. 행은 `db.select().from(userEvents).orderBy(userEvents.createdAt)`로 읽는다)

| 테스트 | 동작 | 기대 행 (`eventType`, `actorKind`, `props`) |
|---|---|---|
| `records a signed-in person's action` | `recordUserEvent(demo, { type: "LIKED", targetType: "WORK", targetId: "w_x" }, db)` | `LIKED`, `demo`, `{}`, `userId`는 demo id |
| `skips anonymous visitors` | `anon`으로 같은 호출 | 0행 |
| `never throws when the insert fails` | `db`로 `{ insert() { throw new Error("boom"); } }`를 넘김, `console.warn` spy | resolve, warn 1회, 메시지가 `[user-events]`로 시작 |
| `toggleLike records LIKED then UNLIKED` | 같은 작품에 `toggleLike` 2번 | `LIKED`, `UNLIKED` |
| `ensureLike records only a new like, as the agent` | agent로 `ensureLike` 2번 | `LIKED`, `agent` 1행 |
| `toggleSave records save, move and remove, never a no-op` | `save`, 다시 `save`, `createShelf`로 새 폴더 만든 뒤 `move`(그 폴더 id), `remove`, 다시 `remove` | `SAVED {shelf_id: 기본}`, `SAVED {shelf_id: 새 폴더, action: "move"}`, `UNSAVED {}` 3행 |
| `ensureSave records only a new save` | `ensureSave` 2번 | `SAVED {shelf_id}` 1행 |

`toggleSave`의 입력 모양(`action`, `collectionId`)과 `createShelf` 입력은 `tests/library.test.ts`와 `src/lib/services/library.ts`에서 확인한다.

- [ ] **Step 2: 실패 확인** `npx vitest run tests/user-events.test.ts` → 모듈 없음으로 FAIL

- [ ] **Step 3: 스키마, 마이그레이션, 서비스, 호출부 구현.** `npm run db:generate`로 마이그레이션을 만든다. 만든 SQL이 `CREATE TABLE "user_events"`와 인덱스 2개만 담는지 확인한다(다른 테이블 변경이 섞이면 멈추고 보고). `src/lib/analytics/clickhouse.ts`의 `recordUserEvent`와 타입은 이 Task에서 지운다(그 파일의 나머지는 Task 2).

- [ ] **Step 4: 통과 확인** `npx vitest run tests/user-events.test.ts tests/library.test.ts && npm run typecheck` → PASS

- [ ] **Step 5: 전체** `npm test` → 모두 PASS (`tests/analytics-clickhouse.test.ts`의 `recordUserEvent` 테스트 2개는 이 Task에서 지운다)

---

### Task 2: 앱에서 ClickHouse 제거, `ch:load` 정리

**Files:**
- Modify: `src/lib/recommendation/engine.ts`, `src/lib/services/exhibitions.ts` (`git show 7672a9f^:<path>`의 해당 부분 모양으로 되돌림: `sendRecommendationEvents`, 미리 정한 `createdAt`, 트랜잭션 밖 `added` 제거)
- Delete: `src/lib/analytics/clickhouse.ts`(디렉터리째), `tests/analytics-clickhouse.test.ts`
- Create: `scripts/clickhouse.ts` (`ClickHouseConfig`, `clickhouseConfig`, `clickhouseQuery`를 옮김, 동작 그대로)
- Modify: `scripts/clickhouse-load.ts`

**Interfaces:**
- Produces: `scripts/clickhouse.ts`의 `clickhouseConfig(defaultUrl?: string): ClickHouseConfig | null`, `clickhouseQuery(cfg, query, opts?): Promise<string>`. Task 5가 쓴다.

- [ ] **Step 1: 되돌리기와 이동.** `ch:load`에서 `RECOMMENDATION_EVENTS_DDL` 특례(`ddl` 분기, `WHERE id NOT IN`)와 `USER_EVENTS_DDL`, 마지막 `user_events (ClickHouse only)` 출력을 없앤다. `recommendation_events`는 `orderBy: "(model_version, action, created_at)"`, `partitionBy: "toYYYYMM(created_at)"`인 일반 항목으로, `user_events`는 `orderBy: "(user_id, created_at)"`, `partitionBy: "toYYYYMM(created_at)"`, `props`는 `CAST(JSONExtractKeysAndValues(props, 'String') AS Map(String, String))`로 추가한다. `Spec` 타입에서 `ddl` 변형을 지운다. 파일 머리 주석도 맞게 고친다.

- [ ] **Step 2: 확인**
Run: `grep -ri clickhouse src mcp; echo "exit=$?"` → 출력 없이 `exit=1`
Run: `npm run typecheck && npm test` → PASS

- [ ] **Step 3: 로컬 e2e** (Docker 필요)
Run: `npm run db:up && npm run db:setup && npm run ch:up && npm run ch:load`
Expected: 표의 `user_events`, `recommendation_events` 포함 모든 행이 `ok: true`. 끝나면 `docker compose --profile analytics stop`.

---

### Task 3: `deploy/export-events.sh`

**Files:**
- Create: `deploy/export-events.sh` (실행 권한)
- Test: `tests/export-events.test.ts`

**Interfaces:**
- Produces: `deploy/export-events.sh [YYYY-MM-DD]`. 환경 변수 `LECTA_DIR`(기본 `$HOME/LT_THEGLEANERS`), `EVENTS_BUCKET`(기본 `lecta-events-478715310167`). 성공 시 테이블마다 `export-events: <table> dt=<date> <rows> rows` 한 줄, 실패 테이블이 있으면 그 이름을 stderr에 쓰고 종료 코드 1. 날짜 형식 오류는 종료 코드 2.

- [ ] **Step 1: 실패하는 테스트.** 틀은 `tests/backup-db.test.ts`를 따른다(가짜 `docker`, `aws`를 PATH 앞에). 가짜 `docker`는 인자를 `docker.log`에 한 줄로 남기고, 인자에 `$FAKE_FAIL_TABLE`이 들어 있으면 종료 코드 1, 아니면 `$FAKE_ROWS`를 출력. 가짜 `aws`는 `s3 cp <file> <s3url>`에서 `<s3url>`을 `aws.log`에 남기고 파일을 `uploads/<키의 / 를 __ 로>`에 복사.

| 테스트 | 입력 | 기대 |
|---|---|---|
| `exports yesterday in KST by default` | 인자 없음 | 키 3개의 `dt=`가 `new Date(Date.now() + 9*3600e3 - 86400e3).toISOString().slice(0, 10)` |
| `uploads the three tables for the given date` | `2026-12-15` | `aws.log`가 정확히 `s3://lecta-events-478715310167/user_events/dt=2026-12-15/part.ndjson.gz`, `.../recommendation_events/...`, `.../agent_activity/...` 3줄, 이 순서 |
| `rejects a malformed date before touching anything` | `2026-12-15'; drop table x; --` | 종료 코드 2, `docker.log`, `aws.log` 없음 |
| `gzips the rows exactly, backslashes included` | `FAKE_ROWS` = `{"a":"x\\y"}` 줄과 `{"b":1}` 줄 | `user_events` 업로드를 gunzip한 내용이 `FAKE_ROWS`와 같다 |
| `uses KST day bounds` | `2026-12-15` | `docker.log` 각 줄에 `2026-12-15`, `Asia/Seoul`, `+ 1` |
| `leaves actor out of agent_activity` | `2026-12-15` | `agent_activity` 줄이 `tool_name`, `safe_summary`를 포함하고 `/\bactor\b/`에 맞지 않음 |
| `skips a failing table, uploads the rest, and fails` | `FAKE_FAIL_TABLE=recommendation_events` | 종료 코드 1, 업로드 2개(`user_events`, `agent_activity`), stderr에 `recommendation_events` |
| `uploads an empty gzip for a day with no rows` | `FAKE_ROWS=""` | 업로드 3개, gunzip 결과 빈 문자열 |
| `running twice writes the same keys` | 같은 날짜로 2번 | `aws.log`의 키 집합이 1번 실행과 같다 |

- [ ] **Step 2: 실패 확인** `npx vitest run tests/export-events.test.ts` → FAIL

- [ ] **Step 3: 구현.** `backup-db.sh`와 같은 머리(설명 주석, `set -euo pipefail`, cron용 `PATH`). 날짜 검사 `^[0-9]{4}-[0-9]{2}-[0-9]{2}$`와 `date -d`로 실제 날짜인지 확인(실패 시 2). 기본 날짜는 `TZ=Asia/Seoul date -d yesterday +%F`(GNU date. 서버는 Ubuntu). 테이블별로 `docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres psql -U lecta -d lecta -At -v ON_ERROR_STOP=1 -c "<SQL>" > "$tmp"`, 실패하면 기록하고 다음 테이블. 성공하면 `gzip -c "$tmp" > "$tmp.gz"`, `aws s3 cp "$tmp.gz" "s3://$EVENTS_BUCKET/<table>/dt=$D/part.ndjson.gz" --only-show-errors`. SQL:
  ```sql
  SELECT row_to_json(t) FROM (SELECT <cols> FROM <table>
    WHERE created_at >= (DATE '<D>')::timestamp AT TIME ZONE 'Asia/Seoul' AND created_at < (DATE '<D>' + 1)::timestamp AT TIME ZONE 'Asia/Seoul'
    ORDER BY created_at) t
  ```
  `<cols>`: `user_events`, `recommendation_events`는 `*`. `agent_activity`는 `id, tool_name, request_id, target_type, target_id, status, duration_ms, safe_summary, created_at`.
  테스트의 macOS에서도 돌아야 하므로 `date -d`가 없으면 `date -j -f %F` 쪽으로 대체한다(테스트 환경이 Mac이다).

- [ ] **Step 4: 통과 확인** `npx vitest run tests/export-events.test.ts tests/backup-db.test.ts` → PASS, `bash -n deploy/export-events.sh`

---

### Task 4: Terraform 버킷과 서버 권한

**Files:**
- Create: `infra/prod/events.tf`
- Modify: `infra/prod/iam_instance.tf` (`data.aws_iam_policy_document.web`에 문장 `PutEvents`), `infra/prod/outputs.tf` (`events_bucket`)

- [ ] **Step 1: `events.tf`** — `backup.tf`와 같은 모양: `aws_s3_bucket.events`(`lecta-events-478715310167`, `prevent_destroy`), `_versioning`(Enabled), `_server_side_encryption_configuration`(AES256), `_public_access_block`(4개 true), `_lifecycle_configuration`(규칙 `expire-old-versions`, 필터 없음 `filter {}`, `noncurrent_version_expiration { noncurrent_days = 30 }`, `depends_on` versioning). 첫 줄 주석: 무엇을 담는지, 서버는 쓰기만 한다는 것, 설계 문서 위치.

- [ ] **Step 2: 정책 문장** `sid = "PutEvents"`, `actions = ["s3:PutObject"]`, `resources = ["${aws_s3_bucket.events.arn}/*"]`.

- [ ] **Step 3: 확인** `cd infra/prod && terraform fmt -check && terraform validate` → 성공. plan은 컨트롤러가 Task 6에서.

---

### Task 5: Mac 분석 경로와 문서

**Files:**
- Create: `scripts/clickhouse-load-events.ts`
- Modify: `package.json` (`"ch:load-events": "tsx scripts/clickhouse-load-events.ts"`), `docker-compose.yml` (ClickHouse에 `- ./.data/lecta-events:/var/lib/clickhouse/user_files/lecta-events:ro`), `.gitignore` (`.data/`)
- Modify: `docs/clickhouse-lab.md`, `infra/README.md` (맨 끝 `## 6단계: 이벤트 로그 내보내기`), `docs/deploy.md` (6절 매일 백업 문단 뒤에 내보내기 cron 한 줄)

**Interfaces:**
- Consumes: Task 2의 `scripts/clickhouse.ts`, Task 3의 키 형식.

- [ ] **Step 1: `ch:load-events`.** 순서: `aws s3 sync s3://lecta-events-478715310167/ .data/lecta-events/ --only-show-errors`(child_process, 실패 시 메시지와 함께 종료 1; 자격 증명은 환경에 맡김) → ClickHouse 연결 확인(`ch:load`와 같은 안내) → `CREATE DATABASE IF NOT EXISTS lecta_prod` → 테이블마다 `CREATE OR REPLACE TABLE lecta_prod.<t> ENGINE = MergeTree PARTITION BY toYYYYMM(created_at) ORDER BY <ch:load와 같은 키> AS SELECT <변환> FROM file('lecta-events/<t>/dt=*/part.ndjson.gz', JSONEachRow, '<칸 타입>')`. 칸 타입은 NDJSON 그대로 받을 수 있게(`props`, `score_breakdown`, `seed_work_ids`, `safe_summary`는 `String`으로 받아 `ch:load`와 같은 변환). `.data/lecta-events/<t>`가 없으면 그 테이블은 건너뛰고 알림. 끝에 `console.table`로 테이블, 행 수, `min(created_at)`, `max(created_at)`.

- [ ] **Step 2: 문서.**
  - `docs/clickhouse-lab.md`: "recommendation_events 직접 적재" 절 삭제, `user_events` 절은 "앱이 Postgres에 쓰고 `ch:load`가 복사한다"로, 적재 테이블 표 갱신, "운영 데이터" 항목 맨 앞에 `AWS_PROFILE=lecta npm run ch:load-events`(`lecta_prod` DB) 추가하고 덤프 복원은 "모든 테이블이 필요할 때"로 유지. 실행 블록에 `ch:load-events` 한 줄.
  - `infra/README.md` 6단계: (1) Terraform plan과 apply, 기대 결과 (2) 배포 후 서버 cron 설치 줄 `10 19 * * * $HOME/LT_THEGLEANERS/deploy/export-events.sh >> $HOME/export-events.log 2>&1` (3) 백필 명령: 가장 이른 날짜를 psql로 확인하고 `for` 반복 (4) 확인 `aws s3 ls s3://lecta-events-478715310167/ --recursive | tail` (5) Mac `ch:load-events` (6) 실패하면: 로그 위치, 수동 재실행 `deploy/export-events.sh <날짜>`.
  - `docs/deploy.md`: 백업 cron 줄 아래 내보내기 cron 줄과 런북 6단계 안내.

- [ ] **Step 3: 확인** `npm run typecheck && npm test && node scripts/design-check.mjs origin/main` → 통과. 실제 실행은 Task 6.

---

### Task 6: 적용, 배포, 검증 (컨트롤러)

- [ ] **Step 1:** `terraform plan` → `5 to add, 1 to change, 0 to destroy`(변경은 `aws_iam_role_policy.web`만). 다르면 멈춘다. `terraform apply`, 이어서 plan `No changes`.
- [ ] **Step 2:** 커밋(Task 단위), 푸시, PR 생성. CI(`test-and-deploy`의 test, design check) 초록 확인 후 머지.
- [ ] **Step 3:** 배포 run 초록, `/api/health` 200. SSM으로 `\d user_events` 확인.
- [ ] **Step 4:** SSM으로 cron 줄 추가(기존 줄 보존, `crontab -l`로 전후 확인). 가장 이른 `created_at`(세 테이블, KST 날짜)부터 어제까지 백필 실행. 출력 마지막 줄들 확인.
- [ ] **Step 5:** 로컬 `aws s3 ls --recursive`로 날짜 폴더 확인. 운영 `select count(*)`(세 테이블, 오늘 KST 0시 이전)과 Mac `ch:load-events` 행 수가 같다.
- [ ] **Step 6:** 서버에서 로그인 사용자 동작으로 `user_events`가 쌓이는지: 운영 `select event_type, count(*) from user_events group by 1`(배포 뒤 사용 기록이 없으면 0이 정상, 그 사실을 보고).
- [ ] **Step 7:** 다음 날 04:10 KST 뒤 어제 파일 3개가 생겼는지 확인 항목을 PR 댓글로 남긴다.
