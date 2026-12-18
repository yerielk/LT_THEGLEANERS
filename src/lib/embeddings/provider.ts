import { loadLocalModel } from "./local-model";

export interface Embedder { model: string; embed(texts: string[]): Promise<number[][]>; }   // unit-normalised vectors, same length each

// multilingual-e5-small: Korean sentences stay apart after centring (see reason-vectors.ts); MiniLM clustered them around a few hub sentences
export const DEFAULT_LOCAL_MODEL = "Xenova/multilingual-e5-small";

export function normalise(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return n === 0 ? v.slice() : v.map((x) => x / n);
}

function httpEmbedder(url: string, model: string, fetchFn: typeof fetch): Embedder {
  return {
    model,
    async embed(texts) {
      if (texts.length === 0) return [];
      const res = await fetchFn(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, input: texts }) });
      if (!res.ok) throw new Error(`embedding endpoint answered ${res.status}`);
      const body = (await res.json()) as { embeddings?: unknown };
      const rows = body.embeddings;
      if (!Array.isArray(rows) || rows.length !== texts.length) throw new Error("embedding endpoint returned a malformed response");
      const dim = Array.isArray(rows[0]) ? (rows[0] as unknown[]).length : 0;
      return rows.map((r) => {
        if (!Array.isArray(r) || r.length === 0 || r.length !== dim || r.some((x) => typeof x !== "number" || !Number.isFinite(x))) {
          throw new Error("embedding endpoint returned a malformed vector");
        }
        return normalise(r as number[]);
      });
    },
  };
}

/** LECTA_EMBEDDING_URL → HTTP embedder ({model,input} → {embeddings}); else LECTA_EMBEDDING_LOCAL=1 → local ONNX model (LECTA_EMBEDDING_MODEL, cache LECTA_MODEL_CACHE || ".data/models"); else null. */
export async function getEmbedder(
  env: Partial<NodeJS.ProcessEnv> = process.env,
  deps: { fetch?: typeof fetch; loadLocal?: (model: string, cacheDir: string) => Promise<Embedder> } = {},
): Promise<Embedder | null> {
  const url = env.LECTA_EMBEDDING_URL;
  if (url) return httpEmbedder(url, env.LECTA_EMBEDDING_MODEL || "default", deps.fetch ?? fetch);
  if (env.LECTA_EMBEDDING_LOCAL === "1") {
    const load = deps.loadLocal ?? loadLocalModel;
    return load(env.LECTA_EMBEDDING_MODEL || DEFAULT_LOCAL_MODEL, env.LECTA_MODEL_CACHE || ".data/models");
  }
  return null;
}
