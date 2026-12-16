# 헬스체크 알림 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 5분마다 `/api/health`를 부르는 Lambda와, 연달아 두 번 실패하면 메일을 보내는 CloudWatch 알람, SNS 토픽을 `infra/prod`에 만든다.

**Architecture:** 검사 로직은 의존성 없는 ES 모듈 하나(`infra/prod/healthcheck/index.mjs`)에 두고 vitest로 테스트한다. Terraform이 이 폴더를 zip으로 묶어 Lambda로 올리고, EventBridge Scheduler, Lambda 오류 알람, SNS 토픽과 메일 구독을 만든다. plan은 Claude가 Mac에서 돌려 보여 주고, apply는 사용자 확인 뒤에 한다.

**Tech Stack:** Node.js 24 내장 `fetch`, vitest, Terraform 1.17.3, `hashicorp/aws` 6.75.0, `hashicorp/archive`.

**Spec:** `docs/superpowers/specs/2026-12-16-healthcheck-alert-design.md`

## Global Constraints

- 계정 `478715310167`, 리전 `ap-northeast-2`. 자격 증명은 `AWS_PROFILE=lecta`. 코드에 프로파일 이름을 넣지 않는다.
- provider `hashicorp/aws` `~> 6.75`는 그대로. 새 provider는 `hashicorp/archive`만.
- 리소스 이름과 설명에 em dash 금지. 마크다운 범위 표기는 `-`(`~` 금지). PR의 추가 줄은 `node scripts/design-check.mjs origin/main`을 통과해야 한다.
- 검사 URL `https://15-165-169-171.sslip.io/api/health`. 요청 제한 10초. 정상 = HTTP 200이고 JSON `status`가 `"ok"`.
- Lambda `lecta-healthcheck`: `nodejs24.x`, `arm64`, 128MB, 제한 30초, handler `index.handler`, 환경 변수 `HEALTH_URL`. 비동기 재시도 0회.
- 로그 그룹 `/aws/lambda/lecta-healthcheck`, 보관 14일.
- 스케줄 `rate(5 minutes)`, flexible time window `OFF`.
- 알람 `lecta-site-down`: `AWS/Lambda` `Errors`, 차원 `FunctionName=lecta-healthcheck`, `Sum`, 기간 300초, 평가 2, 경보 데이터 포인트 2, `>= 1`, 데이터 없음은 `breaching`. ALARM과 OK 모두 SNS로.
- SNS 토픽 `lecta-alerts`, 암호화 없음. 메일 주소는 변수 `alert_email`, 값은 gitignore된 `infra/prod/terraform.tfvars`에만.
- 기존 자원은 건드리지 않는다. plan은 `11 to add, 0 to change, 0 to destroy`.
- 커밋, 푸시, PR은 사용자가 요청할 때만 한다. 아래 "커밋" 단계는 사용자 승인 뒤에 실행한다.

## Review Focus

1. **웹 컨테이너가 죽어 Caddy가 502 HTML 페이지를 주면** 원인에 `502`가 들어간 실패여야 한다. JSON 파싱 오류로 묻히면 안 된다. (Task 1 테스트)
2. **헤더는 왔는데 본문이 끝나지 않으면** 10초 제한이 본문 읽기까지 걸려 `timeout`으로 실패해야 한다. Lambda 30초 제한까지 매달리면 원인이 사라진다. (Task 1 테스트)
3. **200이지만 JSON이 아닌 본문**(리디렉션 끝의 다른 페이지 등)은 정상으로 넘기면 안 된다. (Task 1 테스트)
4. **본문이 길면** 오류 메시지는 본문을 200자까지만 담는다. 로그와 알람 이유가 HTML로 넘치지 않게. (Task 1 테스트)
5. **`HEALTH_URL`이 비어 있으면** handler는 요청하지 않고 `HEALTH_URL`을 말하는 오류로 실패해야 한다. 설정 실수가 "사이트 정상"으로 보이면 안 된다. (Task 1 테스트)

---

### Task 1: 검사 로직과 Lambda handler

**Files:**
- Create: `infra/prod/healthcheck/index.mjs`
- Create: `infra/prod/healthcheck/index.d.mts` (테스트 파일의 `tsc --noEmit`용 타입 선언. `allowJs: false`라서 필요하다)
- Test: `tests/healthcheck-lambda.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type HealthResult =
    | { ok: true; status: number; ms: number }
    | { ok: false; reason: string; ms: number };
  export function checkHealth(
    url: string,
    opts?: { fetchImpl?: typeof fetch; timeoutMs?: number }, // 기본 globalThis.fetch, 10000
  ): Promise<HealthResult>;            // 절대 throw하지 않는다
  export function handler(): Promise<{ status: number; ms: number }>;
  // process.env.HEALTH_URL로 checkHealth를 부른다. ok면 결과를 반환하고 console.log 한 줄,
  // 아니면 console.error 한 줄 뒤 new Error(`healthcheck failed: ${reason}`)를 throw.
  // HEALTH_URL이 없으면 요청 없이 Error("HEALTH_URL is not set")를 throw.
  ```
