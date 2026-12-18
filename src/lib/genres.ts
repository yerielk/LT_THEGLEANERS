/**
 * Genres per medium, for filtering the catalog ("코미디 영화", "소설만") and for the recommender's shared-genre
 * feature G (recommendation/engine.ts). They are not taste tags: work_tags stays free of them (see
 * recommendation/genre-tags.ts for the few genres that also imply a taste tag).
 *
 * A work's genres are worked out from the labels its source gave (works.genres, or a performance's event genre)
 * every time the work is read, so changing this file needs no backfill:
 *   - films and series: TMDB genre names (English whatever language was asked for)
 *   - books: Kakao gives none, so Claude shelves them by title and blurb into the Korean names below
 *     (services/book-genres.ts, nightly genres:backfill)
 *   - albums and tracks: MusicBrainz genres and tags, lower case
 *   - performances: KOPIS genrenm
 *   - exhibitions: 서울시 lists every exhibition as "전시/미술", so the title's wording decides instead
 * Seed works carry the Korean names below as their labels too (see data/seed-genres.ts).
 */
import { normalize } from "./recommendation/tags";
import type { Medium } from "./media";

export interface GenreDef {
  key: string;
  ko: string;
  media: Medium[];
}

const SCREEN: Medium[] = ["FILM", "SERIES"];
const MUSIC: Medium[] = ["ALBUM", "TRACK"];

/** In the order the filter lists them. A key means the same genre in every medium it appears in. */
export const GENRES: GenreDef[] = [
  // films and series
  { key: "drama", ko: "드라마", media: SCREEN },
  { key: "comedy", ko: "코미디", media: SCREEN },
  { key: "romance", ko: "로맨스", media: [...SCREEN, "BOOK"] },
  { key: "action", ko: "액션", media: SCREEN },
  { key: "thriller", ko: "스릴러", media: SCREEN },
  { key: "crime", ko: "범죄", media: SCREEN },
  { key: "mystery", ko: "미스터리", media: [...SCREEN, "BOOK"] },
  { key: "horror", ko: "공포", media: SCREEN },
  { key: "sf", ko: "SF", media: [...SCREEN, "BOOK"] },
  { key: "fantasy", ko: "판타지", media: [...SCREEN, "BOOK"] },
  { key: "adventure", ko: "모험", media: SCREEN },
  { key: "animation", ko: "애니메이션", media: SCREEN },
  { key: "family", ko: "가족", media: SCREEN },
  { key: "documentary", ko: "다큐멘터리", media: SCREEN },
  { key: "history", ko: "역사", media: [...SCREEN, "BOOK"] },
  { key: "war", ko: "전쟁", media: SCREEN },
  { key: "music", ko: "음악", media: SCREEN },
  { key: "western", ko: "서부", media: SCREEN },
  { key: "kids", ko: "키즈", media: ["SERIES"] },
  { key: "reality", ko: "리얼리티", media: ["SERIES"] },
  { key: "talk", ko: "토크쇼", media: ["SERIES"] },
  // books
  { key: "novel", ko: "소설", media: ["BOOK"] },
  { key: "poetry", ko: "시", media: ["BOOK"] },
  { key: "play", ko: "희곡", media: ["BOOK"] },
  { key: "nonfiction", ko: "비문학", media: ["BOOK"] },
  { key: "essay", ko: "에세이", media: ["BOOK"] },
  { key: "humanities", ko: "인문", media: ["BOOK"] },
  { key: "social_science", ko: "사회", media: ["BOOK"] },
  { key: "science", ko: "과학", media: ["BOOK"] },
  { key: "arts", ko: "예술", media: ["BOOK"] },
  { key: "business", ko: "경제경영", media: ["BOOK"] },
  { key: "self_help", ko: "자기계발", media: ["BOOK"] },
  { key: "classic", ko: "고전", media: ["BOOK"] },
  { key: "comics", ko: "만화", media: ["BOOK"] },
  { key: "young_readers", ko: "어린이 / 청소년", media: ["BOOK"] },
  // albums and tracks
  { key: "pop", ko: "팝", media: MUSIC },
  { key: "kpop", ko: "K-팝", media: MUSIC },
  { key: "rock", ko: "록", media: MUSIC },
  { key: "indie", ko: "인디", media: MUSIC },
  { key: "hiphop", ko: "힙합", media: MUSIC },
  { key: "rnb", ko: "R&B / 소울", media: MUSIC },
  { key: "electronic", ko: "일렉트로닉", media: MUSIC },
  { key: "dance", ko: "댄스", media: MUSIC },
  { key: "jazz", ko: "재즈", media: MUSIC },
  { key: "classical", ko: "클래식", media: [...MUSIC, "PERFORMANCE"] },
  { key: "folk", ko: "포크", media: MUSIC },
  { key: "ballad", ko: "발라드", media: MUSIC },
  { key: "metal", ko: "메탈", media: MUSIC },
  { key: "punk", ko: "펑크", media: MUSIC },
  { key: "ambient", ko: "앰비언트", media: MUSIC },
  { key: "soundtrack", ko: "OST", media: MUSIC },
  { key: "country", ko: "컨트리", media: MUSIC },
  { key: "blues", ko: "블루스", media: MUSIC },
  // performances
  { key: "musical", ko: "뮤지컬", media: ["PERFORMANCE"] },
  { key: "theatre", ko: "연극", media: ["PERFORMANCE"] },
  { key: "gugak", ko: "국악", media: ["PERFORMANCE"] },
  { key: "popular_music", ko: "대중음악", media: ["PERFORMANCE"] },
  { key: "stage_dance", ko: "무용", media: ["PERFORMANCE"] },
  { key: "circus", ko: "서커스 / 마술", media: ["PERFORMANCE"] },
  { key: "mixed", ko: "복합", media: ["PERFORMANCE"] },
  // exhibitions
  { key: "painting", ko: "회화", media: ["EXHIBITION"] },
  { key: "photography", ko: "사진", media: ["EXHIBITION"] },
  { key: "media_art", ko: "미디어아트", media: ["EXHIBITION"] },
  { key: "sculpture", ko: "조각 / 설치", media: ["EXHIBITION"] },
  { key: "craft_design", ko: "공예 / 디자인", media: ["EXHIBITION"] },
  { key: "architecture", ko: "건축", media: ["EXHIBITION"] },
];

