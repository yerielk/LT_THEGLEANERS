import type { Embedder } from "../../src/lib/embeddings/provider";

const DIM = 8;

function bucket(word: string): number {
  let h = 0;
  for (const ch of word) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return h % DIM;
}

/** Deterministic 8-dim word-hash bucket vector, unit-normalised. */
export const fakeEmbedder: Embedder = {
  model: "fake-8",
  async embed(texts) {
    return texts.map((t) => {
      const v = new Array<number>(DIM).fill(0);
      for (const w of t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)) v[bucket(w)] += 1;
      const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
      return v.map((x) => x / n);
    });
  },
};
