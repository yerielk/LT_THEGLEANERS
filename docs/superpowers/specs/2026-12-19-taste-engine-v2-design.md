# 취향 엔진 v2 설계: 계보, 이유 임베딩, 학습된 가중치

2026-12-19. 추천·데이터 고도화. 사용자(배한준)가 후보 다섯 가운데 1(계보), 2(이유 임베딩), 4(가중치 학습)를 골랐다. UI는 범위 밖이고, 패널에 결과가 보이는 최소 노출만 한다.

## 의도

Lecta가 경쟁 서비스(Letterboxd, 왓챠피디아, Likewise)에 없는 추천 근거를 데이터로 갖는다. 세 가지가 서로 받친다.

1. **계보(lineage):** 원작 소설, 각색 영화·시리즈, 사운드트랙 앨범, 무대판을 Wikidata(CC0) 간선으로 잇고, 전시실의 작품에서 매체를 건너 "따라갈 수 있는 길"을 보여 준다.
2. **이유 임베딩:** 사람이 쓴 "왜 좋았는지"(큐레이터 노트, 편집 큐레이션의 한 줄 이유)를 벡터로 바꿔, 120개 태그 어휘 밖의 문장도 추천 근거가 되게 한다. 추천마다 실제 문장을 인용한다.
3. **학습된 가중치:** 노출 대비 추가 로그로 점수 가중치를 오프라인에서 맞추고, 버전을 기록해 1·2의 효과를 잴 수 있게 한다.

## 현재 상태 (origin/main ec29944)

- `coldstart-v1` 하나가 웹 `/api/recommendations`와 MCP `recommend_for_exhibition`, `find_related_works`를 받친다. 점수는 `0.35 S + 0.25 W + 0.20 C + 0.10 D + 0.10 N`, 빠진 피처는 가중치를 재정규화한다. 학습 없음.
- 사용자가 쓴 이유는 `tags.ts` 동의어에 걸릴 때만 점수에 들어간다.
- 같은 제목의 다른 매체(각색)는 시드의 중복으로 보고 후보에서 뺀다(`seedTitles`).
- `recommendation_events`는 `EXPOSED`, `ADDED`만 기록하고 `ADDED`의 `model_version`은 `"coldstart-v1"`로 하드코딩돼 있다(`exhibitions.ts`). `CLICKED`, `DISMISSED`는 enum만 있다.
- `works.externalId`: TMDB `movie:<id>`/`tv:<id>`, 카카오 책 ISBN-13, MusicBrainz release-group/recording MBID. `EXTERNAL_SOURCES`에 `WIKIDATA`가 이미 선언돼 있고(CC0, PERMANENT) 쓰는 코드는 없다.
- 로컬 시드 132편 안에 계보 쌍이 있다: Normal People(책·시리즈), Pachinko(책·시리즈). 한쪽만 있는 것: Little Women(영화), Never Let Me Go·Norwegian Wood·Harry Potter(책), Station Eleven(시리즈), Burning·Drive My Car(무라카미 단편 원작).
- 편집 큐레이션 30개, 작품 140건에 한 줄 `reason`과 긴 `note`가 있다(`curation-manifest.json`). 시드 시 `exhibition_items.curator_note`에 `reason`이 들어간다.
- 운영 서버는 t4g.small(ARM64, 메모리 1.8GB, 여유 약 740MB). 일일 작업은 `deploy/remote-refresh.sh`가 03:00 KST에 `mcp` 이미지로 `docker compose run --rm` 한다.
- 라이선스: TMDB·카카오 줄거리는 AI 입력 금지. 임베딩 대상은 사용자·팀이 쓴 글로 한정한다.

## 목표, 비목표, 반목표

