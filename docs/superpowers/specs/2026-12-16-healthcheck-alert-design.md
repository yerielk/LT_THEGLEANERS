# 헬스체크 알림 설계 (짧은 설계)

2026-12-16. 인프라 고도화 6번. 1차 작업(`2026-12-16-aws-terraform-infra-design.md`)에서 "다음 단계 후보"로 남긴 헬스체크를 만든다.

## 의도

서버나 앱이 죽으면 팀원이나 사용자보다 hanjoon이 먼저 메일로 안다. 비용은 지금 수준을 유지한다(월 1 USD 이하).

## 현재 상태 (2026-12-16 실측)

- 도메인 `15-165-169-171.sslip.io`(서버 `.env.production`의 `DOMAIN`, GitHub secret `DEPLOY_DOMAIN`과 같은 값). DNS는 외부 서비스 sslip.io가 푼다.
- `GET /api/health`는 정상이면 200과 `{"status":"ok","db":true,...}`, DB 연결이 끊기면 503과 `{"status":"degraded","db":false}`를 돌려준다(`src/app/api/health/route.ts`). 실측 200, 0.24초.
- 80번은 308 리디렉션만 준다. 앱까지 보려면 HTTPS로 검사해야 한다.
- 배포(`deploy/remote-deploy.sh`의 `dc up -d --build`)가 컨테이너를 다시 만들 때 잠깐 끊긴다.
- 계정에 SNS 토픽, CloudWatch 알람, Route 53 헬스체크, Lambda가 하나도 없다(서울, us-east-1 확인).

## 목표, 비목표, 반목표

**목표**
- 사이트가 10-15분 넘게 응답하지 않거나 DB가 끊기면 메일 한 통, 복구되면 메일 한 통.
- 감시 장치 자체가 멈춰도 메일이 온다.
- Terraform(`infra/prod`)으로 관리하고, 메일 주소는 레포에 올리지 않는다.

**비목표** (나중 후보)
- 백업 덤프가 S3에 올라왔는지 검사, 디스크 사용량, 응답 시간 알림, EC2 상태 검사 알람, Slack 알림.
- 서울 리전 밖에서 검사.

**반목표 (이렇게 되면 실패다)**
- 배포할 때마다 알림 메일이 온다.
- 월 비용이 눈에 띄게 오른다.
- 메일 주소가 레포에 커밋된다.

## 방법 비교

| | A. Route 53 헬스체크 | B. Lambda 5분 ping (선택) |
|---|---|---|
| 동작 | 전 세계 검사 지점이 30초마다 HTTPS 요청, us-east-1 알람에서 SNS | EventBridge Scheduler가 5분마다 서울 Lambda 실행, 실패하면 Lambda 오류로 기록, 알람에서 SNS |
| 월 비용 | 1-2.75 USD (HTTPS 옵션 1 USD, EIP가 AWS 엔드포인트로 분류되는지 미확인) | 0 (상시 무료 한도 안) |
| 장점 | 코드 없음, 리전 밖에서 검사 | 예산 안, 같은 함수에 다른 검사를 붙이기 쉬움 |
| 단점 | 예산 초과, us-east-1 provider alias 필요 | 코드 30줄 안팎 유지, 감지 5-15분, 같은 리전에서 검사 |

GitHub Actions cron은 뺐다. 예약 실행이 자주 밀리고 실패 메일 수신자를 정할 수 없다.

**결정: B** (사용자 선택, 2026-12-16). 비용 원칙에 맞는 유일한 안이다.

## 설계

```
EventBridge Scheduler (rate 5 minutes)
  └─ Lambda lecta-healthcheck ── GET https://<도메인>/api/health (10초 제한)
        정상: 200 이고 body.status == "ok" → 로그 한 줄, 정상 종료
        그 외: 원인(상태 코드, 시간 초과, 연결 오류)을 담아 throw
  CloudWatch 알람 lecta-site-down
        AWS/Lambda Errors (FunctionName=lecta-healthcheck), Sum, 300초, 2회 중 2회 >= 1
        데이터 없음 = 경보 (감시 장치가 멈춘 것)
        ALARM, OK 둘 다 → SNS lecta-alerts → 메일
```

