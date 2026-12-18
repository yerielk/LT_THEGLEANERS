import { describe, it, expect, afterEach, vi } from "vitest";
import { BATCH_SIZE, BOOK_GENRE_MODEL, bookGenreAvailable, classifyBooks, type GenreClient } from "../src/lib/services/book-genres";
import { genresFor } from "../src/lib/genres";

const books = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `b${i}`, title: `title ${i}`, creator: "someone", synopsis: i % 2 ? null : "s" }));

/** A client that answers each request with the given function's books, and records the requests. */
function fakeClient(answer: (ids: string[], call: number) => unknown) {
  const requests: any[] = [];
  const client: GenreClient = {
    messages: {
      create: (async (params: any) => {
        requests.push(params);
        const ids = (JSON.parse(params.messages[0].content) as { id: string }[]).map((b) => b.id);
        return { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name: "set_book_genres", input: { books: answer(ids, requests.length - 1) } }] };
      }) as any,
    },
  };
  return { client, requests };
}

describe("classifyBooks", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sends 50 books per request and merges the answers", async () => {
    const { client, requests } = fakeClient((ids) => ids.map((id) => ({ id, genres: ["소설"] })));
    const out = await classifyBooks(books(120), { client });
    expect(requests.map((r) => JSON.parse(r.messages[0].content).length)).toEqual([BATCH_SIZE, BATCH_SIZE, 20]);
    expect(out.size).toBe(120);
    expect(out.get("b119")).toEqual(["소설"]);
  });

  it("offers one tool whose genre enum is exactly the book genre names, and does not force tool_choice", async () => {
    const { client, requests } = fakeClient(() => []);
    await classifyBooks(books(1), { client });
    const [req] = requests;
    expect(req.tools).toHaveLength(1);
    expect(req.tools[0].name).toBe("set_book_genres");
    expect(req.tools[0].input_schema.properties.books.items.properties.genres.items.enum).toEqual(genresFor("BOOK").map((g) => g.ko));
    // claude-sonnet-5-5 answers 400 to a forced tool_choice
    expect(req.tool_choice).toEqual({ type: "auto" });
    expect(req.system).toContain("set_book_genres");
  });

  it("drops unknown labels, unknown ids and repeats, caps at 3, and leaves skipped books out", async () => {
    const { client } = fakeClient(() => [
      { id: "b0", genres: ["소설", "SF", "SF", "판타지", "로맨스"] },
      { id: "b1", genres: ["Fantasy", "역사 소설"] },
      { id: "nope", genres: ["소설"] },
      { id: "b2", genres: ["미스터리", "없는장르"] },
    ]);
    const out = await classifyBooks(books(4), { client });
    expect(out.get("b0")).toEqual(["소설", "SF", "판타지"]);
    expect(out.has("b1")).toBe(false); // nothing valid left
    expect(out.has("nope")).toBe(false);
    expect(out.get("b2")).toEqual(["미스터리"]);
    expect(out.has("b3")).toBe(false); // skipped by the model
  });

  it("does not accept an id from another batch", async () => {
    const { client } = fakeClient((_ids, call) => (call === 0 ? [{ id: "b60", genres: ["소설"] }] : []));
    expect((await classifyBooks(books(70), { client })).size).toBe(0);
  });

  it("uses claude-sonnet-5-5 whatever ANTHROPIC_MODEL says, and an explicit model first", async () => {
    vi.stubEnv("ANTHROPIC_MODEL", "claude-from-env");
    const a = fakeClient(() => []);
    await classifyBooks(books(1), { client: a.client });
    expect(a.requests[0].model).toBe("claude-sonnet-5-5");
    expect(BOOK_GENRE_MODEL).toBe("claude-sonnet-5-5");

    const c = fakeClient(() => []);
    await classifyBooks(books(1), { client: c.client, model: "claude-haiku-5-5" });
    expect(c.requests[0].model).toBe("claude-haiku-5-5");
  });

  it("throws when the answer has no tool call", async () => {
    const client: GenreClient = { messages: { create: (async () => ({ stop_reason: "refusal", content: [{ type: "text", text: "no" }] })) as any } };
    await expect(classifyBooks(books(1), { client })).rejects.toThrow(/set_book_genres/);
  });

  it("is available only with ANTHROPIC_API_KEY", () => {
    expect(bookGenreAvailable({})).toBe(false);
    expect(bookGenreAvailable({ ANTHROPIC_API_KEY: "k" })).toBe(true);
  });
});
