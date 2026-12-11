/**
 * What a source's genre label says about taste, in Lecta's tag vocabulary (see tags.ts).
 *
 * Works from outside catalogs often have no synopsis (MusicBrainz) or one that names no mood, so the genre
 * is the only evidence the recommender can use. A genre is weak evidence: it is weighted below a word in the
 * synopsis, and only genres that point at a mood, theme or texture are listed. Genres that do not (action,
 * rock, hip hop) and labels that every work of a medium shares (서울시 "전시/미술") are left out on purpose:
 * a tag every work carries tells the recommender nothing.
 *
 * Labels are matched like synonyms in tags.ts: English as whole words, Korean as substrings, so "indie folk"
 * and "서양음악(클래식)" match "folk" and "클래식".
 */
import { normalize, TAG_BY_KEY } from "./tags";

export const GENRE_TAGS: [label: string, tags: string[]][] = [
  // films and series (TMDB names, English whatever language was asked for)
  ["drama", ["nuanced_characters"]],
  ["romance", ["love", "tender"]],
  ["comedy", ["playful"]],
  ["family", ["family", "warm"]],
  ["kids", ["family", "playful"]],
  ["animation", ["dreamy", "animated"]],
  ["fantasy", ["dreamy", "speculative"]],
  ["horror", ["unsettling", "dark"]],
  ["thriller", ["unsettling"]],
  ["mystery", ["ambiguity", "unsettling", "genre_mystery"]],
  ["crime", ["unsettling", "dark"]],
  ["history", ["history", "vintage"]],
  ["war", ["history", "grief", "war"]],
  ["western", ["vintage", "solitude"]],
  ["documentary", ["naturalistic", "documentary_form"]],
  ["reality", ["everyday"]],
  ["soap", ["love", "family"]],
  ["music", ["sonic_texture"]],
  ["science fiction", ["speculative", "technology"]],
  ["sci fi", ["speculative", "technology"]],
  ["adventure", ["on_the_road"]],
  ["biography", ["true_story"]],
  ["memoir", ["true_story", "essay_letter"]],
  ["essay", ["essay_letter"]],
  ["short stories", ["short_form"]],
  ["poetry", ["poetic_prose"]],
  ["satire", ["black_comedy"]],
  ["dystopia", ["speculative", "society"]],
  ["SF", ["speculative"]],
  ["판타지", ["speculative", "dreamy"]],
  ["추리", ["genre_mystery"]],
  ["에세이", ["essay_letter"]],
  ["시집", ["poetic_prose"]],
  // music (MusicBrainz genres and tags, lower case)
  ["ambient", ["atmosphere", "contemplative", "sonic_texture"]],
  ["dream pop", ["dreamy", "sonic_texture"]],
  ["shoegaze", ["dreamy", "sonic_texture"]],
  ["psychedelic", ["dreamy", "experimental"]],
  ["post rock", ["atmosphere", "slow_burn"]],
  ["instrumental", ["instrumental"]],
  ["house", ["rhythmic"]],
  ["techno", ["rhythmic", "intense"]],
  ["metal", ["intense"]],
  ["punk", ["intense", "freedom"]],
  ["hardcore", ["intense"]],
  ["slowcore", ["slow_burn", "melancholic"]],
  ["sadcore", ["melancholic"]],
  ["emo", ["melancholic"]],
  ["trip hop", ["atmosphere", "melancholic"]],
  ["downtempo", ["slow_burn", "atmosphere"]],
  ["chillwave", ["dreamy", "wistful"]],
  ["lo fi", ["intimate", "lofi"]],
  ["bedroom pop", ["intimate", "lofi"]],
  ["folk", ["intimate", "tender"]],
  ["singer songwriter", ["intimate"]],
  ["acoustic", ["intimate"]],
  ["ballad", ["love", "melancholic"]],
  ["soul", ["warm"]],
  ["r&b", ["love", "warm"]],
  ["contemporary r&b", ["love", "warm"]],
  ["neo soul", ["warm", "intimate"]],
  ["blues", ["melancholic"]],
  ["jazz", ["atmosphere"]],
  ["bossa nova", ["warm"]],
  ["city pop", ["wistful", "vintage", "city"]],
  ["synthwave", ["wistful", "vintage"]],
  ["disco", ["playful", "vintage", "rhythmic"]],
  ["dance", ["playful", "rhythmic"]],
  ["new wave", ["vintage"]],
  ["funk", ["playful", "rhythmic"]],
  ["baroque pop", ["lush"]],
  ["chamber pop", ["lush"]],
  ["art pop", ["experimental"]],
  ["art rock", ["experimental"]],
  ["experimental", ["experimental"]],
  ["avant garde", ["experimental"]],
  ["electronic", ["sonic_texture"]],
  ["idm", ["experimental", "sonic_texture"]],
  ["minimalism", ["minimal", "contemplative"]],
  ["minimal", ["minimal"]],
  ["classical", ["contemplative", "sonic_texture"]],
  ["soundtrack", ["atmosphere", "instrumental"]],
  ["new age", ["contemplative"]],
  ["gothic", ["unsettling", "dark"]],
  ["darkwave", ["unsettling", "melancholic"]],
  // performances and events (KOPIS genrenm, 서울시 CODENAME)
  ["뮤지컬", ["lush"]],
  ["오페라", ["lush"]],
  ["연극", ["nuanced_characters"]],
  ["클래식", ["contemplative", "sonic_texture"]],
  ["독주", ["intimate", "sonic_texture"]],
  ["독창", ["intimate", "sonic_texture"]],
  ["대중음악", ["sonic_texture"]],
  ["콘서트", ["sonic_texture"]],
  ["국악", ["history", "sonic_texture"]],
  ["무용", ["atmosphere"]],
  ["복합", ["experimental"]],
  ["서커스", ["playful"]],
  ["마술", ["playful"]],
];

for (const [label, tags] of GENRE_TAGS) {
  for (const key of tags) if (!TAG_BY_KEY[key]) throw new Error(`genre "${label}" points at unknown tag "${key}"`);
}

const RULES = GENRE_TAGS.map(([label, tags]) => ({ label, phrase: normalize(label), hangul: /[가-힣]/.test(label), tags }));

/** Tag keys a work's genre labels point at, each with the genre that gave it. Unknown genres give nothing. */
export function tagsFromGenres(genres: (string | null | undefined)[]): { key: string; genre: string }[] {
  const out = new Map<string, string>();
  for (const genre of genres) {
    if (!genre?.trim()) continue;
    const norm = ` ${normalize(genre)} `;
    for (const rule of RULES) {
      const hit = rule.hangul ? norm.includes(rule.phrase) : norm.includes(` ${rule.phrase} `);
      if (!hit) continue;
      for (const key of rule.tags) if (!out.has(key)) out.set(key, genre.trim());
    }
  }
  return [...out].map(([key, genre]) => ({ key, genre }));
}
