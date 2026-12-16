// Talks to the local ClickHouse sandbox over HTTP (docs/clickhouse-lab.md). Scripts only; the app does not use ClickHouse.

export type ClickHouseConfig = { url: string; user: string; password: string; database: string };

export function clickhouseConfig(defaultUrl?: string): ClickHouseConfig | null {
  const url = process.env.CLICKHOUSE_URL || defaultUrl;
  if (!url) return null;
  return {
    url: url.replace(/\/$/, ""),
    user: process.env.CLICKHOUSE_USER || "lecta",
    password: process.env.CLICKHOUSE_PASSWORD || "lecta",
    database: process.env.CLICKHOUSE_DB || "lecta",
  };
}

/** Runs one statement over the HTTP interface. `params` become ClickHouse settings; `body` follows the query. */
export async function clickhouseQuery(cfg: ClickHouseConfig, query: string, opts: { params?: Record<string, string>; body?: string } = {}): Promise<string> {
  const qs = new URLSearchParams({ database: cfg.database, ...opts.params });
  if (opts.body !== undefined) qs.set("query", query);
  const res = await fetch(`${cfg.url}/?${qs}`, {
    method: "POST",
    headers: { "X-ClickHouse-User": cfg.user, "X-ClickHouse-Key": cfg.password },
    body: opts.body ?? query,
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`ClickHouse ${res.status}: ${text.trim()}`);
  return text;
}
