# Lecta 인프라 런북

운영 서버(EC2 한 대)와 그 주변 자원을 Terraform으로 관리한다. 설계와 이유는 `docs/superpowers/specs/2026-12-16-aws-terraform-infra-design.md`에 있다.

- `bootstrap/`: Terraform 상태를 담을 S3 버킷 하나. 이 폴더의 상태는 로컬 파일(`bootstrap/terraform.tfstate`)이고 커밋하지 않는다. 잃어버리면 `terraform import aws_s3_bucket.tfstate lecta-tfstate-478715310167`부터 다시 가져온다.
- `prod/`: 나머지 전부. 상태는 위 버킷에 있다.

`plan`과 `apply`는 사람이 로컬에서 직접 한다. CI는 Terraform을 실행하지 않는다.

## 사전 준비

| 할 일 | 명령 | 성공이면 보이는 것 |
|---|---|---|
| Terraform 설치 | `brew tap hashicorp/tap && brew install hashicorp/tap/terraform` | `terraform version`이 1.17 이상 |
| Session Manager 플러그인 설치 | `brew install --cask session-manager-plugin` | `session-manager-plugin --version`이 버전 번호를 출력 |
| AWS 로그인 | `aws login --profile lecta` 후 `export AWS_PROFILE=lecta` | `aws sts get-caller-identity`의 `Arn`이 `...:user/hanjoon` |
| hanjoon MFA 등록 | 콘솔: IAM, 사용자, hanjoon, 보안 자격 증명, MFA 디바이스 할당 | 같은 화면에 MFA 디바이스 1개 |

`aws login` 세션은 12시간 유효하고, 90일 동안은 브라우저 없이 갱신된다. 아래 명령은 모두 `AWS_PROFILE=lecta`가 설정된 셸에서 실행한다.

## 0단계: 상태 버킷

```bash
cd infra/bootstrap
terraform init
terraform plan     # 4 to add, 0 to change, 0 to destroy
terraform apply
```

확인:

```bash
aws s3api get-bucket-versioning --bucket lecta-tfstate-478715310167
# "Status": "Enabled"
```

## 1단계: 기존 자원 가져오기와 새 자원 만들기

콘솔에서 만든 인스턴스, 고정 IP, 보안 그룹과 규칙 6개를 Terraform 관리로 가져오고, 같은 apply에서 2단계의 백업 버킷, 스냅샷 정책, 서버 역할, 로그 그룹을 만든다. `infra/prod`에 두 단계의 코드가 함께 있어서 plan도 한 번에 나온다.

```bash
cd infra/prod
terraform init
terraform plan
```

plan에서 확인할 것:

- 마지막 줄이 `Plan: 9 to import, 13 to add, 9 to change, 0 to destroy.`
- `must be replaced`와 `destroy`가 한 군데도 없다. 하나라도 있으면 **apply하지 않는다.** 코드 값을 `aws ec2 describe-...` 결과와 맞춘 뒤 다시 plan한다.
- 가져오는 9개 중 `aws_instance.web`을 뺀 8개는 `tags_all`의 두 태그(`Project`, `ManagedBy`)만 바뀐다. 보안 그룹에는 `revoke_rules_on_delete = false`가 더 보이는데, Terraform 상태에만 저장되는 설정이라 AWS에 보내는 변경이 없다.
- `aws_instance.web`은 `iam_instance_profile = "lecta-web"`, 태그 `Backup = "daily"`, `tags_all`의 세 태그, `user_data_replace_on_change = false`(상태에만 저장)만 바뀐다. 역할 연결과 태그는 재부팅 없이 바뀐다.

```bash
terraform apply
curl -fsS https://<도메인>/api/health          # 200
aws ec2 describe-instances --instance-ids i-019341bc049beddda \
  --query 'Reservations[0].Instances[0].State.Name'   # "running"
```

apply 후 `terraform plan`을 한 번 더 하면 `No changes.`가 나와야 한다.

## 2단계: 백업

### 2-1. 서버 역할 확인 (SSM 등록)

백업 버킷, 스냅샷 정책, 서버 역할은 1단계 apply에서 만들어졌다. 여기서는 서버가 새 역할로 SSM에 붙었는지 확인한다. 보통 apply 후 몇 분 안에 나타난다.

```bash
aws ssm describe-instance-information \
  --query 'InstanceInformationList[].[InstanceId,PingStatus]' --output text
# i-019341bc049beddda	Online
```

