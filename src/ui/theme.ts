// Theme choice: System, Light or Dark, saved in localStorage "aiusagemcp.theme". index.html applies it
// before the first paint; this keeps it up to date. <html data-theme> is "light" or "dark".

export type ThemeChoice = "system" | "light" | "dark";
export const THEME_KEY = "aiusagemcp.theme";

export const parseTheme = (v: string | null | undefined): ThemeChoice => (v === "light" || v === "dark" ? v : "system");

export const resolveTheme = (c: ThemeChoice, systemDark: boolean): "light" | "dark" =>
  c === "dark" || (c === "system" && systemDark) ? "dark" : "light";

export const themeLabel = (c: ThemeChoice): string => (c === "system" ? "System" : c === "light" ? "Light" : "Dark");

export function loadTheme(): ThemeChoice {
  try {
    return parseTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return "system";
  }
}

export function applyTheme(c: ThemeChoice): void {
  try {
    localStorage.setItem(THEME_KEY, c);
  } catch {
    /* private mode: the choice just is not remembered */
  }
  document.documentElement.dataset.theme = resolveTheme(c, matchMedia("(prefers-color-scheme: dark)").matches);
}