export const GENRE_BY_KEY: Record<string, GenreDef> = Object.fromEntries(GENRES.map((g) => [g.key, g]));

/** A medium's genres, its own first (소설 before the 로맨스 books share with films), otherwise in GENRES order. */
export const genresFor = (medium: Medium): GenreDef[] => {
  const all = GENRES.filter((g) => g.media.includes(medium));
  return [...all.filter((g) => g.media[0] === medium), ...all.filter((g) => g.media[0] !== medium)];
};

/**
 * Source labels and the genres they mean. English phrases match as whole words ("indie rock" is indie and rock,
 * "trip hop" is not hip hop); Korean ones match anywhere in the label.
 */
const LABELS: [phrase: string, keys: string[], media: Medium[]][] = [
  // TMDB, movie and TV lists
  ["action", ["action"], SCREEN],
  ["adventure", ["adventure"], SCREEN],
  ["animation", ["animation"], SCREEN],
  ["comedy", ["comedy"], SCREEN],
  ["crime", ["crime"], SCREEN],
  ["documentary", ["documentary"], SCREEN],
  ["drama", ["drama"], SCREEN],
  ["soap", ["drama"], SCREEN],
  ["family", ["family"], SCREEN],
  ["fantasy", ["fantasy"], SCREEN],
  ["history", ["history"], SCREEN],
  ["horror", ["horror"], SCREEN],
  ["music", ["music"], SCREEN],
  ["mystery", ["mystery"], SCREEN],
  ["romance", ["romance"], SCREEN],
  ["science fiction", ["sf"], SCREEN],
  ["sci fi", ["sf"], SCREEN],
  ["thriller", ["thriller"], SCREEN],
  ["war", ["war"], SCREEN],
  ["western", ["western"], SCREEN],
  ["kids", ["kids"], SCREEN],
  ["reality", ["reality"], SCREEN],
  ["talk", ["talk"], SCREEN],
  // MusicBrainz
  ["pop", ["pop"], MUSIC],
  ["k pop", ["kpop"], MUSIC],
  ["kpop", ["kpop", "pop"], MUSIC],
  ["rock", ["rock"], MUSIC],
  ["indie", ["indie"], MUSIC],
  ["hip hop", ["hiphop"], MUSIC],
  ["rap", ["hiphop"], MUSIC],
  ["trap", ["hiphop"], MUSIC],
  ["r&b", ["rnb"], MUSIC],
  ["rnb", ["rnb"], MUSIC],
  ["soul", ["rnb"], MUSIC],
  ["funk", ["rnb"], MUSIC],
  ["electronic", ["electronic"], MUSIC],
  ["electronica", ["electronic"], MUSIC],
  ["techno", ["electronic"], MUSIC],
  ["idm", ["electronic"], MUSIC],
  ["synthpop", ["electronic", "pop"], MUSIC],
  ["synth pop", ["electronic", "pop"], MUSIC],
  ["synthwave", ["electronic"], MUSIC],
  ["house", ["dance", "electronic"], MUSIC],
  ["edm", ["dance", "electronic"], MUSIC],
  ["dance", ["dance"], MUSIC],
  ["disco", ["dance"], MUSIC],
  ["jazz", ["jazz"], MUSIC],
  ["classical", ["classical"], MUSIC],
  ["opera", ["classical"], MUSIC],
  ["folk", ["folk"], MUSIC],
  ["singer songwriter", ["folk"], MUSIC],
  ["ballad", ["ballad"], MUSIC],
  ["metal", ["metal"], MUSIC],
  ["punk", ["punk"], MUSIC],
  ["ambient", ["ambient"], MUSIC],
  ["soundtrack", ["soundtrack"], MUSIC],
  ["country", ["country"], MUSIC],
  ["blues", ["blues"], MUSIC],
  // KOPIS genrenm
  ["뮤지컬", ["musical"], ["PERFORMANCE"]],
  ["연극", ["theatre"], ["PERFORMANCE"]],
  ["서양음악", ["classical"], ["PERFORMANCE"]],
  ["클래식", ["classical"], ["PERFORMANCE"]],
  ["국악", ["gugak"], ["PERFORMANCE"]],
  ["한국음악", ["gugak"], ["PERFORMANCE"]],
  ["대중음악", ["popular_music"], ["PERFORMANCE"]],
  ["무용", ["stage_dance"], ["PERFORMANCE"]],
  ["서커스", ["circus"], ["PERFORMANCE"]],
  ["마술", ["circus"], ["PERFORMANCE"]],
  ["복합", ["mixed"], ["PERFORMANCE"]],
];