- Task 2가 이 폴더를 zip으로 묶는다. 폴더에는 `index.mjs`와 `index.d.mts`만 둔다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`tests/healthcheck-lambda.test.ts`에서 `../infra/prod/healthcheck/index.mjs`를 import한다. 가짜 `fetchImpl`은 `new Response(body, { status })`를 돌려준다.

| 테스트 이름 | 입력 | 기대 |
|---|---|---|
| `passes on 200 with status ok` | 200, `{"status":"ok","db":true}` | `ok: true`, `status: 200`, `ms >= 0` |
| `fails on 503 and says so` | 503, `{"status":"degraded","db":false}` | `ok: false`, `reason`에 `503` |
| `fails on a 502 html page with the status, not a parse error` | 502, `<html>Bad Gateway</html>` | `reason`에 `502`, `JSON`이라는 말은 없음 |
| `fails on 200 when status is not ok` | 200, `{"status":"degraded"}` | `reason`에 `degraded` |
| `fails on 200 with a body that is not JSON` | 200, `<html>login</html>` | `ok: false`, `reason`에 `not JSON` |
| `caps the body in the reason at 200 chars` | 500, `"x".repeat(5000)` | `reason.length <= 300` |
| `times out when the server never answers` | `fetchImpl`이 `signal`의 abort까지 기다렸다가 `signal.reason`으로 reject, `timeoutMs: 50` | `reason`에 `timeout` |
| `times out when the body never ends` | 200 응답, 본문 `ReadableStream`이 끝나지 않고 `signal` abort 때 `controller.error(signal.reason)`, `timeoutMs: 50` | `reason`에 `timeout` |
| `fails on a connection error` | `fetchImpl`이 `new TypeError("fetch failed")`로 reject | `reason`에 `fetch failed` |
| `handler refuses to run without HEALTH_URL` | `vi.stubEnv("HEALTH_URL", "")` | `handler()`가 `HEALTH_URL`이 들어간 오류로 reject, `fetch` 호출 0회 |
| `handler throws with the reason when the check fails` | `HEALTH_URL` 설정, `vi.stubGlobal("fetch", ...)`가 503 | `healthcheck failed: `로 시작하고 `503`이 들어간 오류 |
| `handler returns status and time when healthy` | 위와 같되 200 + ok | `{ status: 200, ms }` 반환 |

- [ ] **Step 2: 실패를 확인한다**

Run: `npx vitest run tests/healthcheck-lambda.test.ts`
Expected: FAIL (모듈이 없음)

- [ ] **Step 3: `infra/prod/healthcheck/index.mjs`와 `index.d.mts`를 구현한다**

`AbortSignal.timeout(timeoutMs)` 하나를 `fetch`와 본문 읽기(`res.text()`) 둘 다에 걸리게 한다. 즉 `text()`도 같은 try 안에서 기다린다. 잡은 오류의 `name`이 `TimeoutError` 또는 `AbortError`면 `timeout after ${timeoutMs}ms`, 그 밖에는 `error.message`를 쓴다. 상태가 200이 아니면 JSON을 파싱하지 않고 `HTTP ${status}: ${본문 앞 200자}`. 200이면 `JSON.parse`가 실패할 때 `HTTP 200 but body is not JSON: ...`, `status`가 `"ok"`가 아니면 `HTTP 200 but status is ${값}`. `ms`는 `performance.now()` 차이를 반올림한 값. 로그 한 줄은 JSON(`{"ok":...,"status"|"reason":...,"ms":...}`)으로 남긴다.

- [ ] **Step 4: 통과를 확인한다**

Run: `npx vitest run tests/healthcheck-lambda.test.ts && npm run typecheck`
Expected: 12 passed, typecheck 오류 없음

- [ ] **Step 5: 전체 테스트**

Run: `npm test`
Expected: 기존 테스트와 새 테스트 모두 통과

- [ ] **Step 6: 커밋 (사용자 승인 뒤)**

```bash
git add infra/prod/healthcheck tests/healthcheck-lambda.test.ts
git commit -m "feat(infra): health check function for /api/health"
```

---

### Task 2: Terraform 자원

