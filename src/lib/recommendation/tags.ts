/**
 * Lecta taste vocabulary. Internal keys are English snake_case; the UI shows the Korean label.
 * `synonyms` power the no-LLM path: free text (exhibition title, description, curator notes,
 * "why I liked it" lines) is matched against these phrases to produce tag keys.
 */
export type TagCategory = "MOOD" | "THEME" | "AESTHETIC" | "NARRATIVE" | "PACE" | "SETTING" | "FORM";

/** How the tag browser groups the vocabulary, in this order. */
export const TAG_CATEGORIES: { key: TagCategory; ko: string; en: string }[] = [
  { key: "MOOD", ko: "분위기", en: "Mood" },
  { key: "THEME", ko: "주제", en: "Theme" },
  { key: "NARRATIVE", ko: "좋았던 점", en: "Why it stays" },
  { key: "AESTHETIC", ko: "감각", en: "Look and sound" },
  { key: "SETTING", ko: "배경", en: "Setting" },
  { key: "FORM", ko: "형식", en: "Form" },
  { key: "PACE", ko: "호흡", en: "Pace" },
];

export interface TagDef {
  key: string;
  category: TagCategory;
  ko: string;
  en: string;
  synonyms: string[];
}

export const TAGS: TagDef[] = [
  // THEME
  { key: "memory", category: "THEME", ko: "기억", en: "memory", synonyms: ["memory", "memories", "remember", "remembering", "recollection", "기억", "추억", "회상", "메모리"] },
  { key: "longing", category: "THEME", ko: "그리움", en: "longing", synonyms: ["longing", "yearning", "unsaid", "그리움", "그리운", "갈망", "동경"] },
  { key: "love", category: "THEME", ko: "사랑", en: "love", synonyms: ["love", "romance", "romantic", "lovers", "사랑", "연애", "로맨스", "첫사랑", "짝사랑"] },
  { key: "solitude", category: "THEME", ko: "고독", en: "solitude", synonyms: ["solitude", "alone", "lonely", "loneliness", "quiet", "고독", "혼자", "외로움", "쓸쓸"] },
  { key: "loss", category: "THEME", ko: "상실", en: "loss", synonyms: ["loss", "lost", "absence", "상실", "잃어버린", "부재", "이별"] },
  { key: "grief", category: "THEME", ko: "애도", en: "grief", synonyms: ["grief", "mourning", "death", "dying", "애도", "슬픔", "죽음"] },
  { key: "identity", category: "THEME", ko: "정체성", en: "identity", synonyms: ["identity", "self", "who we are", "정체성", "자아", "나다움"] },
  { key: "belonging", category: "THEME", ko: "소속", en: "belonging", synonyms: ["belonging", "homeland", "소속", "고향", "익숙한"] },
  { key: "growing_up", category: "THEME", ko: "성장", en: "growing up", synonyms: ["growing up", "coming of age", "youth", "childhood", "adolescence", "성장", "청춘", "어린 시절", "유년"] },
  { key: "alienation", category: "THEME", ko: "소외", en: "alienation", synonyms: ["alienation", "estranged", "disconnection", "소외", "이방인"] },
  { key: "family", category: "THEME", ko: "가족", en: "family", synonyms: ["family", "father", "mother", "parent", "daughter", "son", "가족", "아버지", "어머니", "부모"] },
  { key: "friendship", category: "THEME", ko: "우정", en: "friendship", synonyms: ["friendship", "friends", "neighbors", "우정", "친구", "이웃", "동네"] },
  { key: "time", category: "THEME", ko: "시간", en: "time", synonyms: ["time", "last scene", "시간", "세월", "지나간"] },
  { key: "desire", category: "THEME", ko: "욕망", en: "desire", synonyms: ["desire", "passion", "욕망", "열정"] },
  { key: "everyday", category: "THEME", ko: "일상", en: "everyday life", synonyms: ["everyday", "daily", "ordinary", "routine", "일상", "평범한", "하루"] },
  { key: "history", category: "THEME", ko: "역사", en: "history", synonyms: ["history", "historical", "generations", "역사", "세대"] },
  { key: "migration", category: "THEME", ko: "이주", en: "migration", synonyms: ["migration", "immigrant", "diaspora", "abroad", "이주", "이민", "디아스포라", "이민자", "이주민"] },
  { key: "labor", category: "THEME", ko: "일과 노동", en: "work", synonyms: ["work life", "labor", "labour", "workers", "job", "office", "노동", "직장", "회사", "일터", "생계"] },
  { key: "class", category: "THEME", ko: "계급", en: "class", synonyms: ["poverty", "wealth", "inequality", "rich and poor", "계급", "가난", "빈부", "불평등", "social class", "working class"] },
  { key: "society", category: "THEME", ko: "사회", en: "society", synonyms: ["society", "social", "politics", "political", "사회", "정치", "제도"] },
  { key: "war", category: "THEME", ko: "전쟁", en: "war", synonyms: ["war", "wartime", "soldier", "battle", "전쟁", "전장", "군인", "참전"] },
  { key: "art_making", category: "THEME", ko: "예술과 창작", en: "making art", synonyms: ["artist", "making art", "creation", "painter", "writer", "musician", "예술가", "창작", "음악가"] },
  { key: "body", category: "THEME", ko: "몸", en: "the body", synonyms: ["illness", "disease", "aging", "신체", "질병", "노화"] },
  { key: "faith", category: "THEME", ko: "믿음", en: "faith", synonyms: ["faith", "religion", "god", "belief", "spiritual", "신앙", "종교", "믿음", "구원"] },
  { key: "womanhood", category: "THEME", ko: "여성의 삶", en: "women's lives", synonyms: ["women", "womanhood", "feminist", "sisterhood", "여성", "페미니즘", "자매"] },
  { key: "queer", category: "THEME", ko: "퀴어", en: "queer", synonyms: ["queer", "gay", "lesbian", "lgbt", "trans", "퀴어", "동성", "동성애"] },
  { key: "food", category: "THEME", ko: "음식", en: "food", synonyms: ["food", "cooking", "meal", "kitchen", "recipe", "음식", "요리", "식탁", "밥"] },
  { key: "technology", category: "THEME", ko: "기술과 미래", en: "technology", synonyms: ["technology", "ai", "robot", "internet", "기술", "인공지능", "로봇", "인터넷"] },
  { key: "freedom", category: "THEME", ko: "자유", en: "freedom", synonyms: ["freedom", "rebellion", "자유", "탈출", "해방", "반항"] },
  { key: "revenge", category: "THEME", ko: "복수", en: "revenge", synonyms: ["revenge", "vengeance", "복수", "응징"] },
  { key: "nature_bond", category: "THEME", ko: "자연과 사람", en: "people and nature", synonyms: ["nature", "animals", "ecology", "environment", "자연", "동물", "생태", "환경"] },
  // MOOD
  { key: "wistful", category: "MOOD", ko: "아련한", en: "wistful", synonyms: ["wistful", "nostalgic", "nostalgia", "아련", "향수", "노스탤지어"] },
  { key: "melancholic", category: "MOOD", ko: "우울한", en: "melancholic", synonyms: ["melancholy", "melancholic", "sad", "우울", "멜랑콜리", "서글픈"] },
  { key: "intimate", category: "MOOD", ko: "내밀한", en: "intimate", synonyms: ["intimate", "내밀", "친밀", "사적인"] },
  { key: "dreamy", category: "MOOD", ko: "몽환적인", en: "dreamy", synonyms: ["dreamy", "hazy", "soft focus", "몽환", "꿈같은", "흐릿한"] },
  { key: "warm", category: "MOOD", ko: "따뜻한", en: "warm", synonyms: ["warm", "warmth", "comforting", "따뜻", "온기", "다정"] },
  { key: "unsettling", category: "MOOD", ko: "불안한", en: "unsettling", synonyms: ["unsettling", "uneasy", "tense", "eerie", "불안", "섬뜩", "긴장"] },
  { key: "contemplative", category: "MOOD", ko: "사색적인", en: "contemplative", synonyms: ["contemplative", "reflective", "meditative", "thoughtful", "사색", "명상적", "성찰"] },
  { key: "tender", category: "MOOD", ko: "다정한", en: "tender", synonyms: ["tender", "gentle", "tenderness", "부드러운", "섬세한"] },
  { key: "playful", category: "MOOD", ko: "경쾌한", en: "playful", synonyms: ["playful", "funny", "witty", "humor", "경쾌", "유머", "재치"] },
  { key: "intense", category: "MOOD", ko: "강렬한", en: "intense", synonyms: ["intense", "powerful", "visceral", "explosive", "강렬", "격렬", "폭발적"] },
  { key: "cold", category: "MOOD", ko: "서늘한", en: "cold", synonyms: ["chilly", "icy", "detached", "clinical", "서늘", "차가운", "냉정"] },
  { key: "hopeful", category: "MOOD", ko: "희망적인", en: "hopeful", synonyms: ["hopeful", "uplifting", "healing", "hope", "희망", "위로", "힐링", "치유"] },
  { key: "absurd", category: "MOOD", ko: "기묘한", en: "absurd", synonyms: ["absurd", "surreal humor", "weird", "strange", "quirky", "기묘", "부조리", "괴상", "엉뚱"] },
  { key: "sensual", category: "MOOD", ko: "관능적인", en: "sensual", synonyms: ["sensual", "erotic", "sultry", "관능", "에로틱"] },
  { key: "epic", category: "MOOD", ko: "웅장한", en: "epic", synonyms: ["epic", "sweeping", "majestic", "웅장", "장대", "대서사"] },
  { key: "cozy", category: "MOOD", ko: "아늑한", en: "cozy", synonyms: ["cozy", "cosy", "comfort", "homey", "아늑", "포근", "편안"] },
  { key: "dark", category: "MOOD", ko: "어두운", en: "dark", synonyms: ["dark", "bleak", "grim", "noir", "어두운", "암울", "음울", "느와르"] },
  { key: "elated", category: "MOOD", ko: "벅찬", en: "elated", synonyms: ["euphoric", "elated", "joyful", "exhilarating", "벅찬", "환희", "신나는", "짜릿"] },
  // AESTHETIC
  { key: "minimal", category: "AESTHETIC", ko: "미니멀", en: "minimal", synonyms: ["minimal", "sparse", "미니멀", "절제된 화면", "간결"] },
  { key: "lush", category: "AESTHETIC", ko: "풍성한", en: "lush", synonyms: ["lush", "saturated", "lavish", "풍성", "화려"] },
  { key: "vintage", category: "AESTHETIC", ko: "빈티지", en: "vintage", synonyms: ["vintage", "retro", "빈티지", "레트로", "시대극", "period piece", "period drama"] },
  { key: "experimental", category: "AESTHETIC", ko: "실험적인", en: "experimental", synonyms: ["experimental", "avant-garde", "fragmented", "실험적", "파편적"] },
  { key: "naturalistic", category: "AESTHETIC", ko: "자연주의적인", en: "naturalistic", synonyms: ["naturalistic", "realist", "realistic", "자연주의", "사실적"] },
  { key: "cinematic", category: "AESTHETIC", ko: "영상미", en: "cinematic", synonyms: ["cinematic", "cinematography", "beautiful shots", "visuals", "영상미", "미장센", "화면이 아름다운", "촬영"] },
  { key: "monochrome", category: "AESTHETIC", ko: "흑백", en: "black and white", synonyms: ["black and white", "monochrome", "b&w", "흑백", "모노크롬"] },
  { key: "surreal", category: "AESTHETIC", ko: "초현실적인", en: "surreal", synonyms: ["surreal", "surrealist", "uncanny", "magical realism", "초현실", "마술적 사실주의", "기이한"] },
  { key: "lofi", category: "AESTHETIC", ko: "로파이", en: "lo-fi", synonyms: ["lo fi", "lofi", "lo-fi", "handmade", "diy", "로파이", "홈레코딩", "손으로 만든"] },
  { key: "colorful", category: "AESTHETIC", ko: "색감이 좋은", en: "colourful", synonyms: ["colorful", "colourful", "vivid", "pastel", "neon", "색감", "알록달록", "파스텔", "네온"] },
  { key: "stylish", category: "AESTHETIC", ko: "세련된", en: "stylish", synonyms: ["stylish", "chic", "sleek", "elegant", "세련", "시크", "우아", "감각적"] },
  // NARRATIVE (the "why I liked it" layer)
  { key: "restrained_expression", category: "NARRATIVE", ko: "절제된 표현", en: "restrained expression", synonyms: ["restrained", "understated", "unsaid", "subtle", "quiet emotion", "절제", "말하지 않은", "담담", "대사가 적은", "침묵"] },
  { key: "lingering_emotion", category: "NARRATIVE", ko: "오래 남는 여운", en: "lingering emotion", synonyms: ["lingering", "lingers", "haunting", "afterglow", "여운", "오래 남는", "잔상"] },
  { key: "nuanced_characters", category: "NARRATIVE", ko: "입체적인 인물", en: "nuanced characters", synonyms: ["nuanced characters", "complex characters", "입체적", "인물", "캐릭터"] },
  { key: "atmosphere", category: "NARRATIVE", ko: "분위기", en: "atmosphere", synonyms: ["atmosphere", "atmospheric", "mood", "분위기", "공기감"] },
  { key: "poetic_prose", category: "NARRATIVE", ko: "시적인 문장", en: "poetic prose", synonyms: ["poetic", "prose", "lyrical", "시적", "문장", "서정"] },
  { key: "sonic_texture", category: "NARRATIVE", ko: "소리의 질감", en: "sonic texture", synonyms: ["sonic", "sound", "texture", "soundtrack", "소리", "사운드", "음색"] },
  { key: "ambiguity", category: "NARRATIVE", ko: "해석의 여지", en: "ambiguity", synonyms: ["ambiguity", "ambiguous", "open ending", "mystery", "모호", "열린 결말", "해석의 여지"] },
  { key: "twist", category: "NARRATIVE", ko: "반전", en: "twist", synonyms: ["twist", "plot twist", "reveal", "반전", "뒤통수"] },
  { key: "great_dialogue", category: "NARRATIVE", ko: "대사가 좋은", en: "great dialogue", synonyms: ["dialogue", "witty", "conversation", "대사", "말맛", "티키타카"] },
  { key: "ensemble", category: "NARRATIVE", ko: "군상극", en: "ensemble", synonyms: ["ensemble", "many characters", "interwoven", "군상극", "여러 인물", "얽히는"] },
  { key: "worldbuilding", category: "NARRATIVE", ko: "세계관", en: "worldbuilding", synonyms: ["worldbuilding", "world building", "universe", "lore", "세계관"] },
  { key: "lyrics", category: "NARRATIVE", ko: "가사가 좋은", en: "lyrics", synonyms: ["lyrics", "songwriting", "lyricism", "가사", "노랫말", "작사"] },
  { key: "slow_burn", category: "PACE", ko: "느린 호흡", en: "slow burn", synonyms: ["slow", "slow burn", "unhurried", "느린", "잔잔"] },
  { key: "fast_paced", category: "PACE", ko: "빠른 전개", en: "fast paced", synonyms: ["fast paced", "gripping", "page turner", "binge", "빠른 전개", "속도감", "정주행"] },
  { key: "rhythmic", category: "PACE", ko: "리듬감 있는", en: "rhythmic", synonyms: ["rhythmic", "groove", "groovy", "danceable", "리듬", "그루브", "춤추고 싶은"] },
  { key: "long_haul", category: "PACE", ko: "긴 호흡의 대작", en: "long haul", synonyms: ["doorstopper", "saga", "multi generational", "대작", "긴 호흡", "대하소설"] },
  { key: "episodic", category: "PACE", ko: "짧게 끊어 보는", en: "episodic", synonyms: ["episodic", "vignettes", "short chapters", "에피소드", "옴니버스", "짧은 이야기"] },
  // SETTING (where and when it happens, or where it takes you)
  { key: "city", category: "SETTING", ko: "도시", en: "city", synonyms: ["city", "urban", "metropolis", "streets", "seoul", "tokyo", "new york", "도시", "서울", "도쿄"] },
  { key: "sea", category: "SETTING", ko: "바다", en: "the sea", synonyms: ["sea", "ocean", "beach", "island", "coast", "바다", "해변", "바닷가"] },
  { key: "countryside", category: "SETTING", ko: "시골과 자연", en: "countryside", synonyms: ["countryside", "rural", "village", "forest", "mountain", "farm", "시골", "마을", "숲"] },
  { key: "night", category: "SETTING", ko: "밤", en: "night", synonyms: ["night", "midnight", "late night", "nocturnal", "밤", "새벽", "한밤", "심야", "한밤중"] },
  { key: "summer", category: "SETTING", ko: "여름", en: "summer", synonyms: ["summer", "summertime", "heat", "여름", "한여름"] },
  { key: "winter", category: "SETTING", ko: "겨울", en: "winter", synonyms: ["winter", "snow", "christmas", "겨울", "크리스마스"] },
  { key: "rain", category: "SETTING", ko: "비 오는 날", en: "rain", synonyms: ["rain", "rainy", "storm", "monsoon", "비 오는", "장마", "빗소리"] },
  { key: "on_the_road", category: "SETTING", ko: "여행과 길 위", en: "on the road", synonyms: ["journey", "travel", "trip", "on the road", "road trip", "여행", "길 위", "떠나는"] },
  { key: "home_interior", category: "SETTING", ko: "집 안", en: "at home", synonyms: ["house", "apartment", "domestic", "집 안", "방 안", "아파트"] },
  { key: "school", category: "SETTING", ko: "학교", en: "school", synonyms: ["school", "campus", "university", "classroom", "학교", "캠퍼스", "교실", "대학생", "대학 시절"] },
  { key: "past_era", category: "SETTING", ko: "지나간 시대", en: "another era", synonyms: ["1980s", "1990s", "80s", "90s", "period piece", "the past", "80년대", "90년대", "그 시절"] },
  { key: "outer_space", category: "SETTING", ko: "우주", en: "outer space", synonyms: ["outer space", "planet", "galaxy", "astronaut", "우주", "행성", "은하"] },
  // FORM (how it is made or told)
  { key: "road_movie", category: "FORM", ko: "로드무비", en: "road movie", synonyms: ["road movie", "로드무비"] },
  { key: "coming_of_age_story", category: "FORM", ko: "성장담", en: "coming-of-age story", synonyms: ["coming of age story", "bildungsroman", "성장담", "성장 영화", "성장 소설"] },
  { key: "documentary_form", category: "FORM", ko: "다큐멘터리", en: "documentary", synonyms: ["documentary", "docu", "non fiction", "nonfiction", "다큐", "다큐멘터리", "논픽션"] },
  { key: "true_story", category: "FORM", ko: "실화", en: "true story", synonyms: ["true story", "based on a true story", "real events", "biopic", "memoir", "실화", "실제 사건", "회고록"] },
  { key: "essay_letter", category: "FORM", ko: "에세이와 편지", en: "essay and letters", synonyms: ["essay", "letters", "diary", "epistolary", "에세이", "편지", "일기", "산문"] },
  { key: "short_form", category: "FORM", ko: "단편", en: "short form", synonyms: ["short stories", "short film", "anthology", "단편", "단편집", "소품"] },
  { key: "concept_album", category: "FORM", ko: "콘셉트 앨범", en: "concept album", synonyms: ["concept album", "song cycle", "콘셉트 앨범", "한 편의 이야기 같은 앨범"] },
  { key: "instrumental", category: "FORM", ko: "연주곡", en: "instrumental", synonyms: ["instrumental", "no vocals", "연주곡", "가사 없는", "OST"] },
  { key: "nonlinear", category: "FORM", ko: "비선형 서사", en: "non-linear", synonyms: ["non linear", "nonlinear", "flashback", "fragmented timeline", "비선형", "플래시백", "시간이 뒤섞인"] },
  { key: "genre_mystery", category: "FORM", ko: "미스터리", en: "mystery", synonyms: ["whodunit", "detective", "mystery novel", "추리", "탐정", "미스터리"] },
  { key: "speculative", category: "FORM", ko: "SF와 판타지", en: "sci-fi and fantasy", synonyms: ["science fiction", "sci fi", "scifi", "fantasy", "dystopia", "SF", "공상과학", "판타지", "디스토피아"] },
  { key: "animated", category: "FORM", ko: "애니메이션", en: "animation", synonyms: ["animation", "animated", "anime", "stop motion", "애니메이션", "애니", "스톱모션"] },
  { key: "black_comedy", category: "FORM", ko: "블랙코미디", en: "black comedy", synonyms: ["black comedy", "dark comedy", "satire", "블랙코미디", "풍자"] },
];

