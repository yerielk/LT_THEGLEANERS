# Lecta 운영 인프라 Terraform 코드화 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 기존 EC2를 Terraform 관리로 가져오고, 서버 밖 백업과 SSH 없는 배포(OIDC + SSM)를 만든 뒤 22번 포트를 닫는다.

**Architecture:** `infra/bootstrap`(로컬 상태, 상태 버킷만)과 `infra/prod`(S3 상태, 나머지 전부) 두 Terraform 루트를 둔다. 서버 쪽 동작은 `deploy/`의 셸 스크립트 두 개(`backup-db.sh`, `ssm-run.sh`)가 맡고, vitest가 가짜 `aws`/`docker`를 PATH에 넣어 이 스크립트를 테스트한다. `apply`와 콘솔, 서버 작업은 사용자가 `infra/README.md` 런북을 따라 직접 한다.

**Tech Stack:** Terraform 1.17.x, hashicorp/aws provider 6.x, AWS SSM Run Command, GitHub Actions OIDC(`aws-actions/configure-aws-credentials@v6`), bash, vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-aws-terraform-infra-design.md`

## Global Constraints

- 계정 `478715310167`, 리전 `ap-northeast-2`. 자격 증명은 `AWS_PROFILE=lecta`. 코드에 프로파일 이름을 넣지 않는다.
- `required_version = ">= 1.10"`, provider `hashicorp/aws` `~> 6.75`.
- provider `default_tags`: `Project = "lecta"`, `ManagedBy = "terraform"`.
- 리소스 이름과 설명에 em dash 금지. 하이픈을 쓴다.
- 상태 버킷 `lecta-tfstate-478715310167`, key `prod/terraform.tfstate`, `use_lockfile = true`.
- 백업 버킷 `lecta-backups-478715310167`, 덤프 경로 `postgres/lecta-YYYY-MM-DD.dump`(KST 날짜).
- 로그 그룹 `/lecta/ssm`, 보관 14일.
- 인스턴스 `i-019341bc049beddda`, EIP `eipalloc-005fe6c5cf37c243e`, 보안 그룹 `sg-0e003003d3757fa37`, 루트 볼륨 `vol-040e55ccddbee6102`.
- 인스턴스, EIP, 두 버킷은 `prevent_destroy = true`. 인스턴스는 `ignore_changes = [ami, user_data, user_data_base64]`.
- OIDC 신뢰 `sub = repo:yerielk/LT_THEGLEANERS:ref:refs/heads/main`, 배포 역할 최대 세션 7200초.
- 실행 제한: 배포 1800초, refresh 7200초.
- 마크다운 범위 표기는 `-`를 쓴다(`~` 금지).
- 커밋, 푸시는 사용자가 diff를 확인한 뒤에 한다.

## Review Focus

1. **pg_dump가 실패하거나 빈 출력을 내면** 백업 스크립트는 실패로 끝나고 S3에 아무것도 올리지 않아야 한다. 빈 객체가 그날 덤프를 덮으면 안 된다. (Task 4 테스트)
2. **SSM 명령 직후 `InvocationDoesNotExist`가 나와도** 배포가 실패로 처리되면 안 된다. 잠깐 뒤 다시 조회해야 한다. (Task 5 테스트)
3. **원격 명령이 실패, 시간 초과, 취소되면** CI가 빨간불로 끝나고 서버 로그 끝부분을 보여 줘야 한다. 성공으로 넘어가면 깨진 배포가 헬스체크까지 간다. (Task 5 테스트)
4. **스크립트 이름 인자에 경로나 셸 문자가 섞이면** 원격 실행 없이 거부해야 한다. (Task 5 테스트)
5. **import 후 plan에 인스턴스나 보안 그룹 교체(`must be replaced`)가 보이면** apply하지 않는다. 이름, 설명 같은 교체 유발 속성은 실제 값과 같아야 한다. (Task 2 검증 단계)

---

### Task 1: 상태 저장소와 Terraform 골격

**Files:**
- Create: `infra/bootstrap/main.tf`, `infra/bootstrap/versions.tf`
- Create: `infra/README.md` (런북. 이 Task에서는 사전 준비와 0단계만)
- Modify: `.gitignore` (`.terraform/`, `*.tfstate`, `*.tfstate.*`, `*.tfvars`, `infra/prod/generated.tf` 추가)

**Interfaces:**
- Produces: S3 버킷 `lecta-tfstate-478715310167`. Task 2의 backend가 이 이름을 쓴다.

- [ ] **Step 1: 사용자 사전 준비를 런북에 쓴다**

`infra/README.md` "사전 준비" 절: `brew tap hashicorp/tap && brew install hashicorp/tap/terraform`, `brew install --cask session-manager-plugin`, `aws login --profile lecta`, `export AWS_PROFILE=lecta`, hanjoon MFA 등록(콘솔 경로). 각 항목에 "성공이면 보이는 것"(`terraform version`이 1.17 이상, `aws sts get-caller-identity`가 `user/hanjoon`)을 붙인다.

- [ ] **Step 2: `infra/bootstrap`을 쓴다**

`versions.tf`: Global Constraints의 버전과 provider 블록(region, default_tags). 백엔드 없음(로컬 상태).
`main.tf`: `aws_s3_bucket.tfstate`(`prevent_destroy`), `aws_s3_bucket_versioning`(Enabled), `aws_s3_bucket_server_side_encryption_configuration`(AES256), `aws_s3_bucket_public_access_block`(네 항목 모두 true).

- [ ] **Step 3: 형식과 문법을 확인한다**

Run: `cd infra/bootstrap && terraform fmt -check && terraform init -backend=false && terraform validate`
Expected: `Success! The configuration is valid.`

- [ ] **Step 4: (사용자) apply 하고 확인한다**

런북 0단계에 쓴다: `terraform init && terraform plan`에서 `4 to add`, 이어서 `terraform apply`.
확인: `aws s3api get-bucket-versioning --bucket lecta-tfstate-478715310167`이 `"Status": "Enabled"`.

- [ ] **Step 5: 커밋**

```bash
git add .gitignore infra/bootstrap infra/README.md
git commit -m "infra: add terraform state bucket bootstrap"
```

### Task 2: 기존 자원 import

**Files:**
- Create: `infra/prod/versions.tf` (provider, backend), `infra/prod/imports.tf`, `infra/prod/ec2.tf`, `infra/prod/security_group.tf`, `infra/prod/outputs.tf`
- Modify: `infra/README.md` (1단계)

**Interfaces:**
- Consumes: 상태 버킷(Task 1)
- Produces: `aws_instance.web`, `aws_eip.web`, `aws_security_group.web`, 규칙 리소스 6개. 규칙 이름은 `aws_vpc_security_group_ingress_rule.http`, `.https`, `.ssh_anywhere`, `.ssh_current_network`, `.ssh_2026_11_08`, `aws_vpc_security_group_egress_rule.all`. Task 3은 `aws_instance.web`에 프로필을 붙이고, Task 6은 `ssh_*` 세 개를 지운다. 출력 `instance_id`, `instance_arn`.

- [ ] **Step 1: `versions.tf`와 `imports.tf`를 쓴다**

backend `s3`: bucket, key, region, `use_lockfile = true`. `imports.tf`에 `import` 블록 9개: 인스턴스, EIP, 보안 그룹, 규칙 6개(`sgr-0dffec23c3dec7a95` 80, `sgr-0b309278e5bd3c400` 443, `sgr-01c4fe19bcd53a24b` 22 0.0.0.0/0, `sgr-05859f4b157f5622c` 22 `ssh-current-network`, `sgr-0c9915854c44e53cf` 22 `ssh-2026-11-08`, `sgr-0aa6e070ff4c5ce62` egress).

- [ ] **Step 2: (사용자) 설정을 생성한다**

Run: `cd infra/prod && terraform init && terraform plan -generate-config-out=generated.tf`
Expected: `generated.tf`가 생기고 plan에 `9 to import`.

- [ ] **Step 3: 생성된 설정을 정리해 파일로 옮긴다**

`generated.tf`의 블록을 `ec2.tf`, `security_group.tf`로 옮기고 `generated.tf`는 지운다. 읽기 전용, 기본값 속성은 지운다. 남길 것: 인스턴스의 `ami`, `instance_type`, `subnet_id`, `vpc_security_group_ids`, `key_name`, `metadata_options`, `tags`. 보안 그룹의 `name`과 `description`은 생성된 값 그대로 둔다(바뀌면 교체된다). 보안 그룹 블록 안에 `ingress`/`egress`를 쓰지 않는다. Global Constraints의 `lifecycle`을 붙인다. `aws_instance`에 `volume_tags`를 쓰지 않는다(Task 3의 `aws_ec2_tag`와 충돌).

- [ ] **Step 4: plan이 태그 추가뿐인지 확인한다**

Run: `terraform fmt -check && terraform validate && terraform plan`
Expected: `9 to import`, 바뀌는 것은 `tags_all`에 `Project`, `ManagedBy` 추가뿐. `must be replaced`나 `to destroy`가 0. 그 밖의 diff가 보이면 Step 3으로 돌아가 코드를 실제 값에 맞춘다.

- [ ] **Step 5: (사용자) apply 하고 서비스가 그대로인지 확인한다**

`terraform apply` 후 `curl -fsS https://<도메인>/api/health`가 200, `aws ec2 describe-instances --instance-ids i-019341bc049beddda --query 'Reservations[0].Instances[0].State.Name'`이 `running`. 런북 1단계에 이 순서를 쓴다.

