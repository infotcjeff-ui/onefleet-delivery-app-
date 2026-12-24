import { gpsSession } from "./gps-server";

let last = new Map<string, boolean>();
let refreshed = 0;
let pending: ReturnType<typeof refresh> | undefined;

async function refresh() {
  try {
    const { baseUrl, jsession } = await gpsSession();
    const url = new URL("/StandardApiAction_vehicleStatus.action", baseUrl);
    url.searchParams.set("jsession", jsession);
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
      redirect: "error",
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (data.result !== 0 || !Array.isArray(data.infos)) throw new Error();
    const online = new Map<string, boolean>();
    for (const info of data.infos) {
      const id = String(info.id ?? info.devIdno ?? "").trim();
      const state = String(info.ol ?? info.online ?? "");
      if (id && ["1", "0", "true", "false"].includes(state))
        online.set(id, state === "1" || state === "true");
    }
    if (!online.size) throw new Error();
    last = online;
    refreshed = Date.now();
    return { online, cached: false };
  } catch {
    return { online: last, cached: true };
  }
}

export function getGps() {
  if (Date.now() - refreshed < 15000)
    return Promise.resolve({ online: last, cached: false });
  return (pending ??= refresh().finally(() => {
    pending = undefined;
  }));
}