- **Lambda** `lecta-healthcheck`: `nodejs24.x`, arm64, 128MB, 제한 시간 30초. 의존성 없이 내장 `fetch`만 쓴다. 검사할 URL은 환경 변수 `HEALTH_URL`. 실행 역할은 자기 로그 그룹에 쓰는 권한만 가진다. 로그 그룹 `/aws/lambda/lecta-healthcheck`는 Terraform이 만들고 14일 보관한다.
- **비동기 재시도 0회**: Scheduler는 Lambda를 비동기로 부르고, Lambda는 실패한 비동기 호출을 기본 2번 다시 시도한다. 재시도가 오류 수를 부풀리지 않도록 `maximum_retry_attempts = 0`.
- **알람 기준**: 5분 구간 두 개가 연달아 실패해야 울린다. 배포 중 한 번 끊긴 것은 알리지 않는다. 감지까지 걸리는 시간은 5-15분.
- **데이터 없음 = 경보**: 스케줄이나 함수가 멈추면 Errors 지표가 비고, 그것도 알린다. (Lambda가 성공한 호출에도 Errors를 0으로 기록하는지는 apply 후 지표로 확인한다. 기록하지 않으면 Invocations 기준으로 바꾼다.)
- **SNS** `lecta-alerts`: 범용 이름이라 나중에 백업 알림도 같은 토픽을 쓴다. 저장 시 암호화는 하지 않는다. AWS 관리형 키(`alias/aws/sns`)로 암호화하면 CloudWatch 알람이 게시하지 못하고, 고객 관리형 키는 월 1 USD다. 알림 내용(알람 이름, 상태)은 민감하지 않다.
- **메일 구독**: Terraform 변수 `alert_email`. 값은 gitignore된 `infra/prod/terraform.tfvars`에 넣는다(`*.tfvars`는 이미 `.gitignore`에 있다). 예시 파일 `terraform.tfvars.example`만 커밋한다. apply 뒤 hanjoon이 메일의 승인 링크를 눌러야 구독이 살아난다.
- **이름 규칙**: em dash를 쓰지 않는다. 알람 설명에 확인 순서(런북 위치)를 적는다.

## 검증

- 단위 테스트(vitest, `tests/`): 200+ok는 정상, 503, 200이지만 status가 ok가 아님, 시간 초과, 연결 오류는 각각 원인이 담긴 오류.
- apply 후: `aws lambda invoke`로 한 번 실행해 로그에 정상 한 줄, Errors 지표에 0이 찍히는지 확인.
- 알림 경로: `aws cloudwatch set-alarm-state --state-value ALARM`으로 메일 도착 확인. 다음 평가에서 OK로 돌아오며 복구 메일도 온다.
- 하루 뒤 배포와 refresh가 돈 뒤에도 알림 메일이 오지 않았는지 확인.

## 비용

월 약 0 USD. Lambda 월 8,640회(무료 100만), Scheduler 8,640회(무료 1,400만), 알람 1개(무료 10개), SNS 메일 몇 통(무료 1,000통), 로그 수십 KB.

## 바뀌는 것

- `infra/prod`: 새 파일 `healthcheck.tf`, `variables.tf`, `terraform.tfvars.example`, Lambda 코드 폴더. `versions.tf`에 `hashicorp/archive` provider 추가, `.terraform.lock.hcl` 갱신.
- `tests/`: Lambda 검사 로직 테스트.
- `infra/README.md`: 5단계(헬스체크 알림) 추가. apply, 메일 승인, 확인, 알림이 왔을 때 할 일.
- plan은 추가만 있고 change, destroy는 0이어야 한다.

## 되돌리기

PR을 revert하고 `terraform apply`하면 추가한 자원이 모두 지워진다. 서버와 앱은 건드리지 않는다.

## 빌더에게 맡기는 것

- Lambda 코드를 vitest와 `tsc --noEmit`(`allowJs: false`) 양쪽에 맞게 두는 방법(예: `.mjs`와 타입 선언, 또는 검사 로직 분리).
- 알람 설명 문구, 로그 형식.
