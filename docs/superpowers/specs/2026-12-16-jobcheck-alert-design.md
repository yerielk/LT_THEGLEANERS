# 매일 작업 확인 알림 설계

## 의도

서버 cron 두 개가 매일 돈다. `deploy/backup-db.sh`(KST 04:00)는 DB 덤프를, `deploy/export-events.sh`(KST 04:10)는 이벤트 로그를 S3에 올린다. 둘 다 실패해도 알려 주는 곳이 없어서, 며칠 지나 복구가 필요할 때 처음 알게 된다. 매일 KST 05:00에 파일이 실제로 올라갔는지 보고, 없으면 기존 SNS 토픽 `lecta-alerts`로 메일을 보낸다.

## 확인하는 것

| 대상 | 키 | 조건 |
| --- | --- | --- |
| 백업 | `s3://lecta-backups-478715310167/postgres/lecta-<KST 오늘>.dump` | 존재하고 크기가 0이 아님 |
| 이벤트 | `s3://lecta-events-478715310167/<테이블>/dt=<KST 어제>/part.ndjson.gz` (`user_events`, `recommendation_events`, `agent_activity`) | 존재만 함. 빈 날도 작은 빈 gzip이 올라가므로 크기 0 검사는 하지 않는다 |

존재 여부는 `ListObjectsV2`(Prefix가 정확한 키, MaxKeys 1)로 본다. 권한이 `s3:ListBucket`뿐이면 없는 키에 `HeadObject`가 403을 돌려줘서 권한 오류와 구분되지 않기 때문이다.

## 왜 실패로 끝내지 않고 SNS로 보내는가

누락 파일 목록과 해야 할 일을 메일 본문에 담고 싶다. Lambda를 실패시키면 CloudWatch 알람 문구만 가서 어떤 파일이 없는지 알 수 없다. 그래서 파일이 없으면 Lambda가 직접 SNS에 publish하고 정상 종료한다.

## 검사기 자체가 고장 났을 때

AWS 호출 오류(권한, 네트워크 등)는 삼키지 않고 던진다. 알람 `lecta-jobcheck-broken`이 Lambda `Errors`의 하루 합(period 86400)이 1 이상이면 같은 토픽으로 메일을 보낸다. 하루에 한 번만 도는 함수라 데이터 없음은 정상으로 본다(`notBreaching`). 재시도는 끈다(`maximum_retry_attempts = 0`).

## 비용

Lambda 하루 1회, 로그 14일 보관, 알람 1개. 월 1달러 미만이고 사실상 0이다.

## 하지 않는 것

- 파일 내용 검사(덤프가 복원되는지, 행 수가 맞는지).
- DLM 스냅샷 확인.
- 서버 cron 자체의 실행 여부 확인. 결과 파일만 본다.