- [ ] **Step 6: 커밋**

```bash
git add infra/prod infra/README.md
git commit -m "infra: import existing ec2, eip and security group"
```

### Task 3: 백업 인프라와 인스턴스 역할

**Files:**
- Create: `infra/prod/iam_instance.tf`, `infra/prod/backup.tf`, `infra/prod/dlm.tf`, `infra/prod/logs.tf`
- Modify: `infra/prod/ec2.tf` (`iam_instance_profile` 추가), `infra/prod/outputs.tf`, `infra/README.md` (2단계 인프라 부분)

**Interfaces:**
- Consumes: `aws_instance.web`(Task 2)
- Produces: `aws_s3_bucket.backups`(`lecta-backups-478715310167`), `aws_cloudwatch_log_group.ssm`(`/lecta/ssm`), 인스턴스 역할 `lecta-web`. 출력 `backup_bucket`, `ssm_log_group`.

- [ ] **Step 1: 백업 버킷과 로그 그룹을 쓴다**

`backup.tf`: 버킷(`prevent_destroy`), 버전 관리, SSE-S3, 퍼블릭 차단, 수명 주기 규칙 하나(prefix `postgres/`, `expiration.days = 30`, `noncurrent_version_expiration.noncurrent_days = 7`).
`logs.tf`: `/lecta/ssm`, `retention_in_days = 14`.