const RULES = LABELS.map(([phrase, keys, media]) => ({ phrase: normalize(phrase), hangul: /[가-힣]/.test(phrase), keys, media }));

/** What an exhibition's title says it shows. 서울시 gives every exhibition the same genre, so the title is all there is. */
const EXHIBITION_WORDS: [words: string[], key: string][] = [
  [["회화", "드로잉", "페인팅", "수묵", "유화", "painting", "drawing"], "painting"],
  [["사진", "photo"], "photography"],
  [["미디어", "영상", "디지털", "인터랙티브", "media art", "immersive", "몰입형"], "media_art"],
  // not a bare "조각": "다시 모은 조각들" is pieces, not sculpture
  [["조각가", "조각전", "조각展", "설치", "sculpture", "installation"], "sculpture"],
  [["공예", "도자", "디자인", "craft", "design"], "craft_design"],
  [["건축", "architecture"], "architecture"],
];

/** Genre keys of a work, in genresFor order. `title` only counts for exhibitions. */
export function genreKeysOf(medium: Medium, labels: (string | null | undefined)[], title = ""): string[] {
  const out = new Set<string>();
  const own = new Set(genresFor(medium).map((g) => g.key));
  for (const raw of labels) {
    const label = raw?.trim();
    if (!label) continue;
    // seed works and classified books carry the genre's own Korean name
    for (const g of genresFor(medium)) if (normalize(g.ko) === normalize(label)) out.add(g.key);
    if (medium === "BOOK") continue;
    const norm = ` ${normalize(label)} `;
    for (const rule of RULES) {
      if (!rule.media.includes(medium)) continue;
      if (rule.hangul ? norm.includes(rule.phrase) : norm.includes(` ${rule.phrase} `)) for (const key of rule.keys) out.add(key);
    }
  }
  // every kind of non-fiction is also 비문학, whichever way it was labelled; a historical novel is still a novel
  const literature = ["novel", "poetry", "play"].some((k) => out.has(k));
  if (medium === "BOOK" && !literature && ["essay", "humanities", "social_science", "history", "science", "arts", "business", "self_help"].some((k) => out.has(k))) out.add("nonfiction");
  if (medium === "EXHIBITION" && title) {
    // the organiser's name is not what is on show ("[서울디자인재단] 웨인 티보 전" is paintings)
    const t = title.toLowerCase().replace(/\[[^\]]*재단\]/g, " ");
    for (const [words, key] of EXHIBITION_WORDS) if (words.some((w) => t.includes(w))) out.add(key);
  }
  return genresFor(medium).filter((g) => out.has(g.key) && own.has(g.key)).map((g) => g.key);
}
