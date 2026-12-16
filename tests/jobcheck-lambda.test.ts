import { describe, it, expect } from "vitest";
import { kstDates, expectedObjects, findMissing, formatAlert } from "../infra/prod/jobcheck/index.mjs";

const buckets = { backup: "bk", events: "ev" };
const NOW = new Date("2026-12-16T20:00:00Z"); // KST 2026-12-17 05:00
const BACKUP_URL = "s3://bk/postgres/lecta-2026-12-17.dump";
const EVENT_URLS = [
  "s3://ev/user_events/dt=2026-12-16/part.ndjson.gz",
  "s3://ev/recommendation_events/dt=2026-12-16/part.ndjson.gz",
  "s3://ev/agent_activity/dt=2026-12-16/part.ndjson.gz",
];

type Sizes = Record<string, number | null>;
const sizesOf = (sizes: Sizes) => async (bucket: string, key: string) => {
  const url = `s3://${bucket}/${key}`;
  return url in sizes ? sizes[url] : 10;
};

describe("kstDates", () => {
  it("rolls to the next KST day at 15:00 UTC", () => {
    expect(kstDates(new Date("2026-12-16T20:00:00Z"))).toEqual({ today: "2026-12-17", yesterday: "2026-12-16" });
  });

  it("stays on the same KST day just before 15:00 UTC", () => {
    expect(kstDates(new Date("2026-12-16T14:59:59Z")).today).toBe("2026-12-16");
  });

  it("handles the month and year boundary", () => {
    expect(kstDates(new Date("2026-12-31T15:00:00Z"))).toEqual({ today: "2027-01-01", yesterday: "2026-12-31" });
  });
});

describe("expectedObjects", () => {
  it("lists the backup and the three event files", () => {
    expect(expectedObjects(NOW, buckets)).toEqual([
      { bucket: "bk", key: "postgres/lecta-2026-12-17.dump", nonEmpty: true },
      { bucket: "ev", key: "user_events/dt=2026-12-16/part.ndjson.gz", nonEmpty: false },
      { bucket: "ev", key: "recommendation_events/dt=2026-12-16/part.ndjson.gz", nonEmpty: false },
      { bucket: "ev", key: "agent_activity/dt=2026-12-16/part.ndjson.gz", nonEmpty: false },
    ]);
  });
});

describe("findMissing", () => {
  const expected = expectedObjects(NOW, buckets);

  it("returns nothing when everything is present", async () => {
    expect(await findMissing(expected, sizesOf({}))).toEqual([]);
  });

  it("reports an absent backup", async () => {
    expect(await findMissing(expected, sizesOf({ [BACKUP_URL]: null }))).toEqual([BACKUP_URL]);
  });

  it("reports a zero-byte backup", async () => {
    expect(await findMissing(expected, sizesOf({ [BACKUP_URL]: 0 }))).toEqual([BACKUP_URL]);
  });

  it("accepts a zero-byte events file", async () => {
    expect(await findMissing(expected, sizesOf({ [EVENT_URLS[0]]: 0 }))).toEqual([]);
  });

  it("reports only the absent events table", async () => {
    expect(await findMissing(expected, sizesOf({ [EVENT_URLS[1]]: null }))).toEqual([EVENT_URLS[1]]);
  });

  it("propagates errors from headSize", async () => {
    const headSize = async () => {
      throw new Error("AccessDenied");
    };
    await expect(findMissing(expected, headSize)).rejects.toThrow("AccessDenied");
  });
});

describe("formatAlert", () => {
  it("counts files in the subject and lists every URL", () => {
    const missing = [BACKUP_URL, EVENT_URLS[2]];
    const { subject, message } = formatAlert(missing, { today: "2026-12-17", yesterday: "2026-12-16" });
    expect(subject).toBe("Lecta daily jobs: 2 file(s) missing");
    expect(subject.length).toBeLessThan(100);
    for (const url of missing) expect(message.split("\n")).toContain(url);
    expect(message).toContain("infra/README.md 7단계");
    expect(message).toContain("backup-db.log");
    expect(message).toContain("export-events.log");
  });
});
