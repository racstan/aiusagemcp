// Small on/off preferences kept in localStorage, shared live between the Settings page and the pages that read them.
import { useEffect, useState } from "react";

export const PREF_KEYS = {
  /** Show the "Claude 5-hour limit window" card on the Overview. Off by default: it only matters on Claude Pro/Max plans. */
  claudeWindow: "aiusagemcp.claude-window",
} as const;
export type PrefName = keyof typeof PREF_KEYS;

const EVENT = "aiusagemcp:prefs";

export const parsePref = (v: string | null | undefined): boolean => v === "on";

export function loadPref(name: PrefName): boolean {
  try {
    return parsePref(localStorage.getItem(PREF_KEYS[name]));
  } catch {
    return false;
  }
}

export function savePref(name: PrefName, on: boolean): void {
  try {
    localStorage.setItem(PREF_KEYS[name], on ? "on" : "off");
  } catch {
    /* private mode: the choice just is not remembered */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** A preference as React state; follows changes made elsewhere on the page or in another tab. */
export function usePref(name: PrefName): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => loadPref(name));
  useEffect(() => {
    const sync = () => setOn(loadPref(name));
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, [name]);
  return [on, (v: boolean) => { setOn(v); savePref(name, v); }];
}
