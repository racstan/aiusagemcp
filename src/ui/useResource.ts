// Loads usage from the local server. Polls quickly while the first load or a refresh is running, then slowly.
import { useCallback, useEffect, useRef, useState } from "react";
import type { UsageResponse } from "../data/types.js";

export interface UsageState {
  resp: UsageResponse | undefined;
  /** The page could not reach the server at all. */
  offline: string | undefined;
  refreshing: boolean;
  refresh: () => void;
}

async function getJson(url: string, init?: RequestInit): Promise<UsageResponse> {
  const r = await fetch(url, init);
  if (!r.ok) throw new Error(`Server answered ${r.status}`);
  return (await r.json()) as UsageResponse;
}

export function useUsage(): UsageState {
  const [resp, setResp] = useState<UsageResponse>();
  const [offline, setOffline] = useState<string>();
  const [manual, setManual] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async () => {
    try {
      const r = await getJson("/api/usage");
      if (!alive.current) return;
      setResp(r);
      setOffline(undefined);
      return r;
    } catch (e) {
      if (alive.current) setOffline(e instanceof Error ? e.message : String(e));
      return undefined;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const r = await load();
      if (!alive.current) return;
      timer = setTimeout(tick, !r || !r.loaded || r.refreshing ? 1200 : 60_000);
    };
    void tick();
    return () => {
      alive.current = false;
      if (timer) clearTimeout(timer);
    };
  }, [load]);

  const refresh = useCallback(() => {
    setManual(true);
    getJson("/api/refresh", { method: "POST" })
      .then((r) => alive.current && (setResp(r), setOffline(undefined)))
      .catch((e: unknown) => alive.current && setOffline(e instanceof Error ? e.message : String(e)))
      .finally(() => alive.current && setManual(false));
  }, []);

  return { resp, offline, refreshing: manual || Boolean(resp?.refreshing), refresh };
}