10분이 지나도 안 보이면 SSH로 들어가 에이전트를 다시 시작한다.

```bash
sudo snap restart amazon-ssm-agent
```

등록되면 SSH 없이 셸이 열리는지 확인한다.

```bash
aws ssm start-session --target i-019341bc049beddda
sudo -iu ubuntu      # 세션은 ssm-user로 열린다
```

### 2-2. 매일 DB 덤프 (cron)

`deploy/backup-db.sh`가 main에 머지된 뒤 진행한다. 서버는 main을 받아 그 스크립트를 실행한다.

```bash
aws ssm start-session --target i-019341bc049beddda
sudo -iu ubuntu
cd ~/LT_THEGLEANERS && git pull --ff-only

timedatectl | grep 'Time zone'        # UTC면 아래 cron 식을 그대로 쓴다
sudo snap install aws-cli --classic
aws sts get-caller-identity           # Arn에 assumed-role/lecta-web 이 보이면 서버 역할로 동작 중

crontab -l                            # 예전 로컬 백업 줄(~/backups 로 gzip)이 있으면 아래에서 함께 지운다
crontab -e
# 추가할 줄 (UTC 19:00 = KST 04:00)
# 0 19 * * * $HOME/LT_THEGLEANERS/deploy/backup-db.sh >> $HOME/backup-db.log 2>&1

deploy/backup-db.sh                   # 한 번 수동 실행
# backup-db: uploaded postgres/lecta-2026-12-17.dump (NNNNN bytes)
```

서버 역할은 업로드만 할 수 있어서 서버에서는 버킷 목록을 볼 수 없다. 확인은 로컬에서 한다.

```bash
aws s3 ls s3://lecta-backups-478715310167/postgres/
```

### 2-3. 복구 훈련 (2단계 완료 조건)

**덤프 복구.** 로컬 개발용 DB를 건드리지 않도록 새 DB(`lecta_restore`)에 넣는다.

```bash
D=lecta-$(TZ=Asia/Seoul date +%F).dump
aws s3 cp s3://lecta-backups-478715310167/postgres/$D /tmp/$D
npm run db:up
docker compose exec -T postgres createdb -U lecta lecta_restore
docker compose exec -T postgres pg_restore -U lecta -d lecta_restore --no-owner < /tmp/$D
docker compose exec -T postgres psql -U lecta -d lecta_restore -tAc "select count(*) from works"
```

운영 행 수와 비교한다(SSM 세션 안, ubuntu 사용자). 덤프 뒤에 refresh가 돌았으면 조금 다를 수 있다.

```bash
cd ~/LT_THEGLEANERS && docker compose -f docker-compose.prod.yml --env-file .env.production \
  exec -T postgres psql -U lecta -d lecta -tAc "select count(*) from works"
```

끝나면 `docker compose exec -T postgres dropdb -U lecta lecta_restore`와 `rm /tmp/$D`로 정리한다.

**스냅샷 복구.** 1단계 apply 다음 날 04:00(KST) 뒤에 한다. 임시 인스턴스와 볼륨은 1시간 안에 지우며 비용은 0.1 USD 미만이다.

```bash
SNAP=$(aws ec2 describe-snapshots --owner-ids self \
  --filters Name=tag-key,Values=aws:dlm:lifecycle-policy-id \
  --query 'sort_by(Snapshots,&StartTime)[-1].SnapshotId' --output text)
echo $SNAP                            # snap-... 가 나와야 한다. None이면 아직 스냅샷이 없다

AMI=$(aws ssm get-parameter \
  --name /aws/service/canonical/ubuntu/server/24.04/stable/current/arm64/hvm/ebs-gp3/ami-id \
  --query Parameter.Value --output text)
IID=$(aws ec2 run-instances --image-id $AMI --instance-type t4g.nano \
  --subnet-id subnet-015fa0b3d7e1f4580 --iam-instance-profile Name=lecta-web \
  --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=lecta-restore-drill}]' \
  --query 'Instances[0].InstanceId' --output text)
VOL=$(aws ec2 create-volume --snapshot-id $SNAP --availability-zone ap-northeast-2b --volume-type gp3 \
  --tag-specifications 'ResourceType=volume,Tags=[{Key=Name,Value=lecta-restore-drill}]' \
  --query VolumeId --output text)
aws ec2 wait instance-running --instance-ids $IID
aws ec2 wait volume-available --volume-ids $VOL
aws ec2 attach-volume --volume-id $VOL --instance-id $IID --device /dev/sdf
aws ssm start-session --target $IID   # 등록까지 몇 분 걸릴 수 있다
```