- [ ] **Step 2: 인스턴스 역할을 쓴다**

`iam_instance.tf`: 역할 `lecta-web`(신뢰 `ec2.amazonaws.com`), `AmazonSSMManagedInstanceCore` 연결, 인라인 정책 세 문장:
- `s3:PutObject` on `${backup_bucket_arn}/postgres/*` (Get, Delete, List 없음)
- `logs:CreateLogStream`, `logs:PutLogEvents`, `logs:DescribeLogStreams` on 로그 그룹 ARN과 `:*`
- `logs:DescribeLogGroups` on `*`

인스턴스 프로필 `lecta-web`. `ec2.tf`의 `aws_instance.web`에 `iam_instance_profile` 추가.

- [ ] **Step 3: DLM을 쓴다**

`dlm.tf`: `aws_ec2_tag`로 `vol-040e55ccddbee6102`에 `Backup = "daily"`. DLM 역할(신뢰 `dlm.amazonaws.com`, 관리형 정책 `arn:aws:iam::aws:policy/service-role/AWSDataLifecycleManagerServiceRole`). `aws_dlm_lifecycle_policy`: `resource_types = ["VOLUME"]`, `target_tags = { Backup = "daily" }`, 일정 하나(`interval = 24`, `interval_unit = "HOURS"`, `times = ["19:00"]`, `retain_rule.count = 7`, `copy_tags = true`).

- [ ] **Step 4: plan을 확인한다**

Run: `terraform fmt -check && terraform validate && terraform plan`
Expected: 추가만 있고(버킷 관련, 로그 그룹, 역할, 정책, 프로필, 태그, DLM), 인스턴스는 `~ update in-place`로 `iam_instance_profile`만 바뀐다. 교체, 삭제 0.

- [ ] **Step 5: (사용자) apply 하고 SSM 등록을 확인한다**

