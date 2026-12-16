# Lecta 운영 인프라 Terraform 코드화 설계

작성: 2026-12-16, 상태: 승인 대기

## 1. 왜 하는가

Lecta는 EC2 한 대에 docker compose로 Caddy, web, mcp, Postgres를 올려 운영한다(`docs/deploy.md`). 실제 사용자를 받기 전에 최소한의 운영 안전선을 갖추고, 그 과정을 AWS와 Terraform 실습으로 삼는다.

끝났을 때 다음이 참이어야 한다.

- 서버가 통째로 사라져도 하루 전 상태로 복구할 수 있다. 백업이 서버 밖에 있다.
- 22번 포트가 닫혀 있고, 배포에 SSH 키가 쓰이지 않는다.
- 이 설계가 다루는 자원(6절)의 변경은 코드와 리뷰를 거친다. 그 밖에 콘솔에서 만든 자원은 6.7절 예외 목록에 이유와 함께 남긴다.
- 월 비용이 지금과 거의 같다.

## 2. 현재 상태 (2026-12-16 실측, 계정 478715310167, ap-northeast-2)

| 항목 | 상태 |
|---|---|
| 인스턴스 | `i-019341bc049beddda` "Lecta Server", t4g.small, Ubuntu 24.04 arm64 공식 AMI, 기본 VPC, ap-northeast-2b. IAM 역할 없음. IMDSv2 강제, hop limit 2 |
| 디스크 | `vol-040e55ccddbee6102` gp3 20GB, 암호화 안 됨, 종료 시 삭제 |
| 고정 IP | `eipalloc-005fe6c5cf37c243e` (15.165.169.171) |
| 보안 그룹 | `sg-0e003003d3757fa37` 하나만 연결. 80, 443 전체, 22는 0.0.0.0/0과 /32 두 개(설명 `ssh-current-network`, `ssh-2026-11-08`) |
| 안 쓰는 보안 그룹 | `launch-wizard-1`, `launch-wizard-2`, `ec2-rds-1`, `rds-ec2-1` (연결된 ENI 0개) |
| 백업 | EBS 스냅샷 0개, DLM 정책 없음, S3 덤프 없음 |
| 배포 | GitHub Actions가 `DEPLOY_SSH_KEY`로 `ubuntu@DEPLOY_HOST`에 접속해 `deploy/remote-deploy.sh`(약 3분), 매일 03:00 KST에 `deploy/remote-refresh.sh`(최대 약 54분) 실행 |
| IAM | 사용자 `hanjoon`(admin 그룹, MFA 없음), `github-actions-user`(admin 그룹, 액세스 키 활성, 마지막 사용 2026-07-04). OIDC 공급자 없음 |
| 비용 | 11월 약 9.2 USD, 크레딧으로 전액 상쇄. 남은 크레딧 약 113.6 USD. 예산 알림 2개(10 USD, 제로 스펜드) 있음 |
| 레포 권한 | hanjoon은 `yerielk/LT_THEGLEANERS`에 WRITE. secrets와 variables는 소유자만 바꿀 수 있다 |

## 3. 목표, 비목표, 반목표

**목표**

- Terraform 상태 저장소를 만들고, 기존 EC2, EIP, 보안 그룹을 Terraform 관리로 가져온다.
- Postgres 논리 백업을 매일 S3에 올리고, EBS 스냅샷을 매일 만든다.
- GitHub Actions 배포를 OIDC와 SSM Run Command로 바꾸고, 22번 포트와 배포용 SSH 키를 없앤다.

**비목표 (이번에 안 한다)**

- RDS 분리, 서버 여러 대, 로드밸런서, CloudFront, 컨테이너 레지스트리. 이미지는 지금처럼 서버에서 빌드한다.
- `.env.production`을 Parameter Store로 옮기는 일, 헬스체크, 백업 실패 알림. 다음 단계 후보로 남긴다.
- 루트 볼륨 암호화. 인스턴스 교체가 필요하다.
- Terraform을 CI에서 돌리는 일. `plan`과 `apply`는 사용자가 로컬에서 직접 한다.

**반목표 (이렇게 되면 실패다)**

