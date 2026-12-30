function clock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return [Math.floor(minutes / 60) % 24, minutes % 60].map(v => String(v).padStart(2, '0')).join(':');
}

/** OSRM includes the optional return leg; only customer stops get ETAs. */
export function routeSchedule(time: string, stay: string, count: number, plan: { legs: number[]; seconds: number }) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !stay.trim() || !Number.isInteger(+stay) || +stay < 0 || +stay > 180) return;
  if (plan.legs.length < count || !Number.isFinite(plan.seconds)) return;
  const [hour, minute] = time.split(':').map(Number);
  const start = hour * 3600 + minute * 60;
  let elapsed = start;
  const arrivals = plan.legs.slice(0, count).map(seconds => {
    elapsed += seconds;
    const eta = clock(elapsed);
    elapsed += +stay * 60;
    return eta;
  });
  const finish = Math.max(elapsed, start + plan.seconds + count * +stay * 60);
  return { arrivals, finish: clock(finish), crossesDay: finish >= 86400 };
}