세션 안에서:

```bash
lsblk                                  # 20G 디스크의 첫 파티션 (보통 nvme1n1p1)
sudo mount -o ro /dev/nvme1n1p1 /mnt
sudo ls -la /mnt/home/ubuntu/LT_THEGLEANERS/.env.production
sudo ls /mnt/var/lib/docker/volumes | grep pgdata
sudo umount /mnt
exit
```

두 파일이 보이면 통과다. 바로 정리한다.

```bash
aws ec2 terminate-instances --instance-ids $IID
aws ec2 wait instance-terminated --instance-ids $IID
aws ec2 delete-volume --volume-id $VOL
aws ec2 describe-instances --filters Name=tag:Name,Values=lecta-restore-drill \
  Name=instance-state-name,Values=running,pending --query 'length(Reservations)'   # 0
```

## 3단계: SSH 없는 배포 (OIDC + SSM)

GitHub Actions가 SSH 키 대신 OIDC로 `lecta-github-deploy` 역할을 맡아 SSM Run Command로 배포한다. 역할은 `main` 브랜치에서 돈 워크플로만 맡을 수 있다. 역할 ARN과 인스턴스 ID는 비밀이 아니라서 워크플로 파일에 그대로 적혀 있다. 이 PR은 2단계의 SSM 등록이 확인된 뒤에 머지한다.

1. 로컬에서 apply한다. OIDC 공급자, 역할, 인라인 정책이 추가만 된다.

```bash
cd infra/prod
terraform plan     # 추가만 있고 change, destroy는 0
terraform apply
```

2. 출력된 역할 ARN이 워크플로에 적힌 값과 같은지 확인한다.

```bash
terraform output github_deploy_role_arn
# "arn:aws:iam::478715310167:role/lecta-github-deploy"
```

3. 서버가 SSM에 Online인지 다시 확인한 뒤 이 PR을 머지한다.

```bash
aws ssm describe-instance-information \
  --query 'InstanceInformationList[].[InstanceId,PingStatus]' --output text
# i-019341bc049beddda	Online
```

4. 머지 후 확인한다.

- push로 시작된 `test-and-deploy`가 초록이다.
- Actions 탭에서 `test-and-deploy`를 수동으로 한 번 더 돌려 초록이다. 배포는 모두 두 번 확인한다.
- `refresh-metadata`를 수동으로 한 번 돌려 초록이다.
- CloudWatch Logs `/lecta/ssm`에 `<CommandId>/i-019341bc049beddda/aws-runShellScript/stdout` 스트림이 생기고 배포 출력이 쌓인다.

```bash
aws logs describe-log-streams --log-group-name /lecta/ssm \
  --order-by LastEventTime --descending --max-items 3 --query 'logStreams[].logStreamName'
```

실패하면 이 PR을 revert한다. SSH 배포 워크플로로 돌아가고 SSH 키 시크릿(`DEPLOY_HOST`, `DEPLOY_SSH_KEY`)은 그대로 남아 있다. 22번 포트는 이 단계에서 닫지 않는다.

## 4단계: 22번 닫기

3단계의 확인(SSM 배포 2번, refresh 1번 초록)이 끝난 뒤에 한다. 이후 서버 접속은 hanjoon만 SSM으로 한다. 팀원은 배포와 Actions 로그만 쓴다.

1. 팀에 공지한다. 서버 SSH가 막히고, 서버에서 할 일은 hanjoon에게 요청한다.

2. 22번 규칙 3개를 지운다.

```bash
cd infra/prod
terraform plan     # Plan: 0 to add, 0 to change, 3 to destroy. 대상은 ssh_* 규칙 3개뿐
terraform apply
nc -vz -w 3 <고정 IP> 22                  # 시간 초과
curl -fsS https://<도메인>/api/health      # 200
aws ssm start-session --target i-019341bc049beddda   # 열린다
```

3. 서버 `~/.ssh/authorized_keys`에서 `Lecta-key`만 남긴다(배포용 키와 팀원 키 삭제). SSM 세션에서 `sudo -iu ubuntu` 후:

```bash
ssh-keygen -lf ~/.ssh/authorized_keys        # 지우기 전 목록
cp ~/.ssh/authorized_keys ~/.ssh/authorized_keys.bak-$(date +%F)
```

로컬에서 `Lecta-key` 공개키를 확인하고, 서버 파일을 그 한 줄로 바꾼다.

```bash
aws ec2 describe-key-pairs --key-names Lecta-key --include-public-key \
  --query 'KeyPairs[0].PublicKey' --output text
```

```bash
# 서버에서. 위 출력과 같은 줄만 남긴다
grep -F '<위 출력의 두 번째 필드>' ~/.ssh/authorized_keys.bak-$(date +%F) > ~/.ssh/authorized_keys
ssh-keygen -lf ~/.ssh/authorized_keys        # Lecta-key (RSA) 한 줄
```

4. 레포 소유자가 Actions secrets `DEPLOY_SSH_KEY`, `DEPLOY_HOST`를 지운다. `DEPLOY_DOMAIN`은 헬스체크에 쓰므로 둔다.

5. 다음 push 배포가 초록인지 본다.

### 비상 접속

SSM이 안 되면 콘솔에서 보안 그룹 `launch-wizard-3`에 내 IP/32의 22번을 잠시 열고 `ssh -i ~/.ssh/lecta-key.pem ubuntu@<고정 IP>`로 들어간다. 끝나면 규칙을 지운다(`terraform plan`이 그 규칙을 지우겠다고 나오면 정상). 키 페어 `Lecta-key`는 이 비상구라서 지우지 않는다.

### Terraform 밖에 두는 자원

| 자원 | 이유 |
|---|---|
| IAM 사용자 `hanjoon`, admin 그룹 | Terraform을 실행하는 자격 증명 자체라서. 코드로 관리하면 실수 한 번에 자기 권한을 잃는다 |
| 키 페어 `Lecta-key` | 비상 접속용. 개인 키는 Terraform이 다룰 수 없다 |
| 예산 알림 2개 | 계정 단위 안전장치라 이 서비스와 수명이 다르다 |
| 상태 버킷 | `infra/bootstrap`의 로컬 상태로 관리한다 |
| 도메인 DNS 레코드 | Route 53 호스팅 영역이 없다. 도메인 등록처 DNS에 있다 |
| 기본 VPC, 서브넷 | AWS가 만든 것. 읽기만 한다 |

### 정리 목록 (삭제는 되돌릴 수 없으니 하나씩 대상을 출력해 확인한 뒤 진행)

- [x] 안 쓰는 보안 그룹 4개 삭제: `launch-wizard-1`, `launch-wizard-2`, `ec2-rds-1`, `rds-ec2-1`. `default`는 지울 수 없다. (2026-12-16 완료. `ec2-rds-1`과 `rds-ec2-1`은 3306번 규칙으로 서로를 참조해서 그 규칙 두 개를 먼저 지웠다)

```bash
# 어떤 네트워크 인터페이스도 쓰지 않는지 확인. 빈 목록이어야 한다
aws ec2 describe-network-interfaces --filters Name=group-id,Values=<sg-id> --query 'NetworkInterfaces[].NetworkInterfaceId'
# 다른 보안 그룹 규칙이 참조하는지 확인. 빈 목록이어야 한다
aws ec2 describe-security-group-rules --filters Name=referenced-group-id,Values=<sg-id> --query 'SecurityGroupRules[].GroupId'
aws ec2 delete-security-group --group-id <sg-id>
```

- [x] `github-actions-user`: 액세스 키 비활성화 (2026-12-16 완료. 이 사용자는 `admin` 그룹이었고 키의 마지막 사용은 2026-07-04)
- [ ] `github-actions-user` 사용자 삭제: 2026-12-23 이후, 아래 사용 기록이 비활성화 전 날짜 그대로면 그룹에서 빼고 지운다.

```bash
aws iam list-access-keys --user-name github-actions-user
aws iam update-access-key --user-name github-actions-user --access-key-id <id> --status Inactive
aws iam get-access-key-last-used --access-key-id <id>     # 일주일 뒤 사용 기록 확인
```

- [ ] `hanjoon` MFA 등록(콘솔: IAM, 사용자, hanjoon, 보안 자격 증명, MFA 디바이스 할당).

## 5단계: 헬스체크 알림