- 인스턴스가 교체되거나 재부팅되어 서비스가 끊긴다.
- 월 비용이 1.5 USD 넘게 늘어난다.
- main에 push하면 배포된다는 팀의 흐름이 깨진다.
- 새 배포 경로가 검증되기 전에 SSH를 닫아 서버에 못 들어가게 된다.

## 4. 제약

- Terraform 1.10 이상. S3 상태 잠금(`use_lockfile`)을 쓰기 위해서다. AWS provider는 그 시점 최신 메이저로 고정한다.
- 자격 증명은 `AWS_PROFILE=lecta`(IAM 사용자 hanjoon, `aws login` 세션)로 준다. 코드에 프로파일 이름을 넣지 않는다.
- GitHub variables 설정과 secrets 삭제는 레포 소유자(yerielk)가 해야 한다.
- 모든 리소스 이름과 설명에 em dash를 쓰지 않는다.

## 5. 고려한 방식

| 방식 | 장점 | 단점 | 결론 |
|---|---|---|---|
| 콘솔에서 만들고 런북만 남긴다 | 가장 빠르고 화면을 익힌다 | 재현 안 됨, 무엇을 만들었는지 흩어진다 | 탈락 |
| AWS CLI 스크립트를 커밋한다 | 재현은 된다 | 이미 있는지 확인하는 코드를 직접 써야 하고 삭제, 변경 추적이 안 된다 | 탈락 |
| IaC로 새 자원을 만들고 기존 자원은 import한다 | 리뷰, 재현, 삭제가 되고, 돈이 안 든다 | import한 인스턴스를 실수로 교체할 위험 | **선택** |

IaC 도구는 Terraform을 골랐다(사용자 결정). CDK가 레포 언어(TypeScript)와 맞지만, Terraform이 본업과 채용 시장에서 더 넓게 쓰인다. 기존 EC2는 import한다. 대신 `prevent_destroy`와 `ignore_changes`로 교체를 막는다.

## 6. 설계

### 6.1 디렉터리

```
infra/
  bootstrap/   상태 저장 버킷. 로컬 상태, 처음 한 번만 apply
  prod/        나머지 전부. S3 상태
  README.md    단계별 런북 (명령과 확인 방법)
deploy/
  backup-db.sh 새 파일. 서버 cron이 실행
  ssm-run.sh   새 파일. GitHub Actions가 SSM으로 서버 스크립트를 실행하고 끝날 때까지 기다림
```

`infra/bootstrap/terraform.tfstate`는 커밋하지 않는다. 잃어버리면 버킷을 import해서 되살린다. `.gitignore`에 `.terraform/`, `*.tfstate*`, `*.tfvars`를 추가한다. `.terraform.lock.hcl`은 커밋한다.

모든 리소스에 provider `default_tags`로 `Project=lecta`, `ManagedBy=terraform`을 붙인다.

### 6.2 0단계: 상태 저장소 (`infra/bootstrap`)

- S3 버킷 `lecta-tfstate-478715310167`. 버전 관리 켬, SSE-S3 암호화, 퍼블릭 접근 전부 차단, `prevent_destroy`.
- `infra/prod`의 backend는 이 버킷, key `prod/terraform.tfstate`, `use_lockfile = true`.

확인: `infra/prod`에서 `terraform init`이 성공하고, 버킷에 상태 파일과 잠금 파일이 생긴다.

### 6.3 1단계: 기존 자원 가져오기 (동작 변경 없음)

`import` 블록으로 다음을 가져온다.

- `aws_instance` ← `i-019341bc049beddda`. `prevent_destroy = true`, `ignore_changes = [ami, user_data, user_data_base64]`.
- `aws_eip` ← `eipalloc-005fe6c5cf37c243e`. `prevent_destroy = true`.
- `aws_security_group` ← `sg-0e003003d3757fa37`. 규칙은 그룹 안에 쓰지 않고 `aws_vpc_security_group_ingress_rule`/`egress_rule`로 하나씩 둔다. 지금 있는 규칙 6개(`sgr-...`)를 각각 import한다.

확인: `terraform plan`에 바뀌는 것이 태그 추가뿐이다. 그 밖의 변경이 보이면 코드를 실제 값에 맞춘 뒤 다시 plan한다. 특히 인스턴스에 `must be replaced`가 보이면 절대 apply하지 않는다.

### 6.4 2단계: 백업