`terraform apply` 후 몇 분 안에 `aws ssm describe-instance-information --query 'InstanceInformationList[].InstanceId'`에 `i-019341bc049beddda`가 보인다. 10분이 지나도 안 보이면 SSH로 들어가 `sudo snap restart amazon-ssm-agent`. 확인 후 `aws ssm start-session --target i-019341bc049beddda`로 셸이 열리는지 본다. 런북 2단계 앞부분에 쓴다.

- [ ] **Step 6: 커밋**

```bash
git add infra/prod infra/README.md
git commit -m "infra: add backup bucket, ebs snapshot policy and instance role"
```

### Task 4: DB 백업 스크립트와 복구 훈련

**Files:**
- Create: `deploy/backup-db.sh`
- Test: `tests/backup-db.test.ts`
- Modify: `infra/README.md` (2단계 cron과 복구 훈련), `docs/deploy.md` ("매일 백업" crontab 예시를 새 스크립트로 바꾼다)

**Interfaces:**
- Consumes: 백업 버킷, 인스턴스 역할(Task 3)
- Produces: `deploy/backup-db.sh` (인자 없음). 환경 변수 `LECTA_DIR`(기본 `$HOME/LT_THEGLEANERS`), `BACKUP_BUCKET`(기본 `lecta-backups-478715310167`). 성공 시 0, 그 밖에는 0이 아닌 코드.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

헬퍼: `run(env)`는 `spawnSync("bash", ["deploy/backup-db.sh"])`를 PATH, `LECTA_DIR`, `TMPDIR=<dir>/tmp`를 넣어 실행하고, `read(name)`, `exists(name)`은 임시 디렉터리 `dir` 안의 파일을 본다. 테스트는 임시 디렉터리에 가짜 `docker`, `aws`를 만들어 PATH 맨 앞에 두고 `bash deploy/backup-db.sh`를 `LECTA_DIR=<임시>`로 실행한다. 가짜 `docker`는 `FAKE_DUMP` 내용을 출력하고 `FAKE_DOCKER_EXIT`로 끝난다. 가짜 `aws`는 인자를 `aws.log`에 쓰고, `s3 cp <파일> <대상>`이면 파일을 `uploaded`로 복사한다.

```ts
it("uploads the dump under postgres/lecta-<KST date>.dump", () => {
  const r = run({ FAKE_DUMP: "PGDMP-data" });
  expect(r.status).toBe(0);
  expect(read("aws.log")).toMatch(/s3 cp \S+ s3:\/\/lecta-backups-478715310167\/postgres\/lecta-\d{4}-\d{2}-\d{2}\.dump/);
  expect(read("uploaded")).toBe("PGDMP-data");
});
it("uses the Asia/Seoul date for the key", () => {
  run({ FAKE_DUMP: "x" });
  const kst = execSync("TZ=Asia/Seoul date +%F").toString().trim();
  expect(read("aws.log")).toContain(`postgres/lecta-${kst}.dump`);
});
it("fails without uploading when pg_dump fails", () => {
  const r = run({ FAKE_DUMP: "partial", FAKE_DOCKER_EXIT: "1" });
  expect(r.status).not.toBe(0);
  expect(exists("aws.log")).toBe(false);
});
it("fails without uploading when the dump is empty", () => {
  const r = run({ FAKE_DUMP: "" });
  expect(r.status).not.toBe(0);
  expect(exists("aws.log")).toBe(false);
});
it.each([{ FAKE_DUMP: "x" }, { FAKE_DUMP: "x", FAKE_DOCKER_EXIT: "1" }])("leaves no temp dump file behind (%j)", (env) => {
  run(env);
  expect(readdirSync(join(dir, "tmp"))).toEqual([]);
});
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `npx vitest run tests/backup-db.test.ts`
Expected: FAIL (스크립트 없음)

- [ ] **Step 3: `deploy/backup-db.sh`를 쓴다**

`set -euo pipefail`. `mktemp`로 임시 파일, `trap`으로 항상 삭제. `docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres pg_dump -U lecta -Fc lecta > "$tmp"`. 파일이 비어 있으면 실패. 키 날짜는 `TZ=Asia/Seoul date +%F`. `aws s3 cp "$tmp" "s3://$BACKUP_BUCKET/postgres/lecta-$DATE.dump" --only-show-errors`. 실행 권한을 준다(`chmod +x`).

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `npx vitest run tests/backup-db.test.ts`
Expected: PASS 5개

- [ ] **Step 5: 런북 2단계(cron, 복구 훈련)를 쓴다**

순서: 이 스크립트가 main에 머지된 뒤 진행한다고 적는다. 서버에서 `timedatectl`로 시간대 확인, `sudo snap install aws-cli --classic`, `crontab -l`로 기존 백업 줄 확인, cron 한 줄 등록(UTC면 `0 19 * * * $HOME/LT_THEGLEANERS/deploy/backup-db.sh >> $HOME/backup-db.log 2>&1`), 한 번 수동 실행 후 `aws s3 ls s3://lecta-backups-478715310167/postgres/`에 오늘 날짜 파일. 복구 훈련은 설계 문서 6.4절 1-5번을 명령으로 적는다. 5번의 임시 인스턴스는 `run-instances`(t4g.nano, 같은 AZ `ap-northeast-2b`, Ubuntu arm64 AMI)와 `create-volume --snapshot-id`, `attach-volume`, SSM 세션에서 `sudo mount`, 확인 후 `terminate-instances`와 `delete-volume`.

