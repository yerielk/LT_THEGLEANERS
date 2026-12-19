import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { code, freshDb, anon, demo, stranger } from "./helpers";
import type { Db } from "../src/lib/db";
import { createCuration, saveCuration, curationView, uploadCurationImage, readCurationImage, setCurationVisibility } from "../src/lib/services/curation-editor";
import { createExhibition, getExhibition, updateExhibition, addItem, listMine, listFeatured } from "../src/lib/services/exhibitions";
import { getWork, searchWorks } from "../src/lib/services/works";
import { curationWork } from "../src/lib/curation/view";
import type { CurationDocument } from "../src/lib/curation/document";
import { bodyReason } from "../src/lib/curation/reason";
import { myTaste } from "../src/lib/services/agent-tools";

let db: Db;
beforeEach(async () => { db = await freshDb(); });
async function document(): Promise<CurationDocument> {
  return { title: "여운이 남는 장면", subtitle: "11월", curator: "나", intro: "소개\n\n두 번째 문단", template: "the-spread", accentIndex: 1, coverPage: null, card: null, page: null, typography: null,
    items: await Promise.all(["w_film_aftersun", "w_book_stoner"].map(async (id) => curationWork(await getWork(id, db)))) };
}

describe("service curation editor", () => {
  it("persists ordered works, separate reason/body, template and design metadata across reopen", async () => {
    const d = await document();
    const ex = await createCuration({ document: d, requestId: "editor_roundtrip" }, demo, db);
    d.template = "afterimage";
    d.items.reverse();
    d.items[0].reason = "한 줄 이유";
    d.items[0].note = "긴 감상입니다. ".repeat(300) + "\n\n> 여운\n> 기억\n\n**굵은 글**";
    d.items[0].layout = "quote"; d.items[0].featured = true;
    d.items[0].palette = [{ hex: "#123456", weight: 1 }];
    const result = await saveCuration(ex.id, { document: d, expectedVersion: 1 }, demo, db);
    expect(result.version).toBe(2);
    expect(curationView(await getExhibition(ex.id, demo, db))).toMatchObject(d);
    expect((await listMine(demo, db)).map((x) => x.id)).toContain(ex.id);
    expect(await code(getExhibition(ex.id, anon, db))).toBe("UNAUTHORIZED");
  });
  it("opens legacy/MCP drafts without losing their works and incorporates later recommendation additions", async () => {
    const { exhibition } = await createExhibition({ title: "기존 방", workIds: ["w_film_aftersun", "w_book_stoner"], curatorNotes: [{ workId: "w_book_stoner", note: "원래의 감상" }] }, demo, {}, db);
    const d = curationView(exhibition);
    expect(d.items[1].reason).toBe("원래의 감상");
    await saveCuration(exhibition.id, { document: d, expectedVersion: exhibition.version }, demo, db);
    const added = await addItem(exhibition.id, { workId: "w_album_pink_moon" }, demo, db);
    expect(curationView(added).items.map((x) => x.id)).toEqual(["w_film_aftersun", "w_book_stoner", "w_album_pink_moon"]);
    const edited = await updateExhibition(exhibition.id, { description: "API로 바꾼 소개", items: [{ workId: "w_book_stoner", curatorNote: "바꾼 이유" }], expectedVersion: added.version }, demo, db);
    expect(curationView(edited).intro).toBe("API로 바꾼 소개");
    expect(curationView(edited).items[0].reason).toBe("바꾼 이유");
  });
  it("allows an empty private draft, idempotent creation and removal of the last work", async () => {
    const d = await document(); d.items = [];
    const a = await createCuration({ document: d, requestId: "editor_empty" }, demo, db);
    const b = await createCuration({ document: d, requestId: "editor_empty" }, demo, db);
    expect(a.id).toBe(b.id); expect(a.items).toHaveLength(0);
    d.items = (await document()).items;
    const filled = await saveCuration(a.id, { document: d, expectedVersion: a.version }, demo, db);
    d.items = [];
    const emptied = await saveCuration(a.id, { document: d, expectedVersion: filled.version }, demo, db);
    expect(emptied.items).toHaveLength(0);
    const pool = (await searchWorks({ limit: 20 }, db)).works;
    d.items = pool.slice(0, 17).map(curationWork);
    await saveCuration(a.id, { document: d, expectedVersion: emptied.version }, demo, db);
    expect((await addItem(a.id, { workId: pool[17].id }, demo, db)).items).toHaveLength(18);
  });
  it("rejects unauthenticated/cross-user writes and atomically rejects concurrent stale saves", async () => {
    const d = await document();
    expect(await code(createCuration({ document: d, requestId: "editor_no_auth" }, anon, db))).toBe("UNAUTHORIZED");
    const ex = await createCuration({ document: d, requestId: "editor_conflict" }, demo, db);
    expect(await code(saveCuration(ex.id, { document: d, expectedVersion: 1 }, stranger, db))).toBe("FORBIDDEN");
    const results = await Promise.all([code(saveCuration(ex.id, { document: { ...d, title: "A" }, expectedVersion: 1 }, demo, db)), code(saveCuration(ex.id, { document: { ...d, title: "B" }, expectedVersion: 1 }, demo, db))]);
    expect(results.sort()).toEqual(["CONFLICT", "NO_ERROR"]);
    expect((await getExhibition(ex.id, demo, db)).version).toBe(2);
  });
  it("rejects invented/duplicate works and executable images; escapes text in templates instead of executing it", async () => {
    const d = await document();
    const ex = await createCuration({ document: d, requestId: "editor_validation" }, demo, db);
    const save = (doc: CurationDocument) => code(saveCuration(ex.id, { document: doc, expectedVersion: 1 }, demo, db));
    expect(await save({ ...d, items: [d.items[0], d.items[0]] })).toBe("VALIDATION_ERROR");
    expect(await save({ ...d, items: [{ ...d.items[0], id: "w_invented" }] })).toBe("WORK_NOT_FOUND");
    expect(await save({ ...d, items: [{ ...d.items[0], cover: { src: "javascript:alert(1)" } }] })).toBe("VALIDATION_ERROR");
    const edited = await saveCuration(ex.id, { document: { ...d, items: [{ ...d.items[0], title: "fake metadata", note: "<script>alert(1)</script>" }] }, expectedVersion: 1 }, demo, db);
    expect(curationView(edited).items[0].title).toBe("Aftersun");
    expect(curationView(edited).items[0].note).toBe("<script>alert(1)</script>");
  });
  it("stores re-encoded images and server palettes durably, enforcing draft and attachment ownership", async () => {
    const d = await document(); d.items[0].cover = null;
    const ex = await createCuration({ document: d, requestId: "editor_images" }, demo, db);
    const png = await sharp({ create: { width: 30, height: 60, channels: 4, background: "#263b84" } }).png().toBuffer();
    expect(await code(uploadCurationImage(ex.id, png, stranger, db))).toBe("FORBIDDEN");
    expect(await code(uploadCurationImage(ex.id, Buffer.from('<svg onload="alert(1)"/>'), demo, db))).toBe("VALIDATION_ERROR");
    const image = await uploadCurationImage(ex.id, png, demo, db);
    expect(image.palette.length).toBeGreaterThan(0); expect(image.ar).toBe(.5);
    const imageId = image.src.split("/").at(-1)!;
    expect((await readCurationImage(imageId, demo, db)).mime).toBe("image/webp");
    expect(await code(readCurationImage(imageId, anon, db))).toBe("UNAUTHORIZED");
    d.items[0].scenes = [{ src: image.src, ar: image.ar, caption: "세로 장면" }];
    const saved = await saveCuration(ex.id, { document: d, expectedVersion: 1 }, demo, db);
    expect(curationView(saved).items[0].palette).toEqual(image.palette);
    const other = await createCuration({ document: await document(), requestId: "editor_other_assets" }, demo, db);
    expect(await code(saveCuration(other.id, { document: d, expectedVersion: 1 }, demo, db))).toBe("FORBIDDEN");
  });

  it("accepts iPhone HEIC photos even when they are named .png", async () => {
    const ex = await createCuration({ document: await document(), requestId: "editor_heic" }, demo, db);
    const heic = readFileSync(new URL("./fixtures/iphone-heic-named.png", import.meta.url));
    const image = await uploadCurationImage(ex.id, heic, demo, db);
    expect(image.ar).toBeCloseTo(40 / 60, 2);
    expect(image.palette.length).toBeGreaterThan(0);
    expect((await readCurationImage(image.src.split("/").at(-1)!, demo, db)).mime).toBe("image/webp");
  });

  it("opens link-only curations to anyone with the link while keeping them out of lists; only the owner switches", async () => {
    const ex = await createCuration({ document: await document(), requestId: "editor_visibility" }, demo, db);
    expect(await code(getExhibition(ex.id, anon, db))).toBe("UNAUTHORIZED");
    expect(await code(setCurationVisibility(ex.id, { visibility: "PUBLIC" }, stranger, db))).toBe("FORBIDDEN");
    expect(await code(setCurationVisibility(ex.id, { visibility: "EVERYONE" }, demo, db))).toBe("VALIDATION_ERROR");
    expect((await setCurationVisibility(ex.id, { visibility: "UNLISTED" }, demo, db)).visibility).toBe("UNLISTED");
    expect((await getExhibition(ex.id, anon, db)).isOwner).toBe(false);
    expect((await listFeatured(anon, db)).some((e) => e.id === ex.id)).toBe(false);
    expect((await setCurationVisibility(ex.id, { visibility: "PUBLIC" }, demo, db)).version).toBe(ex.version);
    expect((await listFeatured(anon, db)).some((e) => e.id === ex.id)).toBe(true);
    await setCurationVisibility(ex.id, { visibility: "DRAFT" }, demo, db);
    expect(await code(getExhibition(ex.id, anon, db))).toBe("UNAUTHORIZED");
  });

  it("keeps the cover page style and uploaded image with its server palette, and guards its ownership", async () => {
    const d = await document();
    const ex = await createCuration({ document: d, requestId: "editor_cover_page" }, demo, db);
    const png = await sharp({ create: { width: 40, height: 50, channels: 4, background: "#e0703c" } }).png().toBuffer();
    const image = await uploadCurationImage(ex.id, png, demo, db);
    d.coverPage = { style: "field", image: { src: image.src }, palette: null };
    const saved = await saveCuration(ex.id, { document: d, expectedVersion: 1 }, demo, db);
    const view = curationView(saved);
    expect(view.coverPage?.style).toBe("field");
    expect(view.coverPage?.image?.src).toBe(image.src);
    expect(view.coverPage?.palette).toEqual(image.palette);
    const other = await createCuration({ document: await document(), requestId: "editor_cover_other" }, demo, db);
    expect(await code(saveCuration(other.id, { document: d, expectedVersion: 1 }, demo, db))).toBe("FORBIDDEN");
  });

  it("keeps per-role typography and the magazine cover, and rejects unknown faces or roles", async () => {
    const d = await document();
    const ex = await createCuration({ document: d, requestId: "editor_type_roles" }, demo, db);
    d.coverPage = { style: "type", image: null, palette: null };
    d.typography = { title: "template", body: "template", titleSize: "md", bodySize: "md", roles: { coverTitle: { font: "anton", case: "upper", tracking: "tight" }, note: { font: "bodoni", size: "xl", italic: true } } };
    await saveCuration(ex.id, { document: d, expectedVersion: 1 }, demo, db);
    const view = curationView(await getExhibition(ex.id, demo, db));
    expect(view.coverPage?.style).toBe("type");
    expect(view.typography?.roles).toEqual(d.typography.roles);
    const bad = structuredClone(d) as unknown as { typography: { roles: Record<string, unknown> } };
    bad.typography.roles = { coverTitle: { font: "comic-sans" } };
    expect(await code(saveCuration(ex.id, { document: bad as unknown as CurationDocument, expectedVersion: 2 }, demo, db))).toBe("VALIDATION_ERROR");
  });
  it("keeps a reason written only in the body for MCP and taste, without moving it into the reason line", async () => {
    const d = await document();
    const ex = await createCuration({ document: d, requestId: "editor_body_reason" }, demo, db);
    d.items[0].note = "일단 곡 제목부터가 너무 로맨틱하지 않나.\n처음 3초만 들어도 반해버릴 수 있다.";
    d.items[1].reason = "한 줄 이유"; d.items[1].note = "긴 감상";
    const saved = await saveCuration(ex.id, { document: d, expectedVersion: 1 }, demo, db);
    expect(saved.items.map((i) => i.curatorNote)).toEqual(["일단 곡 제목부터가 너무 로맨틱하지 않나. 처음 3초만 들어도 반해버릴 수 있다.", "한 줄 이유"]);
    expect(curationView(saved).items[0]).toMatchObject({ reason: "", note: d.items[0].note });
    expect((await myTaste(demo, db)).reasons.map((r) => r.text)).toEqual(expect.arrayContaining([saved.items[0].curatorNote, "한 줄 이유"]));
    // reopening and saving again changes nothing
    const again = await saveCuration(ex.id, { document: curationView(saved), expectedVersion: saved.version }, demo, db);
    expect(again.items.map((i) => i.curatorNote)).toEqual(saved.items.map((i) => i.curatorNote));
  });
  it("cuts a long body reason at a sentence end", () => {
    const r = bodyReason("첫 문장이다. ".repeat(40));
    expect(r.length).toBeLessThanOrEqual(300);
    expect(r.endsWith("다.")).toBe(true);
    expect(bodyReason("**굵게**\n\n> 인용")).toBe("굵게 인용");
  });
});
