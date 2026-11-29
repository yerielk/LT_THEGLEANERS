# Lecta 디자인 시스템 (v1 초안)

> 이 문서와 `src/styles/tokens.css` 를 바꿀 때는 디자인(UX, UI) 담당의 리뷰를 받는다.

코드 스타일을 린터로 맞추듯, 화면도 같은 규칙으로 맞춘다. 세 가지가 한 세트다.

| 층 | 파일 | 하는 일 |
|---|---|---|
| 토큰 | `src/styles/tokens.css` | 색, 글꼴, 글자 크기, 여백, 모서리, 그림자, 모션, 브레이크포인트 값의 유일한 출처 |
| 가이드 | `DESIGN.md` (이 문서) | 원칙, 컴포넌트 사용법, 파트별 우선순위, 모션 지침, 금지 목록 |
| 강제 | `npm run lint:design`, PR 템플릿, `AGENTS.md` | 토큰 밖 값 경고, 리뷰 체크리스트, AI 코딩 도구(Claude, Codex)가 같은 규칙을 읽음 |

**작업 전에**: 이 문서 1~4장을 읽는다. **PR 올리기 전에**: `npm run lint:design` 을 돌리고 PR 템플릿의 UX 체크리스트를 채운다.

---

## 1. 원칙

1. **흰 갤러리.** 배경은 흰 벽(`--color-wall`). 색은 작품과 큐레이션의 벽에서만 나온다. UI가 색을 갖지 않는다.
2. **작품이 주인공.** 표지와 장면 사진이 가장 크고 먼저 보인다. UI 요소는 작품보다 조용해야 한다.
3. **상자 없이.** 항목마다 테두리를 두르지 않는다. 구분은 여백, 1px 헤어라인(`--color-hair`), 그림자로 한다.
4. **잡지처럼 편집한다.** 큰 세리프 제목, 작은 산세리프 UI, 넉넉한 여백, 그리드 정렬. 모든 것을 "사진 아래 글"로 만들지 않는다.
5. **조용한 모션.** 움직임은 상태가 바뀌었다는 것을 알려줄 때만. 튀지 않고 빠르게 감속한다.
6. **어떤 입력이 와도 같은 품질.** 긴 제목, 표지 없음, 블로그처럼 쓴 글, 이모지도 깨지지 않게.

## 2. 토큰

값은 모두 `src/styles/tokens.css` 에 있다. CSS에서는 `var(--이름)`, Tailwind 유틸리티로는 괄호 속 이름으로 쓴다.

### 2.1 색

| 토큰 | 값 | 용도 |
|---|---|---|
| `--color-wall` (`bg-wall`) | #ffffff | 페이지 배경 |
| `--color-ink` | #1b1a17 | 본문, 제목, 주요 버튼 면 |
| `--color-ink-hover` | #34322d | 주요 버튼 hover |
| `--color-ink-soft` | #3d3a35 | lede 같은 긴 본문 |
| `--color-grey` | #6f6b64 | 캡션, 메타, 보조 글 |
| `--color-grey-faint` | #a6a29b | 비활성 글 |
| `--color-soft` | #f5f4f1 | 입력칸 면, 알림 면, 이미지 로딩 자리 |
| `--color-hair` | #e7e4df | 1px 구분선 |
| `--color-danger` / `-ink` / `-soft` | #c55347 / #7d2a22 / #fbeceb | 오류 글, 오류 알림 |
| `--color-lyons` 외 5개 | Sanzo Wada | 큐레이션 벽 색 전용. 버튼이나 장식에 쓰지 않는다 |

큐레이션과 작품의 색은 토큰이 아니라 작품 팔레트에서 계산한다(`src/lib/curation/cover-theme.ts`). 계산된 색은 `--room`, `--room-ink`, `--field` 같은 지역 변수로만 내려준다.

### 2.2 글꼴

모두 SIL Open Font License(무료, 상업 사용 가능). **사이트 화면과 큐레이션 템플릿은 글꼴을 일부러 다르게 둔다.** 사이트는 작품을 고르고 정리하는 도구라 담백하게, 큐레이션은 사용자가 만든 잡지 지면이라 문학적인 인상으로 구분한다. 두 세트를 섞지 않는다.

**사이트 화면** (Next.js 앱: 홈, 검색, 작품 상세, My rooms, 온보딩)

