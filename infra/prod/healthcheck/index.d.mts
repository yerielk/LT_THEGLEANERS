export type HealthResult =
  | { ok: true; status: number; ms: number }
  | { ok: false; reason: string; ms: number };

export function checkHealth(
  url: string,
  opts?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<HealthResult>;

export function handler(): Promise<{ status: number; ms: number }>;