**Files:**
- Create: `infra/prod/healthcheck.tf`, `infra/prod/variables.tf`, `infra/prod/terraform.tfvars.example`
- Modify: `infra/prod/versions.tf` (`hashicorp/archive` 추가), `infra/prod/.terraform.lock.hcl` (`terraform init`이 갱신), `infra/prod/outputs.tf`, `.gitignore` (`infra/prod/.build/`)

**Interfaces:**
- Consumes: Task 1의 `infra/prod/healthcheck/` 폴더, handler `index.handler`.
- Produces: output `alerts_topic_arn`, `healthcheck_function_name`. Task 3의 런북이 이 이름을 쓴다.

- [ ] **Step 1: 변수와 provider**

`variables.tf`:
- `alert_email` (string, 기본값 없음, 설명 "Email that receives site-down alerts. Set in terraform.tfvars, which git ignores.")
- `health_url` (string, 기본 `https://15-165-169-171.sslip.io/api/health`)

`terraform.tfvars.example`: `alert_email = "you@example.com"` 한 줄과, 이 파일을 `terraform.tfvars`로 복사하라는 주석.

`versions.tf`의 `required_providers`에 `archive = { source = "hashicorp/archive", version = "~> 2.7" }`를 추가한다(실제로 받은 버전이 2.7보다 낮으면 그 버전의 마이너로 맞춘다).

- [ ] **Step 2: `healthcheck.tf`에 자원 11개를 쓴다**

파일 첫 줄 주석: 무엇을 하는지, 설계 문서 위치.

| 자원 | 값 |
|---|---|
| `data.archive_file.healthcheck` | `source_dir = "${path.module}/healthcheck"`, `excludes = ["index.d.mts"]`, `output_path = "${path.module}/.build/healthcheck.zip"` |
| `aws_iam_role.healthcheck` | `lecta-healthcheck`, 신뢰 대상 `lambda.amazonaws.com` |
| `aws_iam_role_policy.healthcheck` | `logs:CreateLogStream`, `logs:PutLogEvents`를 아래 로그 그룹의 `arn`과 `arn:*`에만 |
| `aws_cloudwatch_log_group.healthcheck` | `/aws/lambda/lecta-healthcheck`, 14일 |
| `aws_lambda_function.healthcheck` | Global Constraints 값, `source_code_hash = data.archive_file.healthcheck.output_base64sha256`, `environment.variables.HEALTH_URL = var.health_url`, `depends_on` = 로그 그룹과 역할 정책 |
| `aws_lambda_function_event_invoke_config.healthcheck` | `maximum_retry_attempts = 0`, `maximum_event_age_in_seconds = 300` |
| `aws_iam_role.scheduler` | `lecta-healthcheck-scheduler`, 신뢰 대상 `scheduler.amazonaws.com`, 조건 `aws:SourceAccount = 478715310167` |
| `aws_iam_role_policy.scheduler` | `lambda:InvokeFunction`을 이 함수 ARN에만 |
| `aws_scheduler_schedule.healthcheck` | `lecta-healthcheck`, `rate(5 minutes)`, `flexible_time_window { mode = "OFF" }`, target은 함수 ARN과 위 역할 |
| `aws_sns_topic.alerts` | `lecta-alerts` |
| `aws_sns_topic_subscription.alert_email` | protocol `email`, endpoint `var.alert_email` |
| `aws_cloudwatch_metric_alarm.site_down` | Global Constraints의 알람 값. `alarm_actions`와 `ok_actions`에 토픽. 설명: `Lecta /api/health failed twice in a row (5 minute checks), or the checker stopped. Runbook: infra/README.md step 5.` |

`outputs.tf`에 `alerts_topic_arn`, `healthcheck_function_name`을 추가한다. `.gitignore`의 terraform 묶음에 `infra/prod/.build/`를 추가한다.

- [ ] **Step 3: 형식과 문법**

Run: `cd infra/prod && terraform fmt -check && terraform init && terraform validate`
Expected: fmt 출력 없음, `Success! The configuration is valid.`, `.terraform.lock.hcl`에 `hashicorp/archive` 항목이 생김

- [ ] **Step 4: plan (Claude가 실행해 사용자에게 보여 준다)**

`infra/prod/terraform.tfvars`에 사용자 메일 주소를 넣는다(사용자에게 받는다. 커밋되지 않는지 `git status`로 확인).

Run: `cd infra/prod && terraform plan -out=healthcheck.tfplan`
Expected: `Plan: 11 to add, 0 to change, 0 to destroy.` 기존 자원 이름이 change나 destroy에 하나도 없다. 하나라도 있으면 멈추고 사용자에게 보고한다.

- [ ] **Step 5: 커밋 (사용자 승인 뒤)**

```bash
git add infra/prod/healthcheck.tf infra/prod/variables.tf infra/prod/terraform.tfvars.example \
  infra/prod/versions.tf infra/prod/.terraform.lock.hcl infra/prod/outputs.tf .gitignore
git commit -m "feat(infra): email alert when the health check fails twice"
```

