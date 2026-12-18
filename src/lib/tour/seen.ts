type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

// raise the version to show a reworked tour to everyone again
export const tourKey = (tourId: string, userId: string) => `lecta.tour.${tourId}.v1:${userId}`;

/** When storage is unavailable the tour counts as seen, so it cannot come back on every visit. */
export function hasSeenTour(tourId: string, userId: string, store?: Store): boolean {
  try { return (store ?? localStorage).getItem(tourKey(tourId, userId)) !== null; } catch { return true; }
}

export function markTourSeen(tourId: string, userId: string, store?: Store) {
  try { (store ?? localStorage).setItem(tourKey(tourId, userId), new Date().toISOString()); } catch { /* storage unavailable */ }
}

/** Forget every tour this user has seen, so each screen shows its own once more. */
export function resetTours(userId: string, store?: Store) {
  try {
    const s = store ?? localStorage;
    const keys = Array.from({ length: s.length }, (_, i) => s.key(i));
    for (const key of keys) if (key?.startsWith("lecta.tour.") && key.endsWith(`:${userId}`)) s.removeItem(key);
  } catch { /* storage unavailable */ }
}

// the curation just finished in the editor, remembered for this tab only
const JUST_MADE = "lecta.tour-just-made";

export function markJustMade(curationId: string) {
  try { sessionStorage.setItem(JUST_MADE, curationId); } catch { /* storage unavailable */ }
}

export function wasJustMade(curationId: string): boolean {
  try { return sessionStorage.getItem(JUST_MADE) === curationId; } catch { return false; }
}

/** The address without `?tour=reset`, or null when it does not ask for a reset. Other parameters are kept. */
export function withoutTourReset(href: string): string | null {
  const url = new URL(href);
  if (url.searchParams.get("tour") !== "reset") return null;
  url.searchParams.delete("tour");
  return url.href;
}