**인스턴스 역할** `lecta-web` (+ 인스턴스 프로필)

- 관리형 정책 `AmazonSSMManagedInstanceCore`
- 백업 버킷의 `postgres/` 아래에 `s3:PutObject`만 허용. 읽기, 삭제 권한은 주지 않는다. 서버가 털려도 백업을 지울 수 없게 하기 위해서다.
- SSM 명령 출력용 CloudWatch Logs 로그 그룹 `/lecta/ssm`에 스트림 생성, 쓰기 허용(3단계에서 사용).

인스턴스에 프로필을 붙이는 것은 재부팅 없는 변경이다. 붙인 뒤 `aws ssm describe-instance-information`에 인스턴스가 나타나는지 확인한다. Ubuntu 공식 AMI에는 SSM 에이전트가 snap으로 들어 있다. 안 나타나면 서버에서 `sudo snap restart amazon-ssm-agent`를 실행한다.

**백업 버킷** `lecta-backups-478715310167`

- 버전 관리 켬, SSE-S3, 퍼블릭 접근 차단.
- 수명 주기: 현재 버전 30일 뒤 삭제, 이전 버전 7일 뒤 삭제.

**논리 백업** `deploy/backup-db.sh`

- 서버의 ubuntu crontab에서 매일 04:00 KST에 실행한다. 서버 시간대를 `timedatectl`로 먼저 확인한다. UTC면 cron 식은 `0 19 * * *`이다. 03:00 refresh가 길어져도 겹쳐 실행되는 것은 괜찮다(pg_dump는 읽기만 한다).
- 내용: `docker compose ... exec -T postgres pg_dump -U lecta -Fc lecta`를 `aws s3 cp - s3://lecta-backups-478715310167/postgres/lecta-YYYY-MM-DD.dump`로 바로 흘린다. 서버에 덤프 파일을 남기지 않는다.
- 서버에 AWS CLI가 필요하다. `sudo snap install aws-cli --classic`로 설치한다.
- `docs/deploy.md`의 로컬 백업 crontab 예시가 서버에 걸려 있는지 `crontab -l`로 확인한다. 걸려 있으면 새 줄로 바꾼다.

**EBS 스냅샷** (DLM)

- 인스턴스 태그에 `Backup=daily`를 붙인다. 볼륨에 따로 태그를 붙이면 provider 기본 태그가 루트 볼륨 태그를 관리하는 `aws_instance`와 충돌하기 때문이다(구현 중 변경).
- DLM 정책: 이 태그를 가진 인스턴스의 볼륨을 매일 19:00 UTC(04:00 KST)에 스냅샷, 7개 보관.
- DLM 서비스 역할을 Terraform으로 만든다(관리형 정책 `AWSDataLifecycleManagerServiceRole`).

**두 백업의 역할** (설계자 판단)

- 서버 전체를 잃었을 때의 복구 경로는 **EBS 스냅샷**이다. 디스크 전체라 `.env.production`(인증 비밀, 카카오 키, DB 비밀번호), Caddy 인증서, docker 볼륨이 함께 돌아온다. 스냅샷으로 볼륨을 만들어 새 인스턴스에 붙이면 된다.
- **S3 덤프**는 데이터만 되살리는 경로다. 잘못된 마이그레이션이나 실수로 지운 행을 특정 날짜로 되돌릴 때, 또는 스냅샷이 쓸 수 없을 때 쓴다. 덤프만으로는 서비스를 다시 띄울 수 없다. `.env.production`이 없기 때문이다. 이 공백은 Parameter Store 이전(비목표) 때 메운다.

**복구 훈련** (이 단계의 완료 조건)

1. 최신 덤프를 로컬로 받는다.
2. 로컬 docker Postgres에 `pg_restore`로 넣는다.
3. `works` 행 수가 운영과 같은지 확인한다.
4. DLM 스냅샷이 하루 뒤 1개 생겼는지 확인한다.
5. 그 스냅샷으로 같은 AZ에 볼륨을 만들고, 임시 t4g.nano 인스턴스에 붙여 마운트한다. `/home/ubuntu/LT_THEGLEANERS/.env.production`과 Postgres docker 볼륨 디렉터리가 있는지 확인한 뒤 인스턴스와 볼륨을 지운다. 1시간 안에 끝나며 비용은 0.1 USD 미만이다. 임시 자원은 Terraform이 아니라 런북의 CLI 명령으로 만들고 지운다.

