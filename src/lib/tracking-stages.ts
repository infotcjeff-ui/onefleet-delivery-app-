const stages = [
  { field: 'pickedUpAt', label: '已取件' },
  { field: 'transitStartedAt', label: '運送中' },
  { field: 'deliveredAt', label: '已送達' },
  { field: 'signedAt', label: '已簽收' },
] as const;

export type StageField = typeof stages[number]['field'];
export type StageAddresses = Partial<Record<StageField, string>>;
type Timeline = Partial<Record<StageField, string>> & { status: string; completedAt?: string };

export function trackingStages(job: Timeline) {
  const events = stages.flatMap(stage => {
    const at = job[stage.field];
    return at && Number.isFinite(Date.parse(at)) ? [{ ...stage, at }] : [];
  });
  return events.reverse().slice(0, 3);
}

export const GPS_WINDOW = 15 * 60_000;
export type AddressPoint = { timestamp: number; address: string };

export function closestAddress(points: AddressPoint[], submitted: number) {
  let best: AddressPoint | undefined;
  for (const point of points) {
    const age = submitted - point.timestamp;
    if (age >= 0 && age <= GPS_WINDOW && point.address.trim() && (!best || point.timestamp > best.timestamp)) best = point;
  }
  return best?.address.trim().slice(0, 300);
}

// 808GPS sends Hong Kong wall time when no explicit offset is supplied.
export function gpsTimestamp(value: string) {
  const date = value.trim().replace(' ', 'T');
  return Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(date) ? date : `${date}+08:00`);
}