**목표**
- 추천 응답에 `lineage` 목록이 붙는다: 시드 작품의 원작·각색·사운드트랙·형제 각색(같은 원작의 다른 각색)을 관계 문장과 함께.
- 점수에 이유 유사도 `R`이 들어가고, 상위 추천에는 가장 닮은 실제 문장 한 쌍이 `why_echo` 근거로 붙는다.
- 가중치는 DB의 활성 모델에서 읽고, 없으면 기본값. `EXPOSED`, `CLICKED`, `ADDED` 모두 실제 모델 버전을 기록한다.
- 오프라인 스크립트가 로그로 가중치를 맞추고 지표(log-loss, AUC, 표본 수)를 남긴다. 표본이 모자라면 활성화하지 않는다.
- 웹·MCP 요청 경로는 임베딩 모델을 절대 로드하지 않는다. 저장된 벡터만 읽는다.
- 추천은 여전히 결정적이다(같은 DB, 같은 입력이면 같은 결과).

**비목표**
- 실시간 임베딩(요청 시 자유 문장 임베딩), pgvector, 벡터 인덱스
- Wikidata에 없는 한국 창작 뮤지컬·연극의 작품 단위 매칭
- DISMISSED 기록 UI, A/B 배정
- 화면 디자인. 패널에 계보 묶음과 인용 문장이 보이는 정도만

**반목표**
- 비공개(DRAFT, PRIVATE) 전시의 노트 문장이 다른 사람의 추천 근거로 인용된다.
- TMDB·카카오에서 온 줄거리가 임베딩이나 Wikidata 이외의 외부 모델 입력으로 들어간다.
- 웹 컨테이너 메모리가 늘거나 요청이 눈에 띄게 느려진다.
- 일일 작업 실패가 배포나 서비스에 영향을 준다(실패하면 전날 데이터로 계속 간다).
- 월 비용이 오른다(외부 임베딩 API 없음).

## 방법 비교

**계보**
- A. Wikidata 간선을 `work_links`에 저장, 양 끝이 카탈로그에 있을 때만 (선택). 예측 가능, CC0, 오프라인.
- B. 제목 유사도로 각색 추정. 지금의 `seedTitles` 방식. 원작 제목이 다른 경우(Burning ↔ 헛간을 태우다)를 못 잡고 근거가 없다.
- C. LLM으로 관계 추출. 라이선스와 비용, 비결정성.

**이유 임베딩**
- A. 일일 작업에서 서버 안 모델(`@huggingface/transformers`, ONNX, 다국어 MiniLM)로 임베딩해 저장, 요청 시 벡터만 읽기 (선택). 비용 0, 요청 경로 가벼움. 첫 실행 모델 내려받기 약 120MB, 일일 작업 메모리 수백 MB.
- B. 요청 시 외부 임베딩 API. 비용과 지연, 사용자 글이 외부로 나간다.
- C. 기존 `LECTA_EMBEDDING_URL`(Ollama형 HTTP)만. 운영에 Ollama를 둘 메모리가 없다. 로컬 개발용 옵션으로는 유지한다.

**가중치 학습**
- A. 로지스틱 회귀(의존성 없는 TS 구현)로 `score_breakdown` 피처 → 추가 여부. 계수를 양수로 자르고 합이 1이 되게 정규화해 지금 점수식에 그대로 끼운다 (선택). 설명 가능, 결정적.
- B. 학습 기반 랭킹 모델(GBDT 등). 표본이 수천 건 미만이라 과적합, 설명 불가.
- C. 태그별 밴딧. 노출 수가 적어 수렴 안 함.

## 설계

### 1. 스키마 (마이그레이션 하나)

- `works.wikidata_id text` (nullable, 인덱스). `works.wikidata_matched_by text` (`external_id` | `title_year_creator`).
- `work_links`: `id`, `from_work_id`, `to_work_id`, `relation` (`BASED_ON` 파생작→원작, `SOUNDTRACK_OF` 앨범→영상물), `source` (`WIKIDATA`), `source_property` (`P144`, `P4969`, `P406`), `confidence real`, `created_at`. 유니크 `(from_work_id, to_work_id, relation)`. 방향은 한 번만 저장하고 역방향·형제는 조회에서 만든다.
- `reason_embeddings`: `id`, `work_id`, `source` (`EXHIBITION_NOTE` | `EDITORIAL_REASON`), `source_id` (exhibition_items.id), `exhibition_id`, `text`, `text_hash`, `model`, `vector jsonb` (number[]), `created_at`. 유니크 `(source_id, model)`. 공개 전시(PUBLIC)와 편집 전시의 노트만 들어간다.
- `work_reason_vectors`: `work_id`, `model`, `vector jsonb`, `reason_count`, `updated_at`. PK `(work_id, model)`. 작품별 평균 벡터(정규화).
- `recommendation_models`: `version` PK, `weights jsonb` (`{S,W,C,R,D,N}`), `metrics jsonb`, `sample_count`, `active boolean`, `created_at`, `note`. 활성은 최대 하나(부분 유니크 인덱스).