---

### Task 3: 런북, apply, 확인

**Files:**
- Modify: `infra/README.md` (맨 끝에 `## 5단계: 헬스체크 알림` 추가. "비상 접속" 앞에 넣으면 그 뒤의 `###` 절들이 5단계 아래로 들어간다)

**Interfaces:**
- Consumes: Task 2의 자원 이름과 output.

- [ ] **Step 1: 런북 5단계를 쓴다**

다른 단계와 같은 형식(명령, 그리고 성공이면 보이는 것):
1. `cp terraform.tfvars.example terraform.tfvars` 후 메일 주소 입력. `terraform plan`이 `11 to add`인지 확인, `terraform apply`.
2. 메일함의 "AWS Notification - Subscription Confirmation"에서 승인 링크를 누른다. `aws sns list-subscriptions-by-topic --topic-arn $(terraform output -raw alerts_topic_arn)`에서 `SubscriptionArn`이 `PendingConfirmation`이 아니면 끝.
3. 한 번 실행: `aws lambda invoke --function-name lecta-healthcheck /tmp/hc.json && cat /tmp/hc.json`이 `{"status":200,...}`.
4. 30분 뒤 Errors 지표에 0이 찍히는지: `aws cloudwatch get-metric-statistics --namespace AWS/Lambda --metric-name Errors --dimensions Name=FunctionName,Value=lecta-healthcheck --statistics Sum --period 300 --start-time <30분 전 UTC> --end-time <지금 UTC>`. 데이터 포인트가 5개 이상이고 모두 `0.0`. 비어 있으면 알람이 계속 울릴 것이므로 설계 문서의 대안(Invocations 기준)으로 바꾼다.
5. 알림 경로 시험: `aws cloudwatch set-alarm-state --alarm-name lecta-site-down --state-value ALARM --state-reason "manual test"`. ALARM 메일이 오고, 5분 안에 다음 평가에서 OK 메일이 온다.
6. **알림이 왔을 때 할 일**: `curl -sS https://15-165-169-171.sslip.io/api/health`, Lambda 로그(`aws logs tail /aws/lambda/lecta-healthcheck --since 30m`)의 `reason`, SSM 세션에서 `docker compose -f docker-compose.prod.yml --env-file .env.production ps`. 배포나 refresh 중인지 Actions 탭도 본다.
7. 끄기와 되돌리기: 계획된 점검 동안 메일을 막으려면 `aws cloudwatch disable-alarm-actions --alarm-names lecta-site-down`, 끝나면 `enable-alarm-actions`(그 사이 `terraform plan`은 `actions_enabled` 변경을 보여 주는 것이 정상). 없앨 때는 PR revert 후 apply.
8. 나중에 Slack으로 받으려면 Amazon Q Developer in chat applications(옛 AWS Chatbot)에서 Slack 채널에 토픽 `lecta-alerts`를 연결한다. 메일 구독은 그대로 둬도 된다.

런북 맨 위 "Terraform 밖에 두는 자원" 표는 바꾸지 않는다. 이번 자원은 모두 Terraform 안에 있다.

- [ ] **Step 2: 디자인 검사와 전체 테스트**

Run: `node scripts/design-check.mjs origin/main && npm run typecheck && npm test`
Expected: 디자인 검사 통과, typecheck 오류 없음, 테스트 모두 통과

- [ ] **Step 3: apply (사용자 확인 뒤)**

Task 2 Step 4의 plan 출력을 보여 주고 사용자가 확인하면 `terraform apply healthcheck.tfplan`. 이어서 `terraform plan`이 `No changes.`.

- [ ] **Step 4: 런북 2-5번을 실행한다**

메일 승인은 사용자가 한다. Claude는 승인 상태, Lambda 한 번 실행, 30분 뒤 Errors 지표, `set-alarm-state` 시험 결과를 보고한다. 사용자에게 ALARM과 OK 메일 두 통을 받았는지 묻는다.

- [ ] **Step 5: 다음 날 확인**

03:00 refresh와 그 사이 배포 뒤에도 ALARM 메일이 없었는지 `aws cloudwatch describe-alarm-history --alarm-name lecta-site-down --history-item-type StateUpdate`로 확인한다. 상태 변경이 시험 2건뿐이면 통과.

- [ ] **Step 6: 커밋 (사용자 승인 뒤)**

```bash
git add infra/README.md docs/superpowers/specs/2026-12-16-healthcheck-alert-design.md \
  docs/superpowers/plans/2026-12-16-healthcheck-alert.md
git commit -m "docs(infra): runbook step 5, health check alert"
```