### 6.5 3단계: SSM 배포

**GitHub OIDC**

- `aws_iam_openid_connect_provider`: `token.actions.githubusercontent.com`, audience `sts.amazonaws.com`.
- 역할 `lecta-github-deploy`. 신뢰 조건은 `aud = sts.amazonaws.com`, `sub = repo:yerielk@264913984/LT_THEGLEANERS@1438006313:ref:refs/heads/main`(레포가 GitHub의 immutable subject 형식을 써서 소유자, 레포 ID가 붙는다). 두 워크플로(push, schedule, 수동 실행)가 모두 main에서 돌아서 이 조건 하나로 충분하다. 다른 브랜치에서 수동 실행하면 거부되는데, 의도한 동작이다.
- 권한: 인스턴스 ARN과 `AWS-RunShellScript` 문서에 대한 `ssm:SendCommand`, `ssm:GetCommandInvocation`, `ssm:ListCommandInvocations`. 실패 시 로그 끝부분을 보여 주려고 `/lecta/ssm` 로그 그룹 읽기(`logs:GetLogEvents`, `logs:FilterLogEvents`)도 준다.
- 최대 세션 시간은 2시간이다. refresh가 최대 약 54분이라 기본값 1시간이면 폴링 중 자격 증명이 끊길 수 있다. 워크플로의 `role-duration-seconds`도 7200으로 맞춘다.

**워크플로 변경** (`deploy.yml`, `refresh-metadata.yml`)

- SSH 단계를 `aws-actions/configure-aws-credentials`(역할 위임)와 `deploy/ssm-run.sh` 호출로 바꾼다. job에 `permissions: id-token: write, contents: read`를 준다.
- `ssm-run.sh <스크립트>`가 하는 일:
  - `AWS-RunShellScript`로 서버에서 ubuntu 사용자로 `cd ~/LT_THEGLEANERS && git fetch && git checkout main && git pull --ff-only && bash deploy/<스크립트>`를 실행한다. SSM은 root로 실행하므로 `sudo -iu ubuntu`로 감싼다. 지금처럼 CI 체크아웃의 스크립트를 보내지 않고 서버가 받은 최신 스크립트를 실행한다. 둘은 같은 main 커밋이다.
  - 출력은 CloudWatch Logs `/lecta/ssm`(보관 14일)로 보낸다. `get-command-invocation`은 출력이 24,000자에서 잘리기 때문이다.
  - `aws ssm wait`는 약 100초에 끝나므로 쓰지 않는다. 상태가 끝날 때까지 직접 폴링하고, 실패면 로그 마지막 부분을 출력하고 0이 아닌 코드로 끝낸다.
  - 실행 제한 시간: 배포 1800초, refresh 7200초.
- 헬스체크 단계와 `concurrency` 설정은 그대로 둔다.
- 레포 소유자가 variables `AWS_DEPLOY_ROLE_ARN`, `DEPLOY_INSTANCE_ID`를 추가한다. 둘 다 비밀이 아니라 variables에 둔다.

**전환 순서**

1. Terraform으로 OIDC와 역할을 만든다.
2. 워크플로 변경 PR을 머지한다. 이 시점에는 SSH secrets를 지우지 않는다.
3. SSM 배포가 2번, refresh가 1번 성공하는 것을 확인한다.
4. 4단계로 넘어간다.

문제가 생기면 워크플로 PR을 되돌리면 SSH 배포로 돌아간다.

### 6.6 4단계: SSH 닫기와 정리