| 토큰 | 글꼴 | 용도 |
|---|---|---|
| `--font-display` | Instrument Serif (한글 Gowun Batang) | 페이지 제목, 작품명, 큐레이션 제목 |
| `--font-sans` | Instrument Sans + Pretendard | UI, 버튼, 본문, 캡션 |
| `--font-kserif` | Gowun Batang | 한글 제목, 인용문 |
| `--font-brand` | DM Serif Display | 워드마크 "Lecta" 전용 (두 세트 공통) |

**큐레이션 템플릿** (`public/curation/*.html`, 큐레이션 리더와 에디터 미리보기 안)

| 토큰 | 글꼴 | 용도 |
|---|---|---|
| `--font-curation-display` | Instrument Serif (한글 마루부리) | THE SPREAD, THE EDIT 영문 제목 |
| `--font-curation-display-dark` | Cormorant Garamond (한글 마루부리) | AFTERIMAGE 영문 제목 |
| `--font-curation-kserif` | 마루부리, 보조 Noto Serif KR | 템플릿 한글 제목과 본문 |
| `--font-curation-sans` | SUIT | 템플릿 캡션, 쪽 번호, 에디터 UI |

경계 규칙:
- 사이트 화면 컴포넌트(`src/`)에서는 `--font-curation-*` 를 쓰지 않는다. 예외는 큐레이션 카드 표지(`CurationCover`)처럼 템플릿 지면을 축소해 보여주는 곳뿐이다.
- 템플릿 안에서는 사이트 글꼴(Gowun Batang, Pretendard)을 쓰지 않는다.
- 한 화면에서 세리프 하나, 산세리프 하나를 넘기지 않는다.
- 한글 제목에 합성 이탤릭(`font-style: italic`)을 쓰지 않는다.
- 숫자 목록, 쪽 번호는 `font-variant-numeric: tabular-nums`.
- 사용자가 고르는 폰트 옵션을 추가할 때는 큐레이션 세트 안에서 늘린다(`--font-curation-*`). 사이트 세트는 늘리지 않는다.

### 2.3 글자 크기

크기와 줄높이는 짝으로 쓴다. 이 사이의 값을 새로 만들지 않는다.

| 토큰 | 크기 | 줄높이 | 용도 | 기존 클래스 |
|---|---|---|---|---|
| `--text-2xs` | 11px | 1.4 | 오버라인, 매체 태그 (대문자, `letter-spacing: .08em`) | |
| `--text-xs` | 12.5px | 1.45 | 캡션, 메타 | `.caption` |
| `--text-sm` | 14px | 1.5 | 버튼, 내비, 토글 | |
| `--text-base` | 16px | 1.65 | 본문 | `body` |
| `--text-lg` | 16 ~ 18px | 1.75 | 리드 문단 | `.lede` |
| `--text-xl` | 24 ~ 32px | 1.1 | 섹션 제목 | `.h3` |
| `--text-2xl` | 36 ~ 64px | 1 | 페이지 부제목 | `.h2` |
| `--text-display` | 64 ~ 152px | .9 | 페이지 대제목 | `.display` |

### 2.4 여백

4px 그리드. `--spacing: 4px` 이므로 Tailwind `p-6` = 24px. CSS에서는 4의 배수만 쓴다.

| 쓰임 | 값 |
|---|---|
| 아이콘과 글자 사이 | 8px |
| 같은 묶음 안 요소 사이 | 8 ~ 16px |
| 카드 목록 사이 | 24 ~ 32px (`--gutter` 24px) |
| 섹션 사이 | 64 ~ 128px |
| 페이지 좌우 | `--edge` (16 ~ 72px) |
| 최대 폭 | `--max` 1520px, 긴 글 한 줄은 34 ~ 38em |

### 2.5 모서리

| 토큰 | 값 | 용도 |
|---|---|---|
| `--radius-none` | 0 | 큐레이션 템플릿 안의 사진, 지면 |
| `--radius-xs` | 2px | 작품 표지, 큐레이션 카드 (액자처럼 거의 각지게) |
| `--radius-md` | 10px | 입력칸 |
| `--radius-lg` | 16px | 모달, 시트, 알림 |
| `--radius-pill` | 999px | 버튼, 칩 |
| `50%` | | 아바타, 점 |

### 2.6 그림자

세 단계만 쓴다. 새 그림자를 만들지 않는다.

| 토큰 | 용도 |
|---|---|
| `--shadow-hang` | 벽에 걸린 작품(표지 이미지). 항상 |
| `--shadow-lift` | 카드 hover, 드래그 중인 항목 |
| `--shadow-overlay` | 모달, 라이트박스, 토스트, 드롭다운 |

## 3. 모션

### 3.1 토큰