- [ ] **Step 6: `docs/deploy.md` 백업 절을 고친다**

"매일 백업(crontab 예시, 7일 보관)" 코드 블록을 `deploy/backup-db.sh` cron 한 줄과 "S3 30일, EBS 스냅샷 7개, 자세한 절차는 `infra/README.md`" 한 문장으로 바꾼다. 다른 절은 건드리지 않는다.

- [ ] **Step 7: 전체 테스트와 커밋**

Run: `npm run typecheck && npm test`
Expected: 새 테스트 포함 전부 통과(기존 `genres.test.ts` 5초 타임아웃은 병렬 실행 시 main에서도 나는 기존 문제다. 나면 `--testTimeout=20000`으로 재확인).

```bash
git add deploy/backup-db.sh tests/backup-db.test.ts infra/README.md docs/deploy.md
git commit -m "feat: daily postgres dump to s3"
```

여기까지(Task 1-4)를 첫 PR로 올린다. cron이 main의 스크립트를 쓰기 때문이다.

### Task 5: OIDC 역할과 SSM 배포

**Files:**
- Create: `infra/prod/github_oidc.tf`, `deploy/ssm-run.sh`
- Test: `tests/ssm-run.test.ts`
- Modify: `.github/workflows/deploy.yml`, `.github/workflows/refresh-metadata.yml`, `infra/prod/outputs.tf`, `infra/README.md` (3단계), `docs/deploy.md` (refresh 설명의 "SSH로" 문구)

**Interfaces:**
- Consumes: `aws_instance.web`, `aws_cloudwatch_log_group.ssm`(Task 2, 3)
- Produces: 역할 `lecta-github-deploy`, 출력 `github_deploy_role_arn`. 스크립트 `deploy/ssm-run.sh <script> <timeout-seconds>`. 환경 변수 `DEPLOY_INSTANCE_ID`(필수), `SSM_LOG_GROUP`(기본 `/lecta/ssm`), `SSM_POLL_SECONDS`(기본 10). 원격 성공 0, 원격 실패 1, 인자 오류 2.

- [ ] **Step 1: OIDC와 역할을 쓴다**

`github_oidc.tf`: `aws_iam_openid_connect_provider`(`url = "https://token.actions.githubusercontent.com"`, `client_id_list = ["sts.amazonaws.com"]`). 역할 `lecta-github-deploy`, `max_session_duration = 7200`, 신뢰 정책은 Global Constraints의 `aud`, `sub` 조건(`StringEquals`). 인라인 정책:
- `ssm:SendCommand` on 인스턴스 ARN과 `arn:aws:ssm:ap-northeast-2::document/AWS-RunShellScript`
- `ssm:GetCommandInvocation`, `ssm:ListCommandInvocations` on `*`
- `logs:GetLogEvents`, `logs:FilterLogEvents` on 로그 그룹 ARN과 `:*`

Run: `terraform fmt -check && terraform validate && terraform plan`
Expected: 추가만(공급자, 역할, 정책), 변경, 삭제 0.

- [ ] **Step 2: ssm-run.sh 실패 테스트를 쓴다**