Lambda `lecta-healthcheck`가 5분마다 `https://15-165-169-171.sslip.io/api/health`를 부른다. 200이면서 `"status":"ok"`가 아니면 실패로 끝난다. 두 번 연달아 실패하거나 검사가 멈추면 알람 `lecta-site-down`이 SNS 토픽 `lecta-alerts`로 메일을 보내고, 복구되면 한 통 더 보낸다. 설계는 `docs/superpowers/specs/2026-12-16-healthcheck-alert-design.md`.

1. 메일 주소를 넣고 apply한다. `terraform.tfvars`는 git이 무시한다.

```bash
cd infra/prod
cp terraform.tfvars.example terraform.tfvars    # alert_email 값을 바꾼다
terraform plan     # Plan: 11 to add, 0 to change, 0 to destroy.
terraform apply
```

apply 직후 첫 10분은 아직 지표가 없어서 알람이 한 번 ALARM으로 갔다가 OK로 돌아올 수 있다.

2. 메일함의 "AWS Notification - Subscription Confirmation"에서 승인 링크를 누른다.

```bash
aws sns list-subscriptions-by-topic --topic-arn $(terraform output -raw alerts_topic_arn) \
  --query 'Subscriptions[].SubscriptionArn'
# PendingConfirmation 이 아니라 arn:aws:sns:... 가 보이면 끝
```

3. 한 번 직접 실행한다.

```bash
aws lambda invoke --function-name lecta-healthcheck /tmp/hc.json && cat /tmp/hc.json
# {"status":200,"ms":...}
```

4. 30분 뒤 Errors 지표에 0이 찍히는지 본다. 데이터 포인트가 비어 있으면 "데이터 없음 = 경보" 때문에 알람이 계속 울리므로 설계 문서의 대안(Invocations 기준)으로 바꾼다.

```bash
aws cloudwatch get-metric-statistics --namespace AWS/Lambda --metric-name Errors \
  --dimensions Name=FunctionName,Value=lecta-healthcheck --statistics Sum --period 300 \
  --start-time $(date -u -v-30M +%FT%TZ) --end-time $(date -u +%FT%TZ) \
  --query 'Datapoints[].Sum'
# [0.0, 0.0, 0.0, 0.0, 0.0] 처럼 5개 이상, 모두 0.0
```

5. 알림 경로를 시험한다. ALARM 메일이 오고, 5분 안에 다음 평가에서 OK 메일이 온다.

```bash
aws cloudwatch set-alarm-state --alarm-name lecta-site-down --state-value ALARM --state-reason "manual test"
```

**알림이 왔을 때 할 일**

```bash
curl -sS https://15-165-169-171.sslip.io/api/health
aws logs tail /aws/lambda/lecta-healthcheck --since 30m      # 실패 줄의 reason
aws ssm start-session --target i-019341bc049beddda
sudo -iu ubuntu
cd ~/LT_THEGLEANERS && docker compose -f docker-compose.prod.yml --env-file .env.production ps
```

배포나 refresh가 도는 중인지 Actions 탭도 본다.

**잠시 끄기와 없애기.** 계획된 점검 동안 메일을 막으려면 `aws cloudwatch disable-alarm-actions --alarm-names lecta-site-down`, 끝나면 `enable-alarm-actions`. 그 사이 `terraform plan`이 `actions_enabled` 변경을 보여 주는 것은 정상이다. 없앨 때는 이 PR을 revert하고 apply한다.

**Slack으로도 받기.** Amazon Q Developer in chat applications(옛 AWS Chatbot)에서 Slack 워크스페이스를 승인하고, 채널 설정에 토픽 `lecta-alerts`를 연결한다. 메일 구독은 그대로 둬도 된다.

## 6단계: 이벤트 로그 내보내기

`user_events`, `recommendation_events`, `agent_activity`를 매일 S3(`lecta-events-478715310167`)로 내보낸다. 키는 `<테이블>/dt=YYYY-MM-DD/part.ndjson.gz`(한 줄에 행 하나, gzip)이고 날짜는 KST 기준이다. `agent_activity`는 `actor` 칸을 뺀다. 서버 역할에는 이 버킷에 `s3:PutObject`만 준다. 버전 관리를 켜고 이전 버전은 30일 뒤 지우며, 현재 버전은 만료하지 않는다. 분석은 Mac에서 `ch:load-events`로 한다(`docs/clickhouse-lab.md`).

