/**
 * ADR-0299: nhịp poll của outbox relay. MỘT nơi đọc `OUTBOX_IDLE_MAX_MS` — relay (để giãn nhịp) và ngưỡng "chậm"
 * (để không tính phần chờ cố ý đó là lag) phải cùng một con số.
 */
export const OUTBOX_BASE_POLL_MS = 500;
/** Trần kẹp trên: cộng transaction relay 15s vẫn thấp xa ngưỡng heartbeat 45s. */
const IDLE_MAX_CEILING_MS = 10_000;
const DEFAULT_IDLE_MAX_MS = 5_000;

/** Trần khoảng chờ khi outbox rỗng, kẹp [500, 10000]; trống/rác = 5000. 500 = không giãn. */
export function resolveOutboxIdleMaxMs(env: Record<string, string | undefined> = process.env): number {
  const raw = env.OUTBOX_IDLE_MAX_MS?.trim();
  const n = raw ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_IDLE_MAX_MS;
  return Math.min(IDLE_MAX_CEILING_MS, Math.max(OUTBOX_BASE_POLL_MS, Math.round(n)));
}
