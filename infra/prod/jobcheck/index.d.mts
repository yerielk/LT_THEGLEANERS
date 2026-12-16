export type ExpectedObject = { bucket: string; key: string; nonEmpty: boolean };

export function kstDates(now: Date): { today: string; yesterday: string };

export function expectedObjects(now: Date, buckets: { backup: string; events: string }): ExpectedObject[];

export function findMissing(
  expected: ExpectedObject[],
  headSize: (bucket: string, key: string) => Promise<number | null>,
): Promise<string[]>;

export function formatAlert(
  missing: string[],
  dates: { today: string; yesterday: string },
): { subject: string; message: string };

export function handler(): Promise<{ ok: true } | { ok: false; missing: string[] }>;
