// Number formatting shared by the CLI summary and the dashboard. Money as $1,234.56; tokens as 5.6M / 712K.

export function money(n: number): string {
  const v = Number.isFinite(n) ? n : 0;
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function tokens(n: number): string {
  const v = Number.isFinite(n) ? n : 0;
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(a >= 1e10 ? 1 : 2).replace(/\.?0+$/, "")}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, "")}M`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, "")}K`;
  return String(Math.round(v));
}

export const percent = (part: number, whole: number): string => (whole > 0 ? `${((part / whole) * 100).toFixed(whole > 0 && part / whole < 0.1 ? 1 : 0)}%` : "0%");

/** "+12%" / "-8%" / "new" / null when there is nothing to compare. */
export function delta(now: number, before: number): { text: string; sign: "up" | "down" | "flat" } | null {
  if (before <= 0) return now > 0 ? { text: "new", sign: "up" } : null;
  const p = ((now - before) / before) * 100;
  if (Math.abs(p) < 0.5) return { text: "0%", sign: "flat" };
  return { text: `${p > 0 ? "+" : "-"}${Math.abs(p).toFixed(Math.abs(p) >= 10 ? 0 : 1)}%`, sign: p > 0 ? "up" : "down" };
}

export function duration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}
