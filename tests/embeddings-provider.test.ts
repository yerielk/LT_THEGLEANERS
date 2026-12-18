import { describe, it, expect } from "vitest";
import { getEmbedder, normalise, DEFAULT_LOCAL_MODEL } from "../src/lib/embeddings/provider";

describe("embedding provider", () => {
  it("returns null with no configuration", async () => { expect(await getEmbedder({})).toBeNull(); });

  it("uses the HTTP endpoint and normalises", async () => {
    const fetch = async () => new Response(JSON.stringify({ embeddings: [[3, 4]] }));
    const e = (await getEmbedder({ LECTA_EMBEDDING_URL: "http://x/embed", LECTA_EMBEDDING_MODEL: "m" }, { fetch: fetch as never }))!;
    expect(e.model).toBe("m");
    expect(await e.embed(["a"])).toEqual([[0.6, 0.8]]);
  });

  it("fails loudly on a malformed HTTP response", async () => {
    const wrongCount = async () => new Response(JSON.stringify({ embeddings: [[1]] }));
    const e = (await getEmbedder({ LECTA_EMBEDDING_URL: "http://x/embed" }, { fetch: wrongCount as never }))!;
    await expect(e.embed(["a", "b"])).rejects.toThrow();
    const noKey = async () => new Response(JSON.stringify({ nope: 1 }));
    const e2 = (await getEmbedder({ LECTA_EMBEDDING_URL: "http://x/embed" }, { fetch: noKey as never }))!;
    await expect(e2.embed(["a"])).rejects.toThrow();
    const http500 = async () => new Response("boom", { status: 500 });
    const e3 = (await getEmbedder({ LECTA_EMBEDDING_URL: "http://x/embed" }, { fetch: http500 as never }))!;
    await expect(e3.embed(["a"])).rejects.toThrow();
  });

  it("prefers HTTP over local", async () => {
    let called = false;
    const loadLocal = async (model: string) => { called = true; return { model, embed: async () => [] }; };
    const fetch = async () => new Response(JSON.stringify({ embeddings: [[1, 0]] }));
    const e = (await getEmbedder({ LECTA_EMBEDDING_URL: "http://x", LECTA_EMBEDDING_LOCAL: "1" }, { fetch: fetch as never, loadLocal }))!;
    await e.embed(["a"]);
    expect(called).toBe(false);
  });

  it("passes model and cache dir to the local loader", async () => {
    let got: string[] = [];
    const loadLocal = async (model: string, dir: string) => { got = [model, dir]; return { model, embed: async (t: string[]) => t.map(() => [1, 0]) }; };
    const e = (await getEmbedder({ LECTA_EMBEDDING_LOCAL: "1" }, { loadLocal }))!;
    expect(e.model).toBe(DEFAULT_LOCAL_MODEL);
    expect(got).toEqual([DEFAULT_LOCAL_MODEL, ".data/models"]);
  });

  it("normalise leaves a zero vector alone", () => { expect(normalise([0, 0])).toEqual([0, 0]); });
});