- 22번 규칙 3개를 Terraform에서 지운다. 서버 접속은 `aws ssm start-session --target i-019341bc049beddda`로 하고, 들어가서 `sudo -iu ubuntu`. 로컬에 `session-manager-plugin`이 필요하다(`brew install --cask session-manager-plugin`).
- 레포 소유자가 `DEPLOY_SSH_KEY`, `DEPLOY_HOST` secrets를 지운다. `DEPLOY_DOMAIN`은 헬스체크에 쓰므로 둔다.
- 서버 접속은 hanjoon만 한다(사용자 결정). 팀원은 배포와 Actions 로그만 쓴다. 팀원용 IAM 사용자는 만들지 않는다.
- 서버 `~/.ssh/authorized_keys`에서 `Lecta-key` 공개키만 남기고 나머지(배포용 키, 팀원 키)를 지운다. 지우기 전에 목록을 출력해 확인한다.
- 22번을 닫기 전에 팀에 공지한다. 서버에서 직접 할 일이 있으면 hanjoon에게 요청하도록 안내한다.
- 키 페어 `Lecta-key`는 남긴다. SSM이 고장 났을 때 보안 그룹을 잠시 열고 들어갈 비상구다.

22번 규칙 3개(0.0.0.0/0 포함)는 4단계 전까지 모두 남긴다. GitHub 러너 IP가 매번 바뀌어서, SSH 배포로 되돌릴 때 0.0.0.0/0 규칙이 필요하기 때문이다.

**Terraform 밖에서 사용자가 결정할 정리 목록** (삭제는 되돌릴 수 없으니 하나씩 확인 후 진행)

- 안 쓰는 보안 그룹 4개 삭제
- `github-actions-user`: 액세스 키 비활성화, 일주일 뒤 문제없으면 사용자 삭제
- `hanjoon` MFA 등록

### 6.7 Terraform 밖에 두는 자원 (예외 목록)

런북에 이 목록과 이유를 그대로 적는다.

| 자원 | 이유 |
|---|---|
| IAM 사용자 `hanjoon`, admin 그룹 | Terraform을 실행하는 자격 증명 자체라서. 코드로 관리하면 실수 한 번에 자기 권한을 잃는다 |
| 키 페어 `Lecta-key` | 비상 접속용. 개인 키는 Terraform이 다룰 수 없다 |
| 예산 알림 2개 | 계정 단위 안전장치라 이 서비스와 수명이 다르다 |
| 상태 버킷 | `infra/bootstrap`의 로컬 상태로 관리한다 |
| 도메인 DNS 레코드 | Route 53 호스팅 영역이 없다. 도메인 등록처 DNS에 있다 |
| 기본 VPC, 서브넷 | AWS가 만든 것. 읽기만 한다(data source) |

## 7. 비용

| 항목 | 월 예상 |
|---|---|
| 백업 버킷 (덤프 30개, 수 MB 단위) | 0.1 USD 미만 |
| EBS 스냅샷 7개 (증분, 20GB 볼륨이 상한) | 0.5-1.0 USD |
| 스냅샷 복구 훈련 (1회, 임시 인스턴스와 볼륨 1시간) | 0.1 USD 미만, 1회 |
| CloudWatch Logs (14일 보관, 무료 한도 안) | 0 |
| 상태 버킷, IAM, OIDC, SSM Run Command, DLM | 0 |
| **합계** | **약 1 USD 이하** |

## 8. 되돌리기

- 각 단계는 해당 Terraform 코드를 되돌리고 apply하면 원상태다. 인스턴스와 EIP는 `prevent_destroy`라 실수로 지워지지 않는다.
- 3단계는 워크플로 PR을 되돌리면 SSH 배포로 돌아간다. 4단계 전까지 SSH secrets와 22번 /32 규칙을 남겨 두는 이유다.
- 4단계 이후 SSM이 안 되면 콘솔에서 보안 그룹에 내 IP의 22번을 잠시 열고 `Lecta-key`로 들어간다.

## 9. 사용자가 정한 것

- 비용은 지금 수준 유지, RDS 없음
- 범위는 0-4단계, 순서도 이대로
- 도구는 Terraform, apply는 사용자가 직접
- 기존 EC2, 보안 그룹은 import
- AWS 작업 자격 증명은 IAM 사용자 hanjoon (`lecta` 프로파일)
- 4단계 이후 서버 접속은 hanjoon만, SSM Session Manager로

## 10. 빌더에게 맡기는 것

- 파일 나누기, 변수와 출력 구성, provider 버전 고정
- `ssm-run.sh`의 따옴표 처리와 폴링 간격
- 키가 아닌 리소스 이름(로그 그룹, 정책 이름 등)
- 런북(`infra/README.md`)의 구체 문구. 단계마다 "실행할 명령"과 "성공이면 보이는 것"을 함께 쓴다
