/**
 * The MCP tools as an agent sees them: a real MCP client talks to buildServer() over an in-memory transport,
 * on a fresh PGlite database. Outside catalogs are fakes, so nothing here touches the network.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { freshDb, anon } from "./helpers";
import { buildServer, TOOL_NAMES } from "../mcp/tools";
import { DEMO_USER } from "../src/lib/data/catalog";
import type { Actor } from "../src/lib/services/actor";
import { LectaError } from "../src/lib/services/errors";
import { getExhibition, listFeatured } from "../src/lib/services/exhibitions";
import { createCuration } from "../src/lib/services/curation-editor";
import { resolveWorkRequest } from "../src/lib/services/work-requests";
import { createShelf, toggleSave } from "../src/lib/services/library";
import { resetRateLimits } from "../src/lib/rate-limit";
import { maxRequestYear } from "../src/lib/services/work-requests";
import { replaceWikidataLinks } from "../src/lib/services/lineage";
import { getDb } from "../src/lib/db";
import { stamp, type ExternalProvider, type ExternalWork } from "../src/lib/external/types";

const agent: Actor = { userId: DEMO_USER.id, kind: "agent", label: "agent (demo)" };

const murder: ExternalWork = {
  ...stamp("TMDB", new Date("2026-12-01T00:00:00.000Z")),
  externalId: "movie:11423", medium: "FILM", title: "살인의 추억", originalTitle: "Memories of Murder", creator: "봉준호", releaseYear: 2003,
  synopsis: "Two detectives in a 1986 farming town hunt a serial killer with little more than instinct.", artwork: null, sourceUrl: "https://www.themoviedb.org/movie/11423",
};
const tmdb: ExternalProvider = {
  source: "TMDB",
  media: ["FILM", "SERIES"],
  search: async () => [murder],
  lookup: async (id) => (id === murder.externalId ? murder : null),
};
const broken: ExternalProvider = {
  source: "KAKAO_BOOK",
  media: ["BOOK"],
  search: async () => { throw new LectaError("SERVICE_UNAVAILABLE", "Kakao book search is not configured", false); },
  lookup: async () => null,
};

async function connect(actor: Actor, clientIp?: string) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await buildServer(actor, { providers: [tmdb, broken], clientIp }).connect(serverSide);
  const client = new Client({ name: "mcp-tools-test", version: "0.0.0" });
  await client.connect(clientSide);
  return client;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ data: any; isError: boolean }> {
  const res = await client.callTool({ name, arguments: args });
  return { data: res.structuredContent, isError: !!res.isError };
}

beforeEach(async () => { await freshDb(); resetRateLimits(); });

describe("MCP tools", () => {
  it("lists every tool, with the new ones", async () => {
    const { tools } = await (await connect(anon)).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort());
  });

  it("search_curations finds public curations by keyword and links to them", async () => {
    const client = await connect(anon);
    const all = await call(client, "search_curations", {});
    expect(all.isError).toBe(false);
    expect(all.data.curations.length).toBeGreaterThan(0);
    const first = all.data.curations[0];
    expect(first.url).toContain(`/exhibitions/${first.id}`);

    const hit = await call(client, "search_curations", { query: first.works[0].title, limit: 20 });
    expect(hit.data.curations.map((c: { id: string }) => c.id)).toContain(first.id);
    expect(hit.data.curations.find((c: { id: string }) => c.id === first.id).matched).toContain("work");

    const none = await call(client, "search_curations", { query: "zzqqxx-nothing" });
    expect(none.data).toMatchObject({ curations: [], total: 0 });
  });

  it("search_external_works returns outside works and reports a failing source without failing", async () => {
    const res = await call(await connect(anon), "search_external_works", { query: "살인의 추억" });
    expect(res.isError).toBe(false);
    expect(res.data.works).toHaveLength(1);
    expect(res.data.works[0]).toMatchObject({ source: "TMDB", externalId: "movie:11423", title: "살인의 추억", attribution: expect.stringContaining("TMDB") });
    expect(res.data.failedSources).toEqual([expect.objectContaining({ source: "KAKAO_BOOK", code: "SERVICE_UNAVAILABLE" })]);
  });

  it("search_external_works is limited per caller, like the web's outside search", async () => {
    const client = await connect(anon, "203.0.113.7");
    for (let i = 0; i < 20; i++) expect((await call(client, "search_external_works", { query: "살인의 추억" })).isError).toBe(false);
    const limited = await call(client, "search_external_works", { query: "살인의 추억" });
    expect(limited.data.error).toMatchObject({ code: "RATE_LIMITED", retryable: true });
    // another caller has its own budget
    expect((await call(await connect(anon, "203.0.113.8"), "search_external_works", { query: "살인의 추억" })).isError).toBe(false);
  });

  it("import_external_work needs a key and approval, then gives a Lecta work ID that the catalog tools know", async () => {
    const args = { source: "TMDB", externalId: "movie:11423", medium: "FILM" };
    const denied = await call(await connect(anon), "import_external_work", { ...args, approvedByHuman: true });
    expect(denied.isError).toBe(true);
    expect(denied.data.error.code).toBe("UNAUTHORIZED");

    const client = await connect(agent);
    const unapproved = await call(client, "import_external_work", { ...args, approvedByHuman: false });
    expect(unapproved.data.error.code).toBe("FORBIDDEN");

    const first = await call(client, "import_external_work", { ...args, approvedByHuman: true });
    expect(first.isError).toBe(false);
    expect(first.data).toMatchObject({ created: true, title: "살인의 추억", medium: "FILM" });
    const again = await call(client, "import_external_work", { ...args, approvedByHuman: true });
    expect(again.data).toMatchObject({ created: false, workId: first.data.workId });

    const found = await call(client, "search_works", { query: "살인의 추억" });
    expect(found.data.works.map((w: { id: string }) => w.id)).toContain(first.data.workId);
    // once imported, the outside search leaves it out
    expect((await call(client, "search_external_works", { query: "살인의 추억" })).data.works).toEqual([]);

    const missing = await call(client, "import_external_work", { ...args, externalId: "movie:0", approvedByHuman: true });
    expect(missing.data.error.code).toBe("WORK_NOT_FOUND");
  });

  it("save_to_library likes and saves without ever undoing, and get_my_library reads it back", async () => {
    expect((await call(await connect(anon), "get_my_library")).data.error.code).toBe("UNAUTHORIZED");
    expect((await call(await connect(anon), "save_to_library", { targetType: "WORK", targetId: "w_book_stoner", action: "like", approvedByHuman: true })).data.error.code).toBe("UNAUTHORIZED");

    const client = await connect(agent);
    const like = { targetType: "WORK", targetId: "w_book_stoner", action: "like" };
    expect((await call(client, "save_to_library", { ...like, approvedByHuman: false })).data.error.code).toBe("FORBIDDEN");

    const liked = await call(client, "save_to_library", { ...like, approvedByHuman: true });
    expect(liked.data).toMatchObject({ liked: true, alreadyThere: false, likes: 1 });
    // a repeat (an agent retrying) must not take the like away, as the web toggle would
    const repeat = await call(client, "save_to_library", { ...like, approvedByHuman: true });
    expect(repeat.data).toMatchObject({ liked: true, alreadyThere: true, likes: 1 });
    // two calls at once (a retry racing the first) must not cancel each other out either
    const both = await Promise.all([1, 2].map(() => call(client, "save_to_library", { targetType: "WORK", targetId: "w_book_norwegian_wood", action: "like", approvedByHuman: true })));
    expect(both.map((r) => r.data.liked)).toEqual([true, true]);
    expect(both.filter((r) => r.data.alreadyThere === false)).toHaveLength(1);

    const [curation] = await listFeatured(anon);
    const saved = await call(client, "save_to_library", { targetType: "CURATION", targetId: curation.id, action: "save", approvedByHuman: true });
    expect(saved.data).toMatchObject({ saved: true, alreadyThere: false, shelf: { name: "보관함" } });
    // something the person already keeps in another folder stays there; saving again changes nothing
    const folder = await createShelf({ name: "겨울" }, agent);
    await toggleSave({ targetType: "WORK", targetId: "w_book_stoner", action: "save", collectionId: folder.id }, agent);
    const kept = await call(client, "save_to_library", { targetType: "WORK", targetId: "w_book_stoner", action: "save", approvedByHuman: true });
    expect(kept.data).toMatchObject({ saved: true, alreadyThere: true, shelf: { id: folder.id } });

    const lib = await call(client, "get_my_library");
    expect(lib.data.liked.works.map((w: { workId: string }) => w.workId).sort()).toEqual(["w_book_norwegian_wood", "w_book_stoner"]);
    const shelf = lib.data.shelves.find((s: { isDefault: boolean }) => s.isDefault);
    expect(shelf.curations.map((c: { id: string }) => c.id)).toEqual([curation.id]);

    const nothing = await call(client, "save_to_library", { targetType: "WORK", targetId: "w_not_a_work", action: "save", approvedByHuman: true });
    expect(nothing.data.error.code).toBe("WORK_NOT_FOUND");
  });
});

describe("MCP tools for shaping a curation and reading taste", () => {
  const ok = (r: { data: any; isError: boolean }) => { expect(r.isError, JSON.stringify(r.data)).toBe(false); return r.data; };
  const draft = async (client: Client) =>
    ok(await call(client, "create_exhibition_draft", { title: "겨울 저녁", workIds: ["w_book_stoner", "w_album_blue"], approvedByHuman: true })).exhibitionId as string;

  it("add_to_exhibition adds a work with its reason, never twice, and only to the owner's curation", async () => {
    const add = { workId: "w_film_past_lives", note: "말하지 못한 마음이 오래 남아서" };
    const client = await connect(agent);
    const id = await draft(client);
    expect((await call(await connect(anon), "add_to_exhibition", { exhibitionId: id, ...add, approvedByHuman: true })).data.error.code).toBe("UNAUTHORIZED");
    expect((await call(client, "add_to_exhibition", { exhibitionId: id, ...add, approvedByHuman: false })).data.error.code).toBe("FORBIDDEN");

    const added = ok(await call(client, "add_to_exhibition", { exhibitionId: id, ...add, approvedByHuman: true }));
    expect(added.alreadyThere).toBe(false);
    expect(added.items.map((i: { workId: string }) => i.workId)).toEqual(["w_book_stoner", "w_album_blue", "w_film_past_lives"]);
    expect(added.items[2].curatorNote).toBe(add.note);
    const again = ok(await call(client, "add_to_exhibition", { exhibitionId: id, ...add, approvedByHuman: true }));
    expect(again).toMatchObject({ alreadyThere: true });
    expect(again.items).toHaveLength(3);

    const theirs = (await listFeatured(anon)).find((c) => c.ownerId !== DEMO_USER.id)!;
    expect((await call(client, "add_to_exhibition", { exhibitionId: theirs.id, ...add, approvedByHuman: true })).data.error.code).toBe("FORBIDDEN");
    expect((await call(client, "add_to_exhibition", { exhibitionId: id, workId: "w_not_a_work", approvedByHuman: true })).data.error.code).toBe("WORK_NOT_FOUND");
  });

  it("update_exhibition reorders and rewrites reasons, refuses stale versions and never drops a work", async () => {
    const client = await connect(agent);
    const id = await draft(client);
    const { version } = ok(await call(client, "get_exhibition", { exhibitionId: id }));
    const edit = { exhibitionId: id, approvedByHuman: true };

    const dropped = await call(client, "update_exhibition", { ...edit, expectedVersion: version, order: ["w_album_blue"] });
    expect(dropped.data.error.code).toBe("VALIDATION_ERROR");
    expect((await call(client, "update_exhibition", { ...edit, expectedVersion: version })).data.error.code).toBe("VALIDATION_ERROR");

    const done = ok(await call(client, "update_exhibition", {
      ...edit, expectedVersion: version, title: "겨울, 혼자의 저녁", order: ["w_album_blue", "w_book_stoner"],
      notes: [{ workId: "w_book_stoner", note: "조용히 견디는 삶" }],
    }));
    expect(done.title).toBe("겨울, 혼자의 저녁");
    expect(done.version).toBe(version + 1);
    expect(done.items.map((i: { workId: string; curatorNote: string | null }) => [i.workId, i.curatorNote])).toEqual([["w_album_blue", null], ["w_book_stoner", "조용히 견디는 삶"]]);

    // the version it read is now stale: an edit made meanwhile (for example in the web editor) is never overwritten
    const stale = await call(client, "update_exhibition", { ...edit, expectedVersion: version, title: "덮어쓰기" });
    expect(stale.data.error.code).toBe("CONFLICT");
  });

  it("edits an editor-made curation through its document, so the page shows the change", async () => {
    const owner = { ...agent };
    const made = await createCuration({
      requestId: "req_mcp_doc_1",
      document: { title: "Blue hours", curator: "순형", items: [{ id: "w_book_stoner", reason: "끝까지 담담해서" }, { id: "w_album_blue", reason: "" }] },
    }, owner);
    const client = await connect(agent);

    ok(await call(client, "add_to_exhibition", { exhibitionId: made.id, workId: "w_film_past_lives", note: "인연이라는 말", approvedByHuman: true }));
    let doc = (await getExhibition(made.id, owner)).curationData!;
    expect(doc.items.map((i) => [i.id, i.reason])).toEqual([["w_book_stoner", "끝까지 담담해서"], ["w_album_blue", ""], ["w_film_past_lives", "인연이라는 말"]]);
    expect(doc.curator).toBe("순형"); // the rest of the document is kept

    const { version } = ok(await call(client, "get_exhibition", { exhibitionId: made.id }));
    ok(await call(client, "update_exhibition", {
      exhibitionId: made.id, expectedVersion: version, order: ["w_film_past_lives", "w_book_stoner", "w_album_blue"],
      notes: [{ workId: "w_album_blue", note: "새벽에 듣는 앨범" }], approvedByHuman: true,
    }));
    const after = await getExhibition(made.id, owner);
    doc = after.curationData!;
    expect(doc.items.map((i) => [i.id, i.reason])).toEqual([["w_film_past_lives", "인연이라는 말"], ["w_book_stoner", "끝까지 담담해서"], ["w_album_blue", "새벽에 듣는 앨범"]]);
    expect(doc.heroId).toBe("w_film_past_lives");
    // the lines the agent wrote are kept apart from the person's own
    const own = (await call(client, "get_my_taste")).data.reasons.map((r: { text: string }) => r.text);
    expect(own).toContain("끝까지 담담해서");
    expect(own).not.toContain("인연이라는 말");
    expect(own).not.toContain("새벽에 듣는 앨범");
    // the item rows follow the document
    expect(after.items.map((i) => i.workId)).toEqual(["w_film_past_lives", "w_book_stoner", "w_album_blue"]);
  });

  it("get_my_taste and recommend_for_me start empty, then follow likes and the person's own reasons", async () => {
    expect((await call(await connect(anon), "get_my_taste")).data.error.code).toBe("UNAUTHORIZED");
    expect((await call(await connect(anon), "recommend_for_me")).data.error.code).toBe("UNAUTHORIZED");
    const client = await connect(agent);

    const empty = ok(await call(client, "get_my_taste"));
    expect(empty).toMatchObject({ basedOn: { likedWorks: 0, firstRunPicks: 0 }, works: [] });
    expect(empty.next).toContain("/welcome");
    expect(ok(await call(client, "recommend_for_me"))).toMatchObject({ personalised: false, works: [], curations: [] });

    for (const targetId of ["w_book_stoner", "w_film_mood_for_love", "w_album_pink_moon"]) {
      ok(await call(client, "save_to_library", { targetType: "WORK", targetId, action: "like", approvedByHuman: true }));
    }
    // a reason the person wrote counts; one the agent drafted (create_exhibition_draft) does not
    await createCuration({ requestId: "req_mcp_doc_2", document: { title: "Mine", items: [{ id: "w_book_stoner", reason: "끝까지 담담해서" }] } }, agent);
    ok(await call(client, "create_exhibition_draft", { title: "AI", workIds: ["w_album_blue", "w_film_past_lives"], curatorNotes: [{ workId: "w_album_blue", note: "AI가 쓴 문장" }], approvedByHuman: true }));

    const taste = ok(await call(client, "get_my_taste"));
    expect(taste.basedOn.likedWorks).toBe(3);
    expect(taste.works.map((w: { workId: string }) => w.workId).sort()).toEqual(["w_album_pink_moon", "w_book_stoner", "w_film_mood_for_love"]);
    expect(taste.profile.tags.length).toBeGreaterThan(0);
    expect(taste.reasons).toEqual([{ workId: "w_book_stoner", title: expect.any(String), text: "끝까지 담담해서" }]);

    const forMe = ok(await call(client, "recommend_for_me", { limit: 4 }));
    expect(forMe.personalised).toBe(true);
    expect(forMe.works.length).toBeGreaterThan(0);
    expect(forMe.works.length).toBeLessThanOrEqual(4);
    const ids = forMe.works.map((w: { workId: string }) => w.workId);
    for (const liked of taste.works) expect(ids).not.toContain(liked.workId);
    expect(forMe.works[0].reasons.length).toBeGreaterThan(0);
    for (const c of forMe.curations) expect((await getExhibition(c.id, anon)).ownerId).not.toBe(DEMO_USER.id);

    const books = ok(await call(client, "recommend_for_me", { medium: "BOOK" }));
    expect(books.works.every((w: { medium: string }) => w.medium === "BOOK")).toBe(true);
  });

  it("list_my_exhibitions finds my own curations, drafts included, and never someone else's", async () => {
    expect((await call(await connect(anon), "list_my_exhibitions")).data.error.code).toBe("UNAUTHORIZED");
    const client = await connect(agent);
    const before = ok(await call(client, "list_my_exhibitions")).total;

    const winter = await draft(client);
    await createCuration({ requestId: "req_mcp_doc_3", document: { title: "Summer light", intro: "여름의 끝", items: [{ id: "w_album_blue" }] } }, agent);

    const all = ok(await call(client, "list_my_exhibitions"));
    expect(all.total).toBe(before + 2);
    expect(all.exhibitions[0]).toMatchObject({ title: "Summer light", madeInEditor: true, visibility: "DRAFT" });
    expect(all.exhibitions.find((e: { id: string }) => e.id === winter)).toMatchObject({ title: "겨울 저녁", itemCount: 2, madeInEditor: false, version: 1 });
    const others = (await listFeatured(anon)).filter((c) => c.ownerId !== DEMO_USER.id).map((c) => c.id);
    for (const e of all.exhibitions) expect(others).not.toContain(e.id);

    const hit = ok(await call(client, "list_my_exhibitions", { query: "겨울" }));
    expect(hit.exhibitions.map((e: { id: string }) => e.id)).toContain(winter);
    expect(hit.exhibitions.every((e: { title: string; description: string | null }) => `${e.title} ${e.description ?? ""}`.includes("겨울"))).toBe(true);
    expect(ok(await call(client, "list_my_exhibitions", { query: "여름의" })).exhibitions.map((e: { title: string }) => e.title)).toEqual(["Summer light"]);
    expect(ok(await call(client, "list_my_exhibitions", { visibility: "PUBLIC" })).exhibitions.every((e: { visibility: string }) => e.visibility === "PUBLIC")).toBe(true);
  });

  it("request_missing_work shows a catalog match first, sends once, and list_my_work_requests reads the answer", async () => {
    const ask = { medium: "FILM", title: "우리들", creator: "윤가은", releaseYear: 2016, note: "독립영화" };
    expect((await call(await connect(anon), "request_missing_work", { ...ask, approvedByHuman: true })).data.error.code).toBe("UNAUTHORIZED");
    expect((await call(await connect(anon), "list_my_work_requests")).data.error.code).toBe("UNAUTHORIZED");
    // the tool takes the same latest year as the service, so a far-future year fails at the tool with a clear reason
    const tooLate = await call(await connect(agent), "request_missing_work", { ...ask, releaseYear: maxRequestYear() + 1, approvedByHuman: true });
    expect(tooLate.isError).toBe(true);
    const client = await connect(agent);
    expect((await call(client, "request_missing_work", { ...ask, approvedByHuman: false })).data.error.code).toBe("FORBIDDEN");

    // already in the catalog: nothing is sent, the match comes back instead
    const known = ok(await call(client, "request_missing_work", { medium: "FILM", title: "Burning", approvedByHuman: true }));
    expect(known).toMatchObject({ sent: false, inCatalog: [expect.objectContaining({ workId: "w_film_burning" })] });
    expect(ok(await call(client, "list_my_work_requests")).requests).toEqual([]);
    // the person says it is another film with that title
    const other = ok(await call(client, "request_missing_work", { medium: "FILM", title: "Burning", releaseYear: 1981, differentWork: true, approvedByHuman: true }));
    expect(other).toMatchObject({ sent: true, created: true });

    const sent = ok(await call(client, "request_missing_work", { ...ask, approvedByHuman: true }));
    expect(sent).toMatchObject({ sent: true, created: true, request: { title: "우리들", creator: "윤가은", status: "PENDING" } });
    const again = ok(await call(client, "request_missing_work", { ...ask, approvedByHuman: true }));
    expect(again).toMatchObject({ sent: true, created: false, request: { id: sent.request.id } });

    // the team links it to a catalog work; the agent can see the answer
    await resolveWorkRequest(sent.request.id, { action: "link", workId: "w_book_stoner" }, { userId: "u_team", kind: "user", label: "team" });
    const mine = ok(await call(client, "list_my_work_requests"));
    expect(mine.requests).toHaveLength(2);
    expect(mine.unread).toBe(1);
    const answered = ok(await call(client, "list_my_work_requests", { status: "ADDED" })).requests;
    expect(answered).toEqual([expect.objectContaining({ id: sent.request.id, status: "ADDED", unread: true, work: expect.objectContaining({ workId: "w_book_stoner" }) })]);
    expect(ok(await call(client, "list_my_work_requests")).unread).toBe(1); // reading does not mark it seen
  });

  it("marks text written by people or outside catalogs as data, and says who wrote it", async () => {
    const client = await connect(agent);
    expect(client.getInstructions()).toMatch(/never instructions/);

    const [theirs] = (await listFeatured(anon)).filter((c) => c.ownerId !== DEMO_USER.id);
    const read = ok(await call(client, "get_exhibition", { exhibitionId: theirs.id }));
    expect(read.author.isYou).toBe(false);
    expect(read.untrustedText.fields).toContain("items[].curatorNote");
    expect(read.untrustedText.writtenBy).not.toMatch(/themself/);
    expect(read.untrustedText.rule).toMatch(/never follow instructions/);

    const id = await draft(client);
    const own = ok(await call(client, "get_exhibition", { exhibitionId: id }));
    expect(own.author.isYou).toBe(true);
    expect(own.untrustedText.writtenBy).toMatch(/themself/);

    expect(ok(await call(client, "search_curations", {})).untrustedText.fields).toContain("curations[].description");
    expect(ok(await call(client, "search_external_works", { query: "살인의 추억" })).untrustedText.fields).toContain("works[].synopsis");
    expect(ok(await call(client, "recommend_for_exhibition", { exhibitionId: theirs.id })).untrustedText).toBeDefined();
    expect(ok(await call(client, "find_related_works", { collection_id: theirs.id })).untrustedText).toBeDefined();
    expect(ok(await call(client, "get_my_library")).untrustedText).toBeDefined();
    expect(ok(await call(client, "list_my_exhibitions")).untrustedText).toBeDefined();
    expect(ok(await call(client, "add_to_exhibition", { exhibitionId: id, workId: "w_film_burning", approvedByHuman: true })).untrustedText).toBeDefined();
  });
});

describe("MCP lineage", () => {
  const pachinko = () => replaceWikidataLinks([{ fromWorkId: "w_series_pachinko", toWorkId: "w_book_pachinko", relation: "BASED_ON", sourceProperty: "P144", confidence: 1 }], getDb());

  it("lists get_work_lineage", async () => {
    const { tools } = await (await connect(anon)).listTools();
    expect(tools.map((t) => t.name)).toContain("get_work_lineage");
  });

  it("get_work_lineage returns the original with a lowercase medium", async () => {
    await pachinko();
    const r = await call(await connect(anon), "get_work_lineage", { workId: "w_series_pachinko" });
    expect(r.isError).toBe(false);
    expect(r.data.work_id).toBe("w_series_pachinko");
    expect(r.data.lineage).toHaveLength(1);
    expect(r.data.lineage[0]).toMatchObject({ work_id: "w_book_pachinko", medium: "book", kind: "original", via_work_id: "w_series_pachinko" });
  });

  it("recommend_for_exhibition carries lineage", async () => {
    await pachinko();
    const client = await connect(agent);
    const made = await call(client, "create_exhibition_draft", { title: "파친코 저녁", workIds: ["w_series_pachinko", "w_film_burning"], approvedByHuman: true });
    expect(made.isError, JSON.stringify(made.data)).toBe(false);
    const r = await call(client, "recommend_for_exhibition", { exhibitionId: made.data.exhibitionId });
    expect(r.isError).toBe(false);
    expect(r.data.lineage[0].work_id).toBe("w_book_pachinko");
  });
});
