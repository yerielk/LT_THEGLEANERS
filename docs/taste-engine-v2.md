# Taste engine v2

추천 엔진 v2는 세 가지를 더한다. Wikidata에 적힌 원작·각색 관계(계보), 사람들이 작품에 남긴 이유 문장 사이의 유사도, 노출과 추가 로그에서 맞춘 점수 가중치다. 모두 일일 작업이 미리 계산해 테이블에 넣어 두고, 요청 경로(`recommend()`, 웹 API, MCP)는 테이블만 읽는다. 요청 경로는 임베딩 모델을 불러오지 않는다.

## 테이블

- `work_links`: 작품 사이의 관계. `from_work_id`가 `to_work_id`의 각색이면 `BASED_ON`, 음반이 영상물의 사운드트랙이면 `SOUNDTRACK_OF`다. `source`, `source_property`(Wikidata 속성 번호), `confidence`를 함께 담는다. `links:wikidata`는 `source = 'WIKIDATA'` 행만 고치고 다른 출처는 건드리지 않는다.
- `works.wikidata_id`, `works.wikidata_matched_by`: 작품에 맞춘 Wikidata 항목과 맞춘 방법(외부 id 또는 제목)이다.
- `reason_embeddings`: 이유 문장 하나(전시 항목의 노트)당 벡터 하나. 모델 이름과 텍스트 해시(`text_hash`)를 담아서, 글이 바뀌지 않았으면 다시 계산하지 않는다.
- `work_reason_vectors`: 작품별로 그 작품에 달린 문장 벡터의 평균(정규화)이다. 엔진은 이 테이블(과 센터링용 `reason_embeddings`의 평균)만 읽는다.
- `recommendation_models`: 학습한 가중치(`S W C R D N`), 버전 문자열, `active`. 활성 행은 하나만 둘 수 있다(부분 유니크 인덱스). 활성 행이 없으면 기준 모델 `coldstart-v2`와 기본 가중치를 쓴다.

## 스크립트

### `npm run links:wikidata`

작품을 Wikidata 항목에 맞추고(TMDB, ISBN, MusicBrainz 같은 외부 id를 먼저 보고, 없으면 제목과 연도로 후보를 찾는다) 원작(P144), 파생작(P4969), 사운드트랙(P406) 관계를 `work_links`에 쓴다. 후보의 `instanceOf`가 작품의 매체와 맞지 않으면(소설 "Normal People"과 시리즈) 버린다. 끝에 맞춘 작품 수와 `work_links`의 추가, 갱신, 삭제 수를 출력한다. 초당 1회 이하로 요청한다.

### `npm run reasons:embed`

공개 전시와 에디토리얼 전시의 노트를 모아 아직 임베딩하지 않았거나 글이 바뀐 것만 임베딩하고, 더는 모이지 않는 행을 지운 뒤 `work_reason_vectors`를 다시 만든다. 출력은 `reasons:embed: model <이름>, embedded N, kept N, removed N, N works with a vector`다. 임베더가 없으면(`LECTA_EMBEDDING_LOCAL=1` 또는 `LECTA_EMBEDDING_URL`이 없으면) 안내 한 줄만 찍고 정상 종료한다. 공백뿐인 노트는 건너뛰고, 1,000자를 넘는 노트는 1,000자로 자른다. 로컬 모델은 기본 `Xenova/multilingual-e5-small`(384차원, q8)이고 첫 실행에 약 145 MB를 `LECTA_MODEL_CACHE`로 받는다. 로컬 1,032작품 기준 첫 실행이 내려받기 포함 약 1분이다. 모델을 바꾸면(`LECTA_EMBEDDING_MODEL`) 새 모델 이름으로 전부 다시 임베딩하고, 읽기 쪽은 그 변수에 적힌 모델의 행을 우선 쓴다(없으면 행이 가장 많은 모델).