헬퍼: `run(args, env, opts?: { noInstance?: boolean })`는 `spawnSync("bash", ["deploy/ssm-run.sh", ...args])`를 실행한다. `opts.noInstance`가 아니면 `DEPLOY_INSTANCE_ID=i-test`를 넣는다. `read`, `exists`는 Task 4와 같다. 가짜 `aws`는 인자를 `aws.log`에 쓰고, `send-command`면 `{"Command":{"CommandId":"c1"}}`, `get-command-invocation`이면 `FAKE_STATUSES`(공백 구분)에서 차례로 하나씩 꺼내 `{"Status":"..."}`를 출력한다. 값이 `MISSING`이면 `InvocationDoesNotExist`를 stderr에 쓰고 254로 끝난다. `logs get-log-events`면 `FAKE_LOG`를 담은 이벤트를 출력한다. `SSM_POLL_SECONDS=0`.

```ts
it("runs the script as ubuntu on the instance and returns 0 on Success", () => {
  const r = run(["remote-deploy.sh", "1800"], { FAKE_STATUSES: "InProgress Success" });
  expect(r.status).toBe(0);
  const log = read("aws.log");
  expect(log).toContain("--instance-ids i-test");
  expect(log).toContain("AWS-RunShellScript");
  expect(log).toContain("sudo -iu ubuntu");
  expect(log).toContain("deploy/remote-deploy.sh");
  expect(log).toContain("1800");
  expect(log).toContain("/lecta/ssm");
});
it("retries when the invocation does not exist yet", () => {
  expect(run(["remote-deploy.sh", "1800"], { FAKE_STATUSES: "MISSING InProgress Success" }).status).toBe(0);
});
it.each(["Failed", "TimedOut", "Cancelled"])("exits 1 and prints the log tail on %s", (s) => {
  const r = run(["remote-deploy.sh", "1800"], { FAKE_STATUSES: `InProgress ${s}`, FAKE_LOG: "boom at line 7" });
  expect(r.status).toBe(1);
  expect(r.stdout + r.stderr).toContain("boom at line 7");
});
it.each([["../x.sh"], ["a;b.sh"], ["deploy.txt"], [""]])("rejects script name %j without calling aws", (name) => {
  const r = run([name, "1800"], {});
  expect(r.status).toBe(2);
  expect(exists("aws.log")).toBe(false);
});
it("rejects a non-numeric timeout", () => { expect(run(["remote-deploy.sh", "soon"], {}).status).toBe(2); });
it("requires DEPLOY_INSTANCE_ID", () => { expect(run(["remote-deploy.sh", "1800"], {}, { noInstance: true }).status).toBe(2); });
```

- [ ] **Step 3: 테스트가 실패하는지 확인한다**

Run: `npx vitest run tests/ssm-run.test.ts`
Expected: FAIL (스크립트 없음)

- [ ] **Step 4: `deploy/ssm-run.sh`를 쓴다**

인자 검사: 스크립트 이름은 `^[a-z0-9-]+\.sh$`, 제한 시간은 숫자. 원격 명령은 한 줄:

```
sudo -iu ubuntu bash -lc 'set -euo pipefail; cd ~/LT_THEGLEANERS; git fetch -q origin; git checkout -q main; git pull -q --ff-only; bash deploy/<script>'
```

`aws ssm send-command --instance-ids "$DEPLOY_INSTANCE_ID" --document-name AWS-RunShellScript --parameters` (JSON: `commands`, `executionTimeout`) `--cloud-watch-output-config CloudWatchOutputEnabled=true,CloudWatchLogGroupName=$SSM_LOG_GROUP --query Command.CommandId --output text`. 폴링: `Pending|InProgress|Delayed`와 `InvocationDoesNotExist`는 계속, `Success`는 0, 그 밖의 상태는 로그 스트림 `<CommandId>/<InstanceId>/aws-runShellScript/stdout`와 `stderr`의 마지막 50줄을 출력하고 1. 전체 대기 상한은 제한 시간 + 300초. 실행 권한을 준다.

- [ ] **Step 5: 테스트가 통과하는지 확인한다**

Run: `npx vitest run tests/ssm-run.test.ts`
Expected: PASS 11개

- [ ] **Step 6: 워크플로를 바꾼다**

두 워크플로의 SSH 단계(`mkdir -p ~/.ssh` 부터 `ssh -i ...`까지)를 다음으로 바꾼다. job에 `permissions: { id-token: write, contents: read }`.

