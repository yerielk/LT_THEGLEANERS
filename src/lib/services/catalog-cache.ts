import type { SharedExhibition } from "./exhibitions";
import type { WorkView } from "./works";

/**
 * The catalog and the public curations, kept in memory for 60 s per process so that a burst of requests does not load
 * both tables once per request. Everything that writes works, work_tags or a public curation must call the matching
 * invalidate function after its transaction commits. The web and MCP servers are separate processes: a write in one
 * shows in the other when the TTL runs out.
 */
const TTL_MS = 60_000;

interface Entry { at: number; value: Promise<unknown> }

// one process, one database: the cache needs no key. On globalThis (like the pool in db.ts) because Next may bundle
// this module once for pages and once for route handlers, and a write in one must reach the other.
const g = globalThis as { __lectaCatalogCache?: Map<string, Entry> };
const entries = (g.__lectaCatalogCache ??= new Map());

function cached<T>(name: string) {
  return {
    /** The cached value, or `load()`; callers that miss together wait for the same load. The result is shared: do not change it. */
    get(load: () => Promise<T>): Promise<T> {
      const hit = entries.get(name);
      if (hit && Date.now() - hit.at < TTL_MS) return hit.value as Promise<T>;
      // stored before it settles; an invalidation meanwhile drops it, so rows read before a write are not kept
      const entry: Entry = { at: Date.now(), value: load() };
      entries.set(name, entry);
      entry.value.catch(() => { if (entries.get(name) === entry) entries.delete(name); });
      return entry.value as Promise<T>;
    },
    invalidate() { entries.delete(name); },
  };
}

export const catalogCache = cached<WorkView[]>("works");
export const featuredCache = cached<SharedExhibition[]>("featured");

/** After a write to works or work_tags. Public curations carry their works, so they go too. */
export function invalidateCatalogCache(): void {
  catalogCache.invalidate();
  featuredCache.invalidate();
}

/** After a write to a public curation, or to the name of someone who may own one. */
export function invalidateFeaturedCache(): void { featuredCache.invalidate(); }