export const TAG_BY_KEY: Record<string, TagDef> = Object.fromEntries(TAGS.map((t) => [t.key, t]));

export function tagLabel(key: string): string {
  return TAG_BY_KEY[key]?.ko ?? key;
}

/** Normalize text for matching: lowercase, collapse whitespace and punctuation. */
export function normalize(text: string): string {
  return text.toLowerCase().replace(/[_\-–—.,!?;:()"'“”‘’/]+/g, " ").replace(/\s+/g, " ").trim();
}

export interface TextTagMatch {
  key: string;
  phrase: string;
}

/**
 * What may follow a short Korean word in the same 어절 for it to still be that word: a plural or honorific,
 * then up to two particles or endings (기억이, 부모님과, 혼자만의, 불안감이, 아련한, 몽환적인, 절제된). Anything else
 * makes it part of a longer word, which is why 하루 does not match 하루키 and 집 does not match 집착.
 * -스러운 and -히 are left out: they turn 자연 into 자연스러운 and 자연히, which are not about nature.
 */
const KOREAN_ENDINGS = [
  "은", "는", "이", "가", "을", "를", "의", "에", "에서", "에게", "께", "와", "과", "도", "만", "로", "으로", "처럼", "보다", "까지", "부터",
  "조차", "마저", "이나", "나", "이란", "란", "이라는", "라는", "이며", "며", "이고", "고", "이다", "다", "였다", "이었다", "인", "이던",
  "이었던", "던", "서", "랑", "이랑", "이라서", "라서", "이라고", "라고", "이라도", "라도", "이라면", "라면", "이지만", "지만", "였던", "이어서", "여서",
  "한", "하게", "함", "하다", "하고", "하며", "하던", "했던", "하는", "해", "해서", "했다", "한다",
  "된", "되는", "되어", "되고", "됐다", "적", "적인", "적으로", "적이",
].join("|");
const KOREAN_ENDING = new RegExp(`^(?:들|님|감)?(?:${KOREAN_ENDINGS})?(?:${KOREAN_ENDINGS})?$`);

type Matcher = { key: string; raw: string; words: string[]; hangul: boolean };

// In prose, keys are matched by name only when they are phrases ("lingering_emotion"): a one-word key such as
// "class" or "cold" is too common a word to count as a mention there, so those tags match through their synonyms.
// What a person types is read with the names as well (see extractIntentTags).
const MATCHERS: Matcher[][] = TAGS.map((tag) =>
  [...(tag.key.includes("_") ? [tag.key.replace(/_/g, " ")] : []), ...tag.synonyms]
    .map((raw) => ({ key: tag.key, raw, words: tokens(raw), hangul: /[가-힣]/.test(raw) }))
    .filter((m) => m.words.length > 0),
);

function tokens(text: string): string[] {
  return normalize(text).split(/[^\p{L}\p{N}&]+/u).filter(Boolean);
}

/** A Korean word matches the start of an 어절; one of one or two syllables only when what follows is an ending. */
function koreanWordAt(token: string, word: string): boolean {
  if (!token.startsWith(word)) return false;
  return word.length >= 3 || KOREAN_ENDING.test(token.slice(word.length));
}

function matchesAt(words: string[], hangul: boolean, text: string[], i: number): boolean {
  const last = words.length - 1;
  for (let j = 0; j < last; j++) if (text[i + j] !== words[j]) return false;
  const token = text[i + last];
  if (token === undefined) return false;
  return hangul ? koreanWordAt(token, words[last]) : token === words[last];
}

/** Where the phrase starts in the text, skipping words an earlier match took; -1 if nowhere. */
function findAt(m: Matcher, text: string[], taken?: boolean[]): number {
  return text.findIndex((_, i) => (!taken || m.words.every((_, j) => !taken[i + j])) && matchesAt(m.words, m.hangul, text, i));
}

/**
 * Dictionary/synonym extraction for prose (no LLM): synopses, curation descriptions, notes. Returns each matched
 * tag once with the phrase that matched. Phrases match whole words. Korean is agglutinative, so a Korean word may
 * carry a particle or an ending (see KOREAN_ENDING) but never sits inside another word.
 * For what a person types to ask for a tag (a search, a reason), use extractIntentTags.
 */
export function extractTagsFromText(text: string | null | undefined): TextTagMatch[] {
  if (!text) return [];
  const words = tokens(text);
  const out: TextTagMatch[] = [];
  for (const matchers of MATCHERS) {
    const hit = matchers.find((m) => findAt(m, words) >= 0);
    if (hit) out.push({ key: hit.key, phrase: hit.raw });
  }
  return out;
}

// Every name a tag goes by: its key and the Korean and English labels people see. Longest first, so that
// "긴 호흡의 대작" is read before anything inside it.
const LABELS: Matcher[] = TAGS.flatMap((tag) =>
  [...new Set([tag.key.replace(/_/g, " "), tag.ko, tag.en])]
    .map((raw) => ({ key: tag.key, raw, words: tokens(raw), hangul: /[가-힣]/.test(raw) }))
    .filter((m) => m.words.length > 0),
).sort((a, b) => b.words.length - a.words.length || b.raw.length - a.raw.length);

/**
 * Tag extraction for what a person types to ask for a tag: a search query, a "why I liked it" line.
 * A tag's own name or label always counts, even a common word like "cold" that prose matching ignores, and
 * the words it covers are not read again as a synonym of another tag: "다정한" is tender, not warm through 다정.
 * Synonyms then match the remaining words as in extractTagsFromText.
 */
export function extractIntentTags(text: string | null | undefined): TextTagMatch[] {
  if (!text) return [];
  const words = tokens(text);
  const taken = words.map(() => false);
  const found = new Map<string, string>();
  for (const m of LABELS) {
    for (let i = findAt(m, words, taken); i >= 0; i = findAt(m, words, taken)) {
      m.words.forEach((_, j) => (taken[i + j] = true));
      if (!found.has(m.key)) found.set(m.key, m.raw);
    }
  }
  for (const matchers of MATCHERS) {
    if (found.has(matchers[0]?.key)) continue;
    const hit = matchers.find((m) => findAt(m, words, taken) >= 0);
    if (hit) found.set(hit.key, hit.raw);
  }
  return TAGS.filter((t) => found.has(t.key)).map((t) => ({ key: t.key, phrase: found.get(t.key)! }));
}

/** Accepts keys ("lingering_emotion") or free phrases ("understated dialogue") and returns tag keys. */
export function resolveReasons(reasons: string[] | undefined): TextTagMatch[] {
  if (!reasons?.length) return [];
  const seen = new Map<string, TextTagMatch>();
  for (const r of reasons) {
    if (TAG_BY_KEY[r]) {
      if (!seen.has(r)) seen.set(r, { key: r, phrase: r });
      continue;
    }
    for (const m of extractIntentTags(r)) if (!seen.has(m.key)) seen.set(m.key, { key: m.key, phrase: r });
  }
  return [...seen.values()];
}
