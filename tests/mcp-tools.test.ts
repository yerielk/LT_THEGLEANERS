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
import { listFeatured } from "../src/lib/services/exhibitions";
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

async function connect(actor: Actor) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await buildServer(actor, { providers: [tmdb, broken] }).connect(serverSide);
  const client = new Client({ name: "mcp-tools-test", version: "0.0.0" });
  await client.connect(clientSide);
  return client;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ data: any; isError: boolean }> {
  const res = await client.callTool({ name, arguments: args });
  return { data: res.structuredContent, isError: !!res.isError };
}

beforeEach(async () => { await freshDb(); });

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

    const [curation] = await listFeatured(anon);
    const saved = await call(client, "save_to_library", { targetType: "CURATION", targetId: curation.id, action: "save", approvedByHuman: true });
    expect(saved.data).toMatchObject({ saved: true, alreadyThere: false, shelf: { name: "보관함" } });

    const lib = await call(client, "get_my_library");
    expect(lib.data.liked.works.map((w: { workId: string }) => w.workId)).toEqual(["w_book_stoner"]);
    const shelf = lib.data.shelves.find((s: { isDefault: boolean }) => s.isDefault);
    expect(shelf.curations.map((c: { id: string }) => c.id)).toEqual([curation.id]);

    const nothing = await call(client, "save_to_library", { targetType: "WORK", targetId: "w_not_a_work", action: "save", approvedByHuman: true });
    expect(nothing.data.error.code).toBe("WORK_NOT_FOUND");
  });
});
