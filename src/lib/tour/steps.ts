/** One stop of a spotlight tour. `target` is the `data-tour` value of what it explains; elements sharing it are lit as one. */
export type TourStep = {
  target: string;
  text: string;
  /** Said instead of `text` where there is no mouse to hover with. */
  touchText?: string;
  /** How long to wait for the target to appear before the step is skipped. Raise it for content that loads later. */
  waitMs?: number;
  /** If the page has to scroll, put the target this many pixels from the top, which leaves the middle to the explanation. */
  top?: number;
  /** Where there is room for the explanation beside the target, scroll it to mid-height instead of to `top`. */
  middle?: boolean;
  /** Hold this step back until another target is there too (or its wait runs out), so a page still loading does not jump. */
  after?: string;
  /** Put the explanation this many times further from the target than usual, towards the middle of the screen. */
  stretch?: number;
  /** The lit element can be pressed here: that ends the tour and does what the element does. */
  press?: boolean;
};

// just under the sticky site header
const UNDER_HEADER = 96;

/**
 * Every tour's copy lives here. To add a tour: list its steps, then render <SpotlightTour> on that page.
 * Steps the page already knows it cannot show are left out here, so the last one on screen says "완료".
 */
export const DISCOVER_TOUR: TourStep[] = [
  { target: "search", text: "제목, 창작자, 분위기로 작품을 찾아보세요.", top: UNDER_HEADER, after: "work-card", waitMs: 1500 },
  { target: "medium", text: "영화, 책, 앨범처럼 보고 싶은 종류만 골라볼 수 있어요.", top: UNDER_HEADER },
  { target: "work-card", text: "+로 작품을 담고, 북마크로 보관함에 저장해요. 마음에 들면 아래 하트를 눌러주세요.", waitMs: 3000, top: UNDER_HEADER, middle: true },
  { target: "selection", text: "담은 작품은 여기에 모여요. 다 골랐다면 큐레이션을 만들어보세요." },
  { target: "request", text: "찾는 작품이 없나요? 여기서 신청해주세요.", stretch: 2 },
];

export function homeTour({ personalised, mcpOAuth }: { personalised: boolean; mcpOAuth: boolean }): TourStep[] {
  return [
    { target: "home-entrance", text: "작품을 둘러보거나 바로 큐레이션을 만들 수 있어요." },
    personalised
      ? { target: "home-picks", text: "고른 작품과 좋아요를 바탕으로 골랐어요. 좋아요를 많이 누를수록 정확해져요.", top: UNDER_HEADER }
      : { target: "home-choose", text: "좋아하는 작품을 고르면 취향에 맞춰 추천해 드려요.", top: UNDER_HEADER },
    {
      target: "home-ai", top: UNDER_HEADER,
      text: mcpOAuth ? "Claude나 ChatGPT 커넥터에 이 링크만 붙여 넣으면 연결돼요." : "계정 설정에서 키를 만들어 Claude나 ChatGPT 커넥터에 붙여 넣으면 연결돼요.",
    },
  ];
}

export const CURATIONS_TOUR: TourStep[] = [
  { target: "search", text: "제목, 담긴 작품, ‘그리움’ 같은 분위기 단어로 찾을 수 있어요.", top: UNDER_HEADER, after: "curation-card", waitMs: 3000 },
  {
    target: "curation-card", waitMs: 3000, top: UNDER_HEADER, middle: true,
    text: "마우스를 올리면 어떤 작품이 담겼는지 영수증처럼 보여줘요.", touchText: "카드를 누르면 어떤 작품이 담겼는지 아래에 펼쳐 보여줘요.",
  },
];

export function myRoomsTour({ hasDrafts, hasRequests, hasAccount }: { hasDrafts: boolean; hasRequests: boolean; hasAccount: boolean }): TourStep[] {
  return [
    { target: "library-tabs", text: "내 큐레이션, 좋아요한 것, 저장한 작품을 여기서 봐요.", top: UNDER_HEADER },
    ...(hasDrafts ? [{ target: "library-drafts", text: "쓰다 만 큐레이션은 여기 모여 있어요.", top: UNDER_HEADER }] : []),
    { target: "library-folders", text: "저장한 작품을 폴더로 정리하고, 자주 보는 폴더는 즐겨찾기로 위에 올려요.", top: UNDER_HEADER },
    ...(hasRequests ? [{ target: "my-requests", text: "신청한 작품은 운영진이 등록하면 여기서 알려 드려요." }] : []),
    ...(hasAccount ? [{ target: "account-link", text: "에디터 이름, 아이디, 소개, 프로필 사진을 바꿀 수 있어요. AI 연결용 키도 여기 있어요.", top: UNDER_HEADER }] : []),
    { target: "library-create", text: "좋아하는 작품을 모아 나만의 큐레이션을 만들어 보세요.", top: UNDER_HEADER, press: true },
  ];
}

/** Shown in the editor of a new curation; its targets live inside the editor's frame. */
export function editorTour({ hasWorks }: { hasWorks: boolean }): TourStep[] {
  return [
    { target: "editor-search", text: "제목이나 만든 사람으로 찾아서 작품을 담아요." },
    ...(hasWorks ? EDITOR_REASON_TOUR : []),
    { target: "editor-design", text: "같은 내용을 여러 디자인으로 바꿔 볼 수 있어요." },
    { target: "editor-save", text: "다 만들면 저장해요. 저장하면 완성된 큐레이션이 바로 열려요." },
  ];
}

/** A new curation without works has no such field yet, so this waits for the first work. */
export const EDITOR_REASON_TOUR: TourStep[] = [
  { target: "editor-reason", text: "여기 쓴 한 문장이 추천의 근거가 돼요. 구체적일수록 좋아요." },
];

/** Shown to the maker right after the first save, when the curation is always private. */
export const OWN_CURATION_TOUR: TourStep[] = [
  { target: "curation-visibility", text: "지금은 나만 보는 비공개 초안이에요. 여기서 공개로 바꾸면 다른 사람도 볼 수 있어요." },
  { target: "curation-share", text: "링크를 복사하거나, 표지와 슬라이드를 인스타그램·블로그용 이미지로 받을 수 있어요." },
  { target: "curation-edit", text: "언제든 다시 편집기로 돌아가 고칠 수 있어요." },
];

export const OTHER_CURATION_TOUR: TourStep[] = [
  { target: "curation-like", text: "마음에 들면 좋아요를 눌러 My rooms에 모아 둘 수 있어요." },
];
