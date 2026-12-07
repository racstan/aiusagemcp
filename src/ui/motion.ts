// Animations and transitions: off unless turned on in Settings. Saved in localStorage "aiusagemcp.motion";
// index.html applies it before the first paint as <html data-motion="on|off">, and styles.css reads that.

export const MOTION_KEY = "aiusagemcp.motion";

export const parseMotion = (v: string | null | undefined): boolean => v === "on";

export function loadMotion(): boolean {
  try {
    return parseMotion(localStorage.getItem(MOTION_KEY));
  } catch {
    return false;
  }
}

export function applyMotion(on: boolean): void {
  try {
    localStorage.setItem(MOTION_KEY, on ? "on" : "off");
  } catch {
    /* private mode: the choice just is not remembered */
  }
  document.documentElement.dataset.motion = on ? "on" : "off";
}

/** The system asks for less motion: animations stay off whatever the setting says. */
export const systemReducesMotion = (): boolean => {
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};