| 토큰 | 값 | 언제 |
|---|---|---|
| `--duration-instant` | 120ms | 누름 피드백, 색 토글, 좋아요 |
| `--duration-fast` | 200ms | hover, focus, 색 변화 |
| `--duration-base` | 280ms | 펼침과 접힘, 목록 항목 등장, 탭 전환 |
| `--duration-slow` | 600ms | 모달, 라이트박스, 큰 패널 |
| `--duration-reveal` | 1000ms | 스크롤 리빌, 페이지 전환 (큐레이션 템플릿 안에서만) |
| `--ease-out` | cubic-bezier(.2,.7,.2,1) | 기본 |
| `--ease-expressive` | cubic-bezier(.16,1,.3,1) | 큰 등장, 리빌 |
| `--ease-in` | cubic-bezier(.4,0,1,1) | 사라질 때만 |

### 3.2 상황별 지침

| 상황 | 속성 | 값 |
|---|---|---|
| 버튼 hover | `transform: translateY(-1px)`, 배경색 | fast, ease-out |
| 카드 hover | `translateY(-2px)` + `--shadow-lift` | fast, ease-out |
| 아코디언, 상세 펼침 | `grid-template-rows: 0fr → 1fr` + opacity | base, ease-out |
| 목록 항목 추가 | opacity 0→1, `translateY(7px)→0` | base, ease-out |
| 모달 열기 / 닫기 | opacity + `scale(.98)→1` / 반대 | slow, ease-expressive / base, ease-in |
| 토스트 | 아래에서 `translateY(12px)→0` | base, ease-out. 4초 후 사라짐 |
| 페이지 이동 | View Transitions (`next-view-transitions`), 작품 이미지에 `view-transition-name` | 브라우저 기본 |
| 스크롤 리빌 | opacity + `translateY(24 ~ 60px)` | reveal, ease-expressive. 템플릿 안에서만 |

규칙:
- `transform` 과 `opacity` 만 애니메이트한다. `width`, `height`, `top`, `margin` 은 움직이지 않는다(펼침은 grid-rows 방식).
- `transition: all` 금지. 바뀌는 속성을 적는다.
- `prefers-reduced-motion: reduce` 에서는 토큰이 0ms 가 되므로, 토큰을 쓰면 따로 처리할 필요가 없다.
- 무한 반복 애니메이션 금지(로딩 표시는 예외, 1.2초 주기 이상).

```css
/* 좋음 */
.card { transition: transform var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out); }
/* 나쁨: 숫자 직접, all */
.card { transition: all .25s cubic-bezier(.2,.7,.2,1); }
```

## 4. 금지 목록

린터가 일부를 잡고, 나머지는 리뷰에서 본다.

- 누런 종이색 배경
- 항목마다 두르는 테두리 상자, 외곽선만 있는 버튼
- 숫자나 글자 옆 색 막대
- 가운뎃점(·)과 불릿(•). 쉼표, 슬래시, 줄바꿈으로 구분
- UI의 그라데이션, 번짐(blur), 글로우, 그레인. 색은 평평한 면으로 (헤더 `backdrop-filter` 는 예외)
- Tailwind 기본 색(`bg-blue-500` 등). 기본 팔레트를 지웠으므로 만들어지지 않는다
- 화면 문구 "exhibition". "Curation" 을 쓴다
- 이모지 아이콘. 아이콘은 `lucide-react`, 선 굵기 1.5, 크기 16 / 20px

## 5. 컴포넌트 규칙

| 요소 | 쓰는 것 | 규칙 |
|---|---|---|
| 주요 버튼 | `.btn` (ink 알약) | 한 화면에 하나. 높이 46px, 작은 것 `.btn-sm` 36px |
| 보조 동작 | `.text-btn`, `.btn-ghost` (밑줄 글자) | 외곽선 버튼 대신 |
| 필터, 분위기 선택 | `.toggles` / `.toggle` | 평범한 글자, 눌린 것만 점 하나 |
| 입력 | `.input`, `.textarea`, `.select` | `--color-soft` 면, 테두리 없음, focus 는 2px ink 외곽선 |
| 제목 입력 | `.input-title` | 아래 기준선 하나 |
| 작품 이미지 | `WorkImage`, `WorkCover` | 반드시 이 컴포넌트로. 로딩 중에는 `--color-soft` 면, 이미지가 깨지면 작품 색의 타이포 표지로 대체. 빈 칸이나 깨진 아이콘이 보이면 안 된다 |
| 큐레이션 카드 | `CurationCover` | 정사각형, `--radius-xs`, 제목 길이에 따라 `data-title-length` 로 크기 조정 |
| 빈 상태 | `EmptyState` (`States.tsx`) | 제목 + 한두 문장 + 다음 행동 버튼 하나 |
| 오류 | `.notice.error`, `.error-text` | 무엇이 잘못됐고 무엇을 하면 되는지 한 문장 |
| 링크 | 밑줄 1px, hover 2px | |
| focus | `:focus-visible` 2px ink, offset 4px | 지우지 않는다 |