모델 선택 근거(2026-12-19, 편집 노트 131문장으로 실측): `paraphrase-multilingual-MiniLM-L12-v2`는 몇 개의 허브 문장("제주 오일장의 사람들")이 무관한 문장과도 0.9 이상으로 붙었다. `multilingual-e5-small`은 원시 코사인이 0.85 근처에 몰려 있지만, 저장된 모든 문장 벡터의 평균을 빼고(센터링) 다시 정규화하면 "기억하는 한 사라지지 않는다 / 기억은 믿을 만한 증인이 아니다", "회사의 나와 집의 나를 수술로 나눈다 / 퇴근하면 회사를 잊는 수술"처럼 뜻이 닿는 쌍이 위로 올라왔다. 센터링은 읽기 쪽(`reason-vectors.ts`)에서 하므로 저장된 벡터는 원시값이다.

### `npm run weights:fit`

`recommendation_events`에서 노출(`EXPOSED`)마다 샘플을 만들고, 24시간 안에 같은 사용자, 전시, 후보로 `ADDED`가 있으면 양성으로 본다. 표준화한 로지스틱 회귀를 맞추고 음수 계수는 0으로 둔 뒤 합이 1이 되게 정규화한다. 그 결과를 기본 가중치와 섞어서(`--shrink`, 기본 0.5가 학습 쪽 비중) 어떤 항목도 0이 되지 않게 한다. 출력은 샘플 수와 양성 수, 표준화 계수, 가중치, 상수 기준선 대비 로그 손실과 AUC다.

- 옵션: `--export-dir <dir>`(S3에서 받은 내보내기를 읽는다. 기본은 DB), `--since YYYY-MM-DD`, `--version <v>`(기본 `learned-v2-YYYYMMDD`, KST), `--min-positives <n>`(기본 30), `--shrink <0-1>`(학습 가중치의 비중, 기본 0.5), `--activate`.
- `--activate`는 양성 수가 `--min-positives` 이상일 때만 모델을 켠다. 모자라면 모델은 저장하되 `not activated: N positives < M`을 찍고 켜지 않는다. 처음에는 `--activate` 없이 돌려서 로그 손실이 기준선보다 낮은지, 가중치가 말이 되는지 보고 나서 켠다.
- 끄려면 `update recommendation_models set active = false where active;`를 실행한다. 엔진은 60초 안에(프로세스 캐시) 기준 모델로 돌아간다.

## 엔진이 점수를 매기는 방법

```
score = wS*S + wW*W + wC*C + wR*R + wD*D + wN*N   (값이 없는 항목의 가중치는 빼고 다시 정규화)
```

`S` 맥락, `W` 이유 단어, `C` 주제, `R` 이유 문장 유사도, `D` 다양성, `N` 확장이다. 기본 가중치는 `S .30, W .20, C .15, R .20, D .075, N .075`다. `null`인 항목은 0점이 아니라 빠진 것으로 보고 나머지 가중치로 다시 정규화한다. 같은 DB와 입력이면 결과와 순서가 같고, 동점은 작품 id로 정한다.

`R`은 시드 작품에 남은 문장과 후보 작품에 남은 문장 가운데 가장 가까운 한 쌍의 센터링한 코사인이다. 0.33 아래는 0, 0.5에서 1이 되도록 늘린다(편집 노트 131문장 기준으로 작품 쌍의 약 0.5%가 0.33을 넘고, 가장 가까운 쌍이 0.48 근처다). 시드나 후보에 문장이 없으면 `null`이다. 점수가 0보다 크면 반드시 그 두 문장이 `why_echo` 이유로 인용되고, 0이면 인용하지 않는다. 점수가 곧 인용이다. 응답의 `scoreBreakdown.reason`이 `R`이다.

시드와 Wikidata로 이어진 후보(원작, 각색, 파생작, 사운드트랙, 음악이 흐르는 작품)는 위 점수에 `0.3 × 연결 신뢰도`를 더하고(최대 1), `scoreBreakdown.lineage`에 신뢰도가 들어간다. 그래서 책 한 권을 시드로 시리즈를 청하면 그 각색 시리즈가 맨 위에 온다. 제목이 같은 다른 매체의 작품은 예전처럼 빼되, Wikidata 연결이 있으면 넣는다.

