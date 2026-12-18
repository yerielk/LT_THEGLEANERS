import { beforeEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { freshDb, code, demo, anon } from "./helpers";
import type { Db } from "../src/lib/db";
import { user } from "../src/lib/schema";
import { clearAvatar, getProfile, isHandleAvailable, readAvatar, setAvatar, updateProfile } from "../src/lib/services/profile";
import { createShelf, getLibrary, pinShelf } from "../src/lib/services/library";
import type { Actor } from "../src/lib/services/actor";

let db: Db;
const me: Actor = { userId: "u_profile_me", kind: "user", label: "김예은" };
const other: Actor = { userId: "u_profile_other", kind: "user", label: "다른 사람" };

beforeEach(async () => {
  db = await freshDb();
  await db.insert(user).values([
    { id: me.userId!, name: "김예은", email: "kakao_1@users.lecta.invalid" },
    { id: other.userId!, name: "다른 사람", email: "kakao_2@users.lecta.invalid", handle: "taken_id" },
  ]);
});

describe("profile", () => {
  it("updates the editor name, ID and bio", async () => {
    const p = await updateProfile({ name: " 예은 ", handle: "Yeeun_Reads", bio: "조용한 영화를 모아요" }, me, db);
    expect(p).toMatchObject({ name: "예은", handle: "yeeun_reads", bio: "조용한 영화를 모아요", signInLabel: "카카오 계정" });
    expect(await updateProfile({ handle: "" }, me, db)).toMatchObject({ handle: null, name: "예은" });
  });

  it("refuses a taken or malformed editor ID", async () => {
    expect(await isHandleAvailable("taken_id", me, db)).toBe(false);
    expect(await isHandleAvailable("free_id", me, db)).toBe(true);
    expect(await code(updateProfile({ handle: "taken_id" }, me, db))).toBe("CONFLICT");
    expect(await code(updateProfile({ handle: "no spaces" }, me, db))).toBe("VALIDATION_ERROR");
    expect(await code(updateProfile({ handle: "ab" }, me, db))).toBe("VALIDATION_ERROR");
  });

  it("needs a signed-in person", async () => {
    expect(await code(getProfile(anon, db))).toBe("UNAUTHORIZED");
    expect(await code(getProfile(demo, db))).toBe("UNAUTHORIZED");
  });

  it("stores a square photo and removes it", async () => {
    const png = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#2E6CC4" } }).png().toBuffer();
    const p = await setAvatar(new Uint8Array(png), me, db);
    expect(p.avatarUrl).toMatch(/^\/api\/users\/u_profile_me\/avatar\?v=\d+$/);
    const { bytes, mime } = await readAvatar(me.userId!, db);
    expect(mime).toBe("image/webp");
    expect(await sharp(bytes).metadata()).toMatchObject({ width: 512, height: 512 });
    expect((await clearAvatar(me, db)).avatarUrl).toBeNull();
    expect(await code(setAvatar(new Uint8Array([1, 2, 3]), me, db))).toBe("VALIDATION_ERROR");
  });
});

describe("starred folders", () => {
  it("keeps at most three stars and drops the oldest", async () => {
    const ids = [];
    for (const name of ["a", "b", "c", "d"]) ids.push((await createShelf({ name }, me, db)).id);
    await pinShelf(ids[0], true, me, db);
    await pinShelf(ids[1], true, me, db);
    await pinShelf(ids[2], true, me, db);
    const r = await pinShelf(ids[3], true, me, db);
    expect(r.unstarred).toBe(ids[0]);
    expect(r.starred).toEqual([ids[1], ids[2], ids[3]]);
    expect((await pinShelf(ids[2], false, me, db)).starred).toEqual([ids[1], ids[3]]);
    const lib = await getLibrary(me, db);
    expect(lib.shelves.filter((s) => s.pinnedAt).map((s) => s.id).sort()).toEqual([ids[1], ids[3]].sort());
    expect(await code(pinShelf(ids[0], true, other, db))).toBe("VALIDATION_ERROR");
  });
});