```yaml
      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.AWS_DEPLOY_ROLE_ARN }}
          aws-region: ap-northeast-2
          role-duration-seconds: 7200
      - name: Deploy over SSM
        env:
          DEPLOY_INSTANCE_ID: ${{ vars.DEPLOY_INSTANCE_ID }}
        run: deploy/ssm-run.sh remote-deploy.sh 1800
```

refresh는 `remote-refresh.sh 7200`, job에 `timeout-minutes: 130`. 헬스체크, `concurrency`, 트리거는 그대로 둔다. `remote-deploy.sh`와 `remote-refresh.sh`는 고치지 않는다.

- [ ] **Step 7: 런북 3단계와 문서를 쓴다**

런북 순서: (사용자) `terraform apply`, `terraform output github_deploy_role_arn`을 레포 소유자에게 전달, 소유자가 Actions variables `AWS_DEPLOY_ROLE_ARN`, `DEPLOY_INSTANCE_ID=i-019341bc049beddda` 추가, 그다음 이 PR 머지. 머지 후 배포 2번(push 1번 + 수동 1번)과 refresh 수동 1번이 초록인지, CloudWatch Logs `/lecta/ssm`에 출력이 쌓였는지 확인. 실패하면 이 PR을 revert하면 SSH 배포로 돌아간다고 적는다. `docs/deploy.md`의 refresh 설명에서 "SSH로"를 "SSM으로"로 바꾼다.

- [ ] **Step 8: 전체 테스트와 커밋**

Run: `npm run typecheck && npm test`
Expected: 전부 통과

```bash
git add infra/prod deploy/ssm-run.sh tests/ssm-run.test.ts .github/workflows infra/README.md docs/deploy.md
git commit -m "ci: deploy over ssm with github oidc instead of ssh"
```

이 Task는 두 번째 PR이다. variables가 들어가고 SSM 등록이 확인된 뒤에 머지한다.

### Task 6: 22번 닫기와 정리

**Files:**
- Modify: `infra/prod/security_group.tf` (`ssh_*` 규칙 3개와 해당 import 블록 삭제), `infra/README.md` (4단계, 예외 목록, 정리 목록), `docs/deploy.md` ("보안 그룹: 22는 내 IP만" 줄을 SSM 접속 안내로 교체)

**Interfaces:**
- Consumes: Task 2의 규칙 리소스 이름, Task 5의 전환 완료

- [ ] **Step 1: 전제 조건을 확인한다**

Task 5 런북의 확인 항목(SSM 배포 2번, refresh 1번 성공)이 모두 끝났는지 본다. 하나라도 안 됐으면 멈춘다.

- [ ] **Step 2: 22번 규칙을 지운다**

`aws_vpc_security_group_ingress_rule.ssh_anywhere`, `.ssh_current_network`, `.ssh_2026_11_08`과 `imports.tf`의 해당 블록을 지운다.

Run: `terraform plan`
Expected: `3 to destroy`, 대상은 위 세 규칙뿐. 그 밖의 변경 0.

- [ ] **Step 3: 런북 4단계를 쓴다**

순서: 팀 공지(22번 닫힘, 서버 작업은 hanjoon에게 요청) → `terraform apply` → `aws ssm start-session --target i-019341bc049beddda`로 접속 확인 → 서버에서 `cat ~/.ssh/authorized_keys`로 목록 출력, `Lecta-key` 공개키만 남기고 저장(`aws ec2 describe-key-pairs --key-names Lecta-key --include-public-key`로 대조) → 레포 소유자가 secrets `DEPLOY_SSH_KEY`, `DEPLOY_HOST` 삭제 → push 한 번으로 배포 초록 확인. 비상 접속 절차(설계 문서 8절 셋째 줄)를 그대로 옮긴다. 설계 문서 6.7절 예외 목록과 6.6절 정리 목록(보안 그룹 4개, `github-actions-user` 키 비활성화 후 일주일 뒤 삭제, hanjoon MFA)을 체크박스로 옮긴다. 각 삭제 명령 앞에 "대상을 출력해 확인" 명령을 둔다.

- [ ] **Step 4: (사용자) 적용 후 확인한다**

`nc -vz -w 3 15.165.169.171 22`가 시간 초과, `https://<도메인>/api/health`가 200, SSM 세션이 열린다.

- [ ] **Step 5: 커밋**

```bash
git add infra/prod infra/README.md docs/deploy.md
git commit -m "infra: close ssh port now that deploys run over ssm"
```

세 번째 PR이다.