### 2. 계보

- `scripts/link-wikidata.ts` (`npm run links:wikidata`). 1) QID 해석: TMDB → `P4947`/`P4983`, ISBN-13 → `P212`, MBID → `P436`/`P4404`를 SPARQL `VALUES`로 50개씩 조회. 외부 id가 없는 작품은 `wbsearchentities`(en, ko) 후보 5개를 `P31`(종류), 연도(`P577`) ±1, 창작자(`P57`/`P50`/`P175`/`P86`) 이름 토큰 일치로 고른다. 2) 해석된 QID의 `P144`, `P4969`, `P406`을 읽어 상대 QID가 카탈로그에 있으면 `work_links`에 저장. 3) 결과 요약 출력(해석 수, 간선 수, 미해석 목록). User-Agent는 `Lecta/0.1 (+https://github.com/yerielk/LT_THEGLEANERS)`, 초당 1회. 다시 돌려도 결과가 같다.
- `src/lib/services/lineage.ts`: `getLineage(workIds, db)` → 직접 간선(원작, 각색, 사운드트랙, 영화의 OST)과 형제 각색(같은 원작) 목록, 각 항목에 `relation`, `viaWorkId`, `text`(한국어, 예: `「Pachinko」(책)의 시리즈 각색`), `confidence`.
- 엔진: `RecommendationResult.lineage: LineageItem[]` (전시에 이미 있는 작품 제외, confidence·id 순, 최대 6). 본 추천 목록의 `seedTitles` 제외는 유지한다(계보는 따로 보이므로 중복 추천이 되지 않는다).
- 노출: `/api/recommendations` 응답, `/api/works/[id]/lineage`, MCP `recommend_for_exhibition`·`find_related_works` 응답의 `lineage`, 새 MCP 도구 `get_work_lineage`. 패널에 "계보" 묶음, 작품 상세에 "Lineage" 줄.
- 일일 작업: `remote-refresh.sh`에 `links:wikidata` 추가(실패해도 다음 단계 진행).

### 3. 이유 임베딩

