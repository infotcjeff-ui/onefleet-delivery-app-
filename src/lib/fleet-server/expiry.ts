import type { ExpiryStatus } from './types';

const DAY = 86_400_000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days left, matching `floor((到期時間 − 現在時間) / 86,400,000)`. */
export function daysRemaining(date: unknown, now = Date.now()): number | null {
  if (typeof date !== 'string') return null;
  const match = DATE.exec(date);
  if (!match) return null;
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) return null;
  return Math.floor((time - now) / DAY);
}

export function expiryStatus(date: unknown, now = Date.now()): ExpiryStatus {
  const days = daysRemaining(date, now);
  if (days === null) return 'missing';
  return days < 0 ? 'expired' : days < 30 ? 'expiring' : 'ok';
}

export function emptyStats() {
  return { total: 0, expired: 0, expiring: 0, ok: 0 };
}

export function addToStats(stats: ReturnType<typeof emptyStats>, status: ExpiryStatus): void {
  stats.total += 1;
  if (status !== 'missing') stats[status] += 1;
}