### 6-1. Terraform

`deploy/export-events.sh`가 main에 머지되기 전에 해도 되지만, cron은 머지 뒤에 건다.

```bash
cd infra/prod
terraform plan     # Plan: 5 to add, 1 to change, 0 to destroy.
terraform apply
```

plan에서 확인할 것:

- 새로 생기는 5개는 버킷과 그 설정(버전 관리, 암호화, 퍼블릭 접근 차단, 수명 주기)이다. 바뀌는 1개는 `aws_iam_role_policy.web`이고, 서버 역할 정책에 위 `PutObject` 한 줄만 늘어난다.
- `destroy`와 `must be replaced`가 없다. 있으면 apply하지 않는다.

### 6-2. 서버 cron

`deploy/export-events.sh`가 main에 머지되고 서버가 받은 뒤 진행한다. 2-2와 같은 방식이다.

```bash
aws ssm start-session --target i-019341bc049beddda
sudo -iu ubuntu
cd ~/LT_THEGLEANERS && git pull --ff-only

crontab -e
# 추가할 줄 (UTC 19:10 = KST 04:10)
# 10 19 * * * $HOME/LT_THEGLEANERS/deploy/export-events.sh >> $HOME/export-events.log 2>&1

deploy/export-events.sh               # 한 번 수동 실행 (어제 날짜)
# export-events: user_events dt=2026-12-16 N rows
# export-events: recommendation_events dt=2026-12-16 N rows
# export-events: agent_activity dt=2026-12-16 N rows
```

### 6-3. 지난 데이터 채우기

가장 이른 이벤트의 날짜(KST)를 확인하고, 그날부터 어제까지 하루씩 내보낸다. 같은 날짜를 다시 내보내면 같은 키를 덮어쓰므로 중복이 생기지 않는다.

```bash
cd ~/LT_THEGLEANERS
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres psql -U lecta -d lecta -tAc \
  "select to_char(min(d) at time zone 'Asia/Seoul', 'YYYY-MM-DD') from (
     select min(created_at) d from user_events union all
     select min(created_at) from recommendation_events union all
     select min(created_at) from agent_activity) t"

FROM=<위 출력>
TO=$(TZ=Asia/Seoul date -d yesterday +%F)
for d in $(d=$FROM; while [ "$d" != "$(date -d "$TO + 1 day" +%F)" ]; do echo $d; d=$(date -d "$d + 1 day" +%F); done); do
  deploy/export-events.sh "$d" || break
done
```

### 6-4. 확인

로컬에서 올라간 파일을 본다. 서버 역할은 목록을 볼 수 없다.

```bash
aws s3 ls s3://lecta-events-478715310167/ --recursive | tail
```

### 6-5. Mac에서 분석

```bash
npm run ch:up
AWS_PROFILE=lecta npm run ch:load-events     # .data/lecta-events/ 로 받고 ClickHouse lecta_prod DB에 적재
```

끝에 테이블별 행 수와 `min(created_at)`, `max(created_at)` 표가 나온다. 날짜별 행 수의 합은 운영 Postgres의 전체 행 수와 같아야 한다.

### 6-6. 실패하면

- 서버 로그는 `$HOME/export-events.log`다. 어느 테이블이 실패했는지 `export-events: failed: <테이블>` 줄로 나오고, 스크립트는 나머지 테이블을 계속 올린 뒤 종료 코드 1로 끝난다.
- 같은 날짜를 수동으로 다시 실행한다. 덮어쓰기라서 안전하다.

```bash
cd ~/LT_THEGLEANERS && deploy/export-events.sh 2026-12-16
```

## 7단계: 매일 작업 확인 알림

Lambda `lecta-jobcheck`가 매일 KST 05:00에 서버 cron 두 개의 결과 파일을 확인한다. 하나라도 없으면 SNS 토픽 `lecta-alerts`로 메일을 보내고, 본문에 없는 파일의 `s3://` 주소를 한 줄씩 적는다. 설계는 `docs/superpowers/specs/2026-12-16-jobcheck-alert-design.md`.

- 백업: `s3://lecta-backups-478715310167/postgres/lecta-<KST 오늘>.dump`. 없거나 크기가 0이면 누락이다.
- 이벤트: `s3://lecta-events-478715310167/<테이블>/dt=<KST 어제>/part.ndjson.gz` (`user_events`, `recommendation_events`, `agent_activity`). 빈 날도 작은 gzip이 올라가므로 존재만 본다.