- `src/lib/embeddings/provider.ts`: `embedTexts(texts): Promise<number[][] | null>`. 순서: `LECTA_EMBEDDING_URL`(HTTP, 기존 계약) → `LECTA_EMBEDDING_LOCAL=1`이면 `@huggingface/transformers`를 변수 지정자로 동적 import해 `LECTA_EMBEDDING_MODEL`(기본 `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384차원, mean pooling, 정규화) 실행 → 둘 다 없으면 `null`. 캐시 디렉터리 `LECTA_MODEL_CACHE`(기본 `.data/models`). `next.config.ts`의 `serverExternalPackages`에 추가. 엔진은 이 모듈을 import하지 않는다.
- `scripts/embed-reasons.ts` (`npm run reasons:embed`): 공개·편집 전시의 `exhibition_items.curator_note`를 모아 `text_hash`가 바뀐 것만 임베딩, 삭제된 노트의 행은 지운다. 그다음 `work_reason_vectors`를 작품별 평균(정규화)으로 다시 만든다. 모델이 없으면 안내하고 0으로 끝난다.
- `src/lib/recommendation/reason-vectors.ts`: `loadReasonVectors(db)` → 모델별 `Map<workId, Float64Array>`; 60초 메모리 캐시(요청마다 4,600 × 384 jsonb를 파싱하지 않기 위해).
- 엔진 `R`: 시드 작품 벡터 평균과 후보 벡터의 코사인. 시드나 후보에 벡터가 없으면 `R = null`(가중치 재정규화). 가중치 기본 0.20 (`S .30, W .20, C .15, R .20, D .075, N .075`). 상위 추천마다 `reason_embeddings`에서 시드 측 문장과 후보 측 문장 중 코사인이 가장 큰 쌍을 찾아 `why_echo` 근거: `「후보」에 남긴 "…"는 「시드」의 "…"와 닮았다` (각 60자 내 자르기). 인용은 PUBLIC·편집 전시 문장만.
- `scoreBreakdown.reason` 추가. 패널 막대에 "이유 문장" 열 추가.
- 일일 작업: `remote-refresh.sh`에 `reasons:embed` 추가. 운영 compose의 `mcp` 서비스에 모델 캐시 볼륨 `model-cache:/app/.data/models`와 `LECTA_EMBEDDING_LOCAL=1`. 메모리가 모자라 실패하면 전날 벡터로 계속 간다.

### 4. 학습된 가중치

- `src/lib/recommendation/weights.ts`: `DEFAULT_WEIGHTS`, `BASELINE_VERSION = "coldstart-v2"`, `loadActiveModel(db)`(60초 캐시) → `{version, weights}`. 엔진은 `algorithmVersion`에 이 버전을 쓰고, 가중치 키가 빠진 피처는 기본값을 쓴다.
- `ADDED`: `addItemSchema`에 `modelVersion` 추가, 패널과 MCP가 응답의 `algorithmVersion`을 그대로 보낸다. 없으면 `"unknown"`.
- `CLICKED`: 패널 링크를 `/works/{id}?via=recommendation&ex={exhibitionId}&mv={version}`로 바꾸고, 작품 페이지가 `recommendation_events(CLICKED)`를 기록한다(`seed_work_ids`는 그 전시의 현재 작품들).
- `scripts/fit-weights.ts` (`npm run weights:fit`): 입력은 Postgres `recommendation_events` 또는 `--export-dir .data/lecta-events`(S3 내보내기 NDJSON.gz). 라벨: `EXPOSED` 행마다 같은 `(user_id, exhibition_id, candidate_work_id)`의 `ADDED`가 노출 후 24시간 안에 있으면 1. 피처: `score_breakdown`의 S, W, C, R, D, N(없으면 0과 결측 지표). 표준화 후 L2 로지스틱 회귀(경사하강, 고정 반복, 결정적). 출력: 계수, 음수 계수는 0으로 자르고 합 1로 정규화한 가중치, log-loss(상수 예측 대비), AUC, 표본·양성 수. `--min-positives`(기본 30) 미만이면 저장만 하고 활성화하지 않는다. `--activate`로 활성화(기존 활성 해제). 버전 `learned-v2-YYYYMMDD`.
- 분석 문서(`docs/clickhouse-lab.md`)의 "알려진 한계" 두 항목(CLICKED 없음, ADDED 하드코딩)을 갱신한다.

### 5. 검증

- 단위·통합(vitest, PGlite): 링크 저장·조회·형제 각색, 비공개 노트 제외, 벡터 없는 경우 `R = null`, `why_echo` 인용이 공개 문장만, 활성 모델 가중치 적용과 버전 기록, 가중치 학습이 합성 로그에서 기대 방향(ADDED가 많은 피처의 가중치 증가)으로 수렴, 표본 부족 시 비활성. 가짜 임베더(단어 해시 벡터)로 결정적으로 돌린다.
- Wikidata 스크립트는 응답을 녹음한 픽스처로 테스트하고, 실제 호출은 로컬에서 한 번 돌려 결과를 문서에 적는다.
- 로컬 e2e: Postgres 기동 → `db:setup` → `links:wikidata` → `reasons:embed`(로컬 모델) → 합성 이벤트 → `weights:fit` → 웹·MCP 기동. 그다음 서브에이전트에 가상 사용자 페르소나를 주어 REST·MCP로 실제로 써 보게 하고 피드백을 받아 고친다(최소 2회전).
- `npm run typecheck`, `npm test`, `npm run design:check`, `npm run build`.

## 빌더에게 맡기는 것

- Wikidata 후보 매칭의 세부 점수와 임계값, SPARQL 배치 크기
- 로지스틱 회귀의 학습률·반복 수·L2 계수
- 패널의 계보 묶음과 인용 문장 표시 위치(디자인 체크 규칙 안에서)
