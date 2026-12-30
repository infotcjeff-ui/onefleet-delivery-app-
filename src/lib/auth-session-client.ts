"use client";

export type ClientSession = { account: string; role: string; expiresAt?: number } | null;

/** Short-lived client-side cache so layout and page shells share one session check. */
const SESSION_TTL = 10_000;

let cached: { session: ClientSession; at: number } | null = null;
let inflight: Promise<ClientSession> | null = null;

export function peekClientSession(): ClientSession | undefined {
  if (!cached) return undefined;
  if (Date.now() - cached.at > SESSION_TTL) return undefined;
  return cached.session;
}

export function clearClientSession() {
  cached = null;
  inflight = null;
}

export function fetchClientSession(force = false): Promise<ClientSession> {
  if (!force && cached && Date.now() - cached.at < SESSION_TTL) {
    return Promise.resolve(cached.session);
  }
  if (!inflight) {
    inflight = fetch("/api/auth/session", { cache: "no-store" })
      .then(async (response) => response.ok ? await response.json() as Exclude<ClientSession, null> : null)
      .catch(() => null)
      .then((session) => {
        cached = { session, at: Date.now() };
        inflight = null;
        return session;
      });
  }
  return inflight;
}
