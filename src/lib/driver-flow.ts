import type { DailyDispatch } from './console/deliveries';

export const stages = ['pickup', 'awaiting_transit', 'in_transit', 'signature', 'completed'] as const;
export const labels = ['取貨', '待配送', '配送中', '送達待簽', '完成'];
export type Stage = typeof stages[number];
export type Point = { lat: number; lng: number };
export type Proof = { eventId?: string; original?: string; capturedAt?: string; submittedAt?: string; receivedAt?: string; syncedAt?: string; source?: string; reason?: string; receipt?: string; at: string; point?: Point; image?: string; locationError?: string };
export type Job = DailyDispatch & { pickupAddress?: string; phone?: string; pickupPhone?: string; stage: Stage };
export type Supplement = { at: string; text: string; image?: string };
export type Detail = Job & { driverName?: string; driverPhone?: string; trackingNumber?: string; track?: Point[]; events: Partial<Record<Stage, Proof>>; last?: Proof; comments: Supplement[] };
export const hkDate = (date: Date) => date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Hong_Kong' });

export const isPastDelivery = (job: Job) => job.dispatchDate < hkDate(new Date());

export async function dispatchRequest<T>(id = '', body?: unknown): Promise<T> {
  const response = await fetch('/api/driver-dispatch' + (id ? '?id=' + encodeURIComponent(id) : ''), {
    cache: 'no-store', ...(body ? { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body) } : {})
  });
  if (response.status === 401) throw Error('登入已過期，請重新登入。');
  if (!response.ok) throw Error((await response.json().catch(() => null))?.error || '同步失敗，請檢查網絡並重試。');
  return response.json();
}