검사기 자체가 실패하면(권한 오류 등) 알람 `lecta-jobcheck-broken`이 같은 토픽으로 메일을 보낸다.

### 7-1. Terraform

```bash
cd infra/prod
terraform plan     # Plan: 7 to add, 1 to change, 0 to destroy.
terraform apply
```

plan에서 확인할 것:

- 새로 생기는 7개는 Lambda, 역할, 역할 정책, 로그 그룹, 재시도 설정, 스케줄, 알람이다.
- 바뀌는 1개는 `aws_iam_role_policy.scheduler`다. 스케줄러 역할이 `lecta-jobcheck`도 호출할 수 있도록 `lambda:InvokeFunction` 대상이 한 줄 늘어난다.
- `destroy`와 `must be replaced`가 없다. 있으면 apply하지 않는다.

### 7-2. 시험

```bash
aws lambda invoke --function-name lecta-jobcheck /tmp/jc.json && cat /tmp/jc.json
# {"ok":true}
```

오늘 KST 04:00 백업과 04:10 내보내기가 이미 돈 뒤라면 `ok`가 `true`다. 그 전에 돌리면 오늘 백업이 아직 없어서 `{"ok":false,"missing":[...]}`와 함께 메일이 온다. 정상이다.

### 7-3. 알림이 왔을 때 할 일

메일 본문의 `s3://` 주소로 어느 작업이 빠졌는지 안다. 서버 로그 두 개를 SSM으로 본다.

```bash
aws ssm start-session --target i-019341bc049beddda
sudo -iu ubuntu
tail -50 $HOME/backup-db.log
tail -50 $HOME/export-events.log
```

원인을 고친 뒤 해당 날짜로 다시 실행한다. 두 스크립트 모두 다시 실행해도 안전하다(같은 키를 덮어쓴다).

```bash
cd ~/LT_THEGLEANERS
deploy/backup-db.sh                    # 오늘 백업
deploy/export-events.sh 2026-12-16     # 어제 이벤트. 날짜는 메일의 dt= 값
```

## 8단계: `.env.production`을 Parameter Store로

서버 디스크에 손으로 만들던 `.env.production`을 Parameter Store(`/lecta/prod/<변수 이름>`)에서 만든다. 배포 때마다 `deploy/render-env.sh`가 파일을 다시 쓴다. 비밀값은 SecureString(AWS 관리형 키 `aws/ssm`, 추가 비용 없음), 나머지는 String이다.

### 8-1. 값 바꾸기

비밀값은 대화나 셸 히스토리에 남지 않게 `read -s`로 받는다. 파일은 다음 배포 때 바뀐다.

```bash
export AWS_PROFILE=lecta AWS_REGION=ap-northeast-2
read -rs "V?KAKAO_CLIENT_SECRET 값: "; echo
aws ssm put-parameter --name /lecta/prod/KAKAO_CLIENT_SECRET --type SecureString --overwrite --value "$V"; unset V
```

- 새 변수를 추가할 때도 같은 명령(`--overwrite` 없이)이다. 이름이 곧 변수 이름이다.
- Parameter Store는 빈 값을 저장하지 못한다. 비워 둘 변수(`LECTA_ADMIN_USER_IDS`)는 파라미터를 만들지 않는다. 앱은 없는 것과 빈 것을 같게 읽는다.
- 값에 줄바꿈이나 탭이 있으면 `render-env.sh`가 거부한다.
- `DOMAIN`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `POSTGRES_PASSWORD` 중 하나라도 없으면 배포가 멈추고 기존 파일은 그대로다.
- `POSTGRES_PASSWORD`는 이미 초기화된 DB의 비밀번호와 같아야 한다. 값만 바꾸면 DB에 접속하지 못한다.

### 8-2. 지금 파일과 파라미터가 같은지 보기

서버에서 실행한다. 아무것도 바꾸지 않고, 다른 변수는 이름만 보여 준다.

```bash
cd ~/LT_THEGLEANERS && deploy/render-env.sh --check
```

내용이 바뀐 배포에서는 이전 파일이 `.env.production.bak`으로 남는다(`.env.*`는 git이 무시한다). 문제가 생기면 그 파일을 `.env.production`으로 되돌리고, 원인을 고친 뒤 다시 배포한다.
