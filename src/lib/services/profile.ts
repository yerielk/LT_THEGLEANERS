import { and, eq, ne } from "drizzle-orm";
import sharp from "sharp";
import { z } from "zod";
import { getDb, type Db } from "../db";
import { user, userAvatars } from "../schema";
import { zodMessage } from "../validators";
import { LectaError } from "./errors";
import type { Actor } from "./actor";
import { invalidateFeaturedCache } from "./catalog-cache";

/**
 * The editor's own profile: the name curations show as "Curated by", an editor ID (@handle), one line about
 * them and a profile photo. The photo is cropped to a square in the browser and stored like curation assets.
 */
export interface ProfileView {
  id: string;
  name: string;
  handle: string | null;
  bio: string | null;
  avatarUrl: string | null;
  signInLabel: string;
  createdAt: string;
}

export const HANDLE_PATTERN = /^[a-z0-9_]{3,20}$/;

const profileSchema = z.object({
  name: z.string().trim().min(1, "이름을 적어 주세요").max(40, "이름은 40자까지예요").optional(),
  handle: z.union([
    z.literal(""),
    z.string().trim().toLowerCase().regex(HANDLE_PATTERN, "아이디는 영문 소문자, 숫자, 밑줄로 3~20자예요"),
  ]).optional(),
  bio: z.string().trim().max(80, "소개는 80자까지예요").optional(),
});

function requireUser(actor: Actor): string {
  if (actor.kind !== "user" || !actor.userId) throw new LectaError("UNAUTHORIZED", "로그인하면 프로필을 바꿀 수 있어요.");
  return actor.userId;
}

/** The URL a profile photo is served from: the uploaded one, else the sign-in provider's picture. */
export function avatarUrlFor(row: { id: string; image: string | null; avatarAt: Date | null }): string | null {
  if (row.avatarAt) return `/api/users/${row.id}/avatar?v=${row.avatarAt.getTime()}`;
  return row.image && /^https:\/\//.test(row.image) ? row.image : null;
}

export async function getProfile(actor: Actor, db: Db = getDb()): Promise<ProfileView> {
  const userId = requireUser(actor);
  const [row] = await db.select({ id: user.id, name: user.name, handle: user.handle, bio: user.bio, image: user.image, email: user.email, createdAt: user.createdAt, avatarAt: userAvatars.updatedAt })
    .from(user).leftJoin(userAvatars, eq(userAvatars.userId, user.id)).where(eq(user.id, userId));
  if (!row) throw new LectaError("UNAUTHORIZED", "로그인하면 프로필을 바꿀 수 있어요.");
  return {
    id: row.id, name: row.name, handle: row.handle, bio: row.bio,
    avatarUrl: avatarUrlFor(row),
    signInLabel: row.email.endsWith("@users.lecta.invalid") ? "카카오 계정" : `카카오 계정 / ${row.email}`,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function isHandleAvailable(handle: string, actor: Actor, db: Db = getDb()): Promise<boolean> {
  const userId = requireUser(actor);
  const value = handle.trim().toLowerCase();
  if (!HANDLE_PATTERN.test(value)) return false;
  const [taken] = await db.select({ id: user.id }).from(user).where(and(eq(user.handle, value), ne(user.id, userId)));
  return !taken;
}

export async function updateProfile(input: unknown, actor: Actor, db: Db = getDb()): Promise<ProfileView> {
  const userId = requireUser(actor);
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const { name, handle, bio } = parsed.data;
  if (handle && !(await isHandleAvailable(handle, actor, db))) throw new LectaError("CONFLICT", "이미 쓰고 있는 아이디예요.");
  const patch: Partial<typeof user.$inferInsert> = { updatedAt: new Date() };
  if (name !== undefined) patch.name = name;
  if (handle !== undefined) patch.handle = handle || null;
  if (bio !== undefined) patch.bio = bio || null;
  await db.update(user).set(patch).where(eq(user.id, userId));
  if (name !== undefined) invalidateFeaturedCache(); // public curations show the owner's name
  return getProfile(actor, db);
}

export async function setAvatar(bytes: Uint8Array, actor: Actor, db: Db = getDb()): Promise<ProfileView> {
  const userId = requireUser(actor);
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new LectaError("VALIDATION_ERROR", "사진은 5MB까지 올릴 수 있어요.");
  let data: Buffer;
  try {
    const image = sharp(bytes, { limitInputPixels: 40_000_000, animated: false });
    const meta = await image.metadata();
    if (!meta.format || !["jpeg", "png", "webp", "avif", "heif"].includes(meta.format)) throw new Error("unsupported format");
    data = await image.rotate().resize({ width: 512, height: 512, fit: "cover" }).webp({ quality: 86 }).toBuffer();
  } catch {
    throw new LectaError("VALIDATION_ERROR", "사진을 읽을 수 없어요. JPG, PNG, WebP 파일을 골라 주세요.");
  }
  const now = new Date();
  await db.insert(userAvatars).values({ userId, data: data.toString("base64"), mime: "image/webp", updatedAt: now })
    .onConflictDoUpdate({ target: userAvatars.userId, set: { data: data.toString("base64"), mime: "image/webp", updatedAt: now } });
  return getProfile(actor, db);
}

export async function clearAvatar(actor: Actor, db: Db = getDb()): Promise<ProfileView> {
  const userId = requireUser(actor);
  await db.delete(userAvatars).where(eq(userAvatars.userId, userId));
  // the provider's picture would come back as the fallback, so a person who removes their photo gets none
  await db.update(user).set({ image: null, updatedAt: new Date() }).where(eq(user.id, userId));
  return getProfile(actor, db);
}

/** Profile photos are public, like the name a curation shows. */
export async function readAvatar(userId: string, db: Db = getDb()) {
  const [row] = await db.select().from(userAvatars).where(eq(userAvatars.userId, userId));
  if (!row) throw new LectaError("WORK_NOT_FOUND", "사진이 없어요.");
  return { bytes: Buffer.from(row.data, "base64"), mime: row.mime };
}