새 컴포넌트를 만들기 전에 위 표에 있는 것으로 되는지 먼저 본다. 비슷한 것을 두 번 만들지 않는다.

## 6. 파트별로 중요한 것

| 파트 | 가장 중요한 것 | 체크 |
|---|---|---|
| 홈, Discover | 작품 표지가 줄지어 걸린 느낌, 스크롤 리듬 | 가로 스크롤 줄 사이 간격 일정, 표지 비율 2:3 유지 |
| 작품 상세 | 작품 이미지와 제목이 첫 화면에 | 이미지 `--shadow-hang`, 메타는 `--text-xs` grey |
| 검색 | 결과를 빨리 훑기 | 로딩 중 자리 유지(레이아웃 흔들림 없음), 결과 없음 상태 |
| 온보딩 | 고르는 즐거움 | 선택 피드백 instant, 진행 표시 |
| 큐레이션 리더(템플릿) | 잡지 지면의 완성도 | 긴 제목과 긴 글에서도 배치가 무너지지 않음, 모바일 390px |
| 큐레이션 에디터 | 지금 고친 것이 바로 보임 | 저장 상태 표시, 되돌리기(Undo 토스트), 이미지 업로드 진행 |
| My rooms, 보관함 | 정리된 서가 | 이름 바꾸기 인라인, 빈 보관함 상태 |
| 내보내기, 공유 | 밖에서 보이는 첫인상 | 링크 미리보기에 큐레이션 표지(OG 이미지), 제목, 큐레이터 |

## 7. 접근성과 문구

- 글자와 배경 대비 4.5:1 이상(큰 제목은 3:1). 작품 색 위 글자도 마찬가지(`cover-theme.ts` 가드레일).
- 누를 수 있는 영역 최소 36px, 모바일 44px.
- 이미지 `alt` 는 "작품명, 만든 사람". 장식 이미지는 `alt=""`.
- 한국어 문장은 `word-break: keep-all`(body 에 이미 적용).
- 문구는 짧게. 버튼은 동사로("Save", "Add a work"). 영어 UI와 한국어 본문을 섞을 때 한 줄 안에서는 한 언어로.

## 8. 작업 방식

### 8.1 매일

1. 스타일을 쓸 때 `var(--…)` 토큰만 쓴다.
2. `npm run lint:design` 으로 확인. 경고가 0이 되게 한다.
3. PR 템플릿의 UX 체크리스트를 채우고, 화면이 바뀌면 데스크톱과 모바일 스크린샷을 붙인다.

### 8.2 토큰을 바꾸거나 더하고 싶을 때

1. 기존 토큰으로 안 되는 이유를 PR 설명에 적는다.
2. `tokens.css` 와 이 문서 표를 같은 PR에서 고친다.
3. 디자인 담당이 리뷰한다.

### 8.3 AI 코딩 도구

`AGENTS.md` 가 이 문서를 가리킨다. Claude Code, Codex 는 작업 전에 이 문서를 읽고 토큰만 쓴다. 프롬프트에 "DESIGN.md 를 따라" 라고 적지 않아도 된다.

### 8.4 단계적 도입

| 단계 | 내용 |
|---|---|
| 1 (지금) | 토큰 파일, 이 문서, 린터 경고, PR 템플릿. 기존 CSS는 예전 변수 이름(`--ink`, `--ease` 등)으로 그대로 동작 |
| 2 | `globals.css` 의 경고 79개를 토큰으로 바꾼다 (`npm run lint:design:fix` 로 일부 자동) |
| 3 | `public/curation/*.html` 템플릿의 `:root` 변수를 토큰 이름에 맞춘다 |
| 4 | 린터를 `error` 로 올리고 CI 에서 막는다 |

## 9. 정해야 할 것

- ~~한글 글꼴 통일~~ 결정됨(11/29): 사이트와 템플릿은 다르게 둔다. 2.2 참고.
- **사용자 폰트 옵션.** 큐레이션 세트(`--font-curation-*`)에 몇 개까지 열지.