맥락, 이유 단어, 주제, 이유 문장이 모두 0이거나 없고 계보 연결도 없는 후보는, 신호가 있는 후보가 `limit`개 이상이면 뺀다. 모자라면 전부 겨루고 `fallbackUsed`가 `true`가 된다.

응답의 `modelVersion`(같은 값의 `algorithmVersion`은 옛 클라이언트용)은 점수에 쓴 모델 버전이다. 기준은 `coldstart-v2`, 학습한 모델은 `learned-v2-YYYYMMDD`다. 이 값이 `EXPOSED` 이벤트에 기록되고, 추천 패널이 `CLICKED`(작품 링크의 `mv`)와 `ADDED`(`modelVersion`)에 실어 보낸다.

### `why_echo`와 `lineage`

- `why_echo` 이유는 `R`을 만든 두 문장을 따옴표로 인용한다. 누가 썼는지("편집팀이", "다른 큐레이터가")를 앞에 붙여서, 읽는 사람이 자기 메모로 오해하지 않게 한다. 사용자의 비공개 메모는 임베딩하지 않으므로 인용되는 문장은 늘 편집 노트이거나 다른 사람의 공개 전시 노트다. `evidenceWorkId`는 시드 작품이다. 계보 이유 다음, 다른 이유보다 앞에 오고, 근거가 있는 이유로 센다.
- `lineage` 이유는 후보가 시드와 Wikidata로 이어졌다는 한 줄(`「Pachinko」(책)을 각색한 시리즈`)이고 이유 목록의 맨 앞에 온다.
- 응답의 `lineage`는 시드 작품과 Wikidata로 이어진 작품의 목록(최대 6개)이다. 각 항목에 종류(`original` 원작, `adaptation` 다른 매체의 각색, `derivative` 같은 매체의 파생작인 스핀오프·프리퀄·리메이크, `soundtrack`, `scored_work` 그 음악이 흐르는 작품, `sibling_adaptation` 같은 원작의 다른 각색), 관계 라벨, 어느 시드를 거쳤는지(`viaWorkId`), 신뢰도, 한 줄 설명(`text`)이 있다. 추천 패널의 "계보"와 작품 페이지의 Lineage 줄, MCP의 `get_work_lineage`로 보인다. 문장은 시드를 주어로 두고 대상 작품의 매체로 끝나서(`「Pachinko」(시리즈)의 원작 책`) 어느 쪽이 어느 쪽인지 읽힌다.
- 조사(와/과, 을/를, 이/가, 은/는)는 `src/lib/korean.ts`의 `josa()`가 앞말의 받침으로 고른다. 한글은 받침, 숫자는 읽는 소리, 로마자는 마지막 글자(m, n, l, ng는 받침)로 정하고, 따옴표와 괄호는 건너뛴다.

## 개인정보 규칙

- 임베딩하거나 인용하는 글은 `PUBLIC` 전시의 노트와 에디토리얼 전시의 노트뿐이다. `DRAFT`, `PRIVATE`, `UNLISTED`는 쓰지 않는다.
- TMDB와 카카오의 줄거리는 어떤 임베딩이나 외부 모델에도 보내지 않는다.
- Wikidata에는 제목, 연도, 창작자, 외부 id만 보낸다. 사용자 정보는 보내지 않는다.

## 한계

- 한국 작품은 Wikidata에 항목이 없거나 한국어 라벨만 있는 경우가 많아서 계보가 비는 작품이 많다. 외부 id로 맞춘 것이 제목으로 맞춘 것보다 믿을 만하다.
- 추천 패널은 `DISMISSED`를 기록하지 않는다. 학습은 노출과 추가만 쓰므로 싫다는 신호는 들어가지 않는다.
- 가중치는 표준화 계수를 쓴 휴리스틱이다. 특성 사이의 상관과 노출 위치의 편향을 보정하지 않는다. 양성이 적으면 불안정하므로 `--min-positives`를 낮추지 않는다.
- 이유 문장 유사도는 노트가 달린 작품에서만 작동한다. 벡터가 있는 작품이 적은 동안에는 `R`이 대부분 `null`이다.
