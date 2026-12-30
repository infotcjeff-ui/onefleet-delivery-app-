type CacheEntry = { value: unknown; at: number };

const store = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();

export const CLIENT_CACHE_TTL = 15_000;

/** Deduplicated client cache with a short TTL so page switches do not refetch everything. */
export async function cachedJson<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttl = CLIENT_CACHE_TTL,
  force = false,
): Promise<T> {
  if (!force) {
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value as T;
  }
  const pending = inflight.get(key);
  if (pending && !force) return pending as Promise<T>;
  const promise = fetcher()
    .then((value) => {
      store.set(key, { value, at: Date.now() });
      inflight.delete(key);
      return value;
    })
    .catch((error) => {
      inflight.delete(key);
      throw error;
    });
  inflight.set(key, promise);
  return promise;
}

export function peekCached<T>(key: string, ttl = CLIENT_CACHE_TTL): T | undefined {
  const hit = store.get(key);
  if (!hit || Date.now() - hit.at >= ttl) return undefined;
  return hit.value as T;
}

export function setCached<T>(key: string, value: T) {
  store.set(key, { value, at: Date.now() });
}

export function invalidateCache(prefix?: string) {
  if (!prefix) {
    store.clear();
    inflight.clear();
    return;
  }
  for (const key of [...store.keys()]) {
    if (key.startsWith(prefix)) store.delete(key);
  }
  for (const key of [...inflight.keys()]) {
    if (key.startsWith(prefix)) inflight.delete(key);
  }
}
