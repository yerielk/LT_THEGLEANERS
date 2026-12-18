/**
 * Korean particles after a word: 은/는, 이/가, 을/를, 와/과, 으로/로. Hangul decides by its final consonant; a digit by how
 * it is read (0 영, 1 일, 3 삼, 6 육, 7 칠, 8 팔 end in a consonant); Latin by its last letter, where m, n, l and ng keep a
 * final consonant in Korean (film, Rain, Soul, Breaking, People) and the rest take a vowel (Bad is 배드, Kid A is 키드 에이).
 * Trailing quotes, brackets and punctuation are skipped, so `josa('"가족."', "와/과")` looks at 족.
 */
export type Josa = "은/는" | "이/가" | "을/를" | "와/과" | "으로/로";

const TRAILING = /[\s"'”’」』)\]}.,!?…]+$/u;

/** True when the word is read with a final consonant (받침); null when there is no letter to decide by. */
export function endsWithBatchim(word: string): boolean | null {
  const w = word.replace(TRAILING, "");
  const ch = w[w.length - 1];
  if (!ch) return null;
  const code = ch.codePointAt(0)!;
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
  if (/[0-9]/.test(ch)) return "013678".includes(ch);
  if (/[a-z]/i.test(ch)) {
    // a silent final e reads with the letter before it: People 피플, Time 타임, Love 러브
    const stem = /[^aeiou]e$/i.test(w) ? w.slice(0, -1) : w;
    return /ng$/i.test(stem) || /[mnl]$/i.test(stem);
  }
  return null;
}

/** The particle alone, e.g. josa("가족", "와/과") is "과". With no letter to decide by, the vowel form (는, 가, 를, 와, 로). */
const FORMS: Record<Josa, { batchim: string; vowel: string }> = {
  "은/는": { batchim: "은", vowel: "는" },
  "이/가": { batchim: "이", vowel: "가" },
  "을/를": { batchim: "을", vowel: "를" },
  "와/과": { batchim: "과", vowel: "와" },
  "으로/로": { batchim: "으로", vowel: "로" },
};

export function josa(word: string, kind: Josa): string {
  const { batchim: consonant, vowel } = FORMS[kind];
  const batchim = endsWithBatchim(word);
  if (kind === "으로/로") {
    // ㄹ final takes 로, like a vowel
    const w = word.replace(TRAILING, "");
    const code = w.codePointAt(w.length - 1) ?? 0;
    const isHangul = code >= 0xac00 && code <= 0xd7a3;
    if (isHangul && (code - 0xac00) % 28 === 8) return vowel;
  }
  return batchim ? consonant : vowel;
}

/** The word with its particle: withJosa("가족", "와/과") is "가족과". */
export function withJosa(word: string, kind: Josa): string {
  return word + josa(word, kind);
}
