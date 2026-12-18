import type { Embedder } from "./provider";

const BATCH = 16;

/** Loads an ONNX sentence model. Only scripts reach this; the specifier is a variable so bundlers never trace it. */
export async function loadLocalModel(model: string, cacheDir: string): Promise<Embedder> {
  const mod = "@huggingface/transformers";
  const { pipeline, env } = await import(mod);
  env.cacheDir = cacheDir;
  const extractor = await pipeline("feature-extraction", model, { dtype: "q8" });
  return {
    model,
    async embed(texts: string[]) {
      const out: number[][] = [];
      for (let i = 0; i < texts.length; i += BATCH) {
        const tensor = await extractor(texts.slice(i, i + BATCH), { pooling: "mean", normalize: true });
        out.push(...(tensor.tolist() as number[][]));
      }
      return out;
    },
  };
}
