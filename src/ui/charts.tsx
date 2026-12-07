// Hand-drawn SVG charts: stacked bars (cost over time), donut (share). Colours come from colors.ts; every series is
// named in a legend and in the tooltip, so colour is never the only cue.
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import type { Bucket, SeriesPoint } from "../data/filter.js";
import { money } from "../data/format.js";
import { OTHER_COLOR, OTHER_KEY, foldKeys } from "./colors.js";

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setW(Math.max(200, Math.floor(el.getBoundingClientRect().width)));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function compactMoney(n: number): string {
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1e4) return `$${Math.round(n / 1e3)}K`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  if (n >= 10) return `$${Math.round(n)}`;
  return `$${n.toFixed(n === 0 ? 0 : 2).replace(/\.?0+$/, "") || "0"}`;
}

/** A tidy axis maximum and tick step for a data maximum. */
export function niceScale(max: number, ticks = 4): { max: number; step: number } {
  if (!(max > 0)) return { max: 1, step: 0.25 };
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
  return { max: step * Math.ceil(max / step), step };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const utcDay = (b: string): Date => new Date(Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5, 7)) - 1, Number(b.slice(8, 10)) || 1));
const monthDay = (d: Date): string => `${MONTHS[d.getUTCMonth()] ?? ""} ${d.getUTCDate()}`;

/** A day reads "Dec 5"; a week or month reads as its whole span, "Nov 30 – Dec 6" or "Dec 1–31" (`long` adds the year). */
export function bucketLabel(b: string, bucket: Bucket, long = false): string {
  const start = utcDay(b);
  if (bucket === "day") return long ? `${monthDay(start)}, ${start.getUTCFullYear()}` : monthDay(start);
  const end = bucket === "week"
    ? new Date(start.getTime() + 6 * 86_400_000)
    : new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  const span = start.getUTCMonth() === end.getUTCMonth() ? `${monthDay(start)}–${end.getUTCDate()}` : `${monthDay(start)} – ${monthDay(end)}`;
  return long ? `${span}, ${end.getUTCFullYear()}` : span;
}

const roundTop = (x: number, y: number, w: number, h: number, r: number): string => {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
};

export function Legend({ items }: { items: { key: string; color: string }[] }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.key}><i className="swatch" style={{ background: i.color }} />{i.key}</span>
      ))}
    </div>
  );
}

interface Hover { i: number; x: number }

export function StackedBars({ points, keys, colorOf, bucket, height = 260, labelOf, ariaLabel = "Cost over time, stacked by series" }: {
  points: SeriesPoint[]; keys: string[]; colorOf: (k: string) => string; bucket: Bucket; height?: number;
  /** Own axis / tooltip labels (the hourly chart); `long` is for the tooltip. */
  labelOf?: (bucket: string, long: boolean) => string; ariaLabel?: string;
}) {
  const label = (b: string, long: boolean) => (labelOf ? labelOf(b, long) : bucketLabel(b, bucket, long));
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<Hover | null>(null);
  const { shown, hasOther } = foldKeys(keys);
  const series = hasOther ? [...shown, OTHER_KEY] : shown;
  const colorFor = (k: string) => (k === OTHER_KEY ? OTHER_COLOR : colorOf(k));
  const partsOf = (p: SeriesPoint): Record<string, number> => {
    if (!hasOther) return p.parts;
    const out: Record<string, number> = {};
    let other = 0;
    for (const [k, v] of Object.entries(p.parts)) if (shown.includes(k)) out[k] = v; else other += v;
    if (other > 0) out[OTHER_KEY] = other;
    return out;
  };

  const m = { l: 52, r: 8, t: 8, b: 28 };
  const iw = Math.max(40, width - m.l - m.r);
  const ih = height - m.t - m.b;
  const n = Math.max(points.length, 1);
  const band = iw / n;
  const barW = Math.max(2, Math.min(band * 0.72, 56));
  const { max, step } = niceScale(Math.max(0, ...points.map((p) => p.total)));
  const y = (v: number) => m.t + ih - (v / max) * ih;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(v);
  const every = Math.max(1, Math.ceil((n * (bucket === "day" || labelOf ? 64 : 104)) / iw));
  const hp = hover ? points[hover.i] : undefined;

  return (
    <div className="chart" ref={ref}>
      <Legend items={series.map((k) => ({ key: k, color: colorFor(k) }))} />
      <div style={{ position: "relative" }}>
        <svg viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={m.l} x2={m.l + iw} y1={y(t)} y2={y(t)} stroke="var(--grid)" strokeWidth={1} />
              <text className="axis-text" x={m.l - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">{compactMoney(t)}</text>
            </g>
          ))}
          {points.map((p, i) => {
            const cx = m.l + band * i + band / 2;
            const x0 = cx - barW / 2;
            let acc = 0;
            const parts = partsOf(p);
            const segs = series.filter((k) => (parts[k] ?? 0) > 0);
            return (
              <g key={p.bucket} className="bar" style={{ "--d": `${Math.min(i * 14, 420)}ms` } as CSSProperties} opacity={hover && hover.i !== i ? 0.55 : 1}>
                {segs.map((k, si) => {
                  const v = parts[k] ?? 0;
                  const top = y(acc + v);
                  const h = Math.max(0.5, y(acc) - top);
                  acc += v;
                  const common = { fill: colorFor(k), stroke: "var(--panel)", strokeWidth: 2 };
                  return si === segs.length - 1 && h > 4
                    ? <path key={k} d={roundTop(x0, top, barW, h, 3)} {...common} />
                    : <rect key={k} x={x0} y={top} width={barW} height={h} {...common} />;
                })}
                {i % every === 0 && (
                  <text className="axis-text" x={cx} y={height - 8} textAnchor="middle">{label(p.bucket, false)}</text>
                )}
              </g>
            );
          })}
          <line x1={m.l} x2={m.l + iw} y1={y(0)} y2={y(0)} stroke="var(--ink-strong)" strokeWidth={2} />
          {points.map((p, i) => (
            <rect key={`h${p.bucket}`} x={m.l + band * i} y={m.t} width={band} height={ih} fill="transparent"
              onMouseEnter={() => setHover({ i, x: m.l + band * i + band / 2 })} onMouseMove={() => setHover({ i, x: m.l + band * i + band / 2 })} />
          ))}
        </svg>
        {hover && hp && (
          <Tooltip x={hover.x} y={m.t + 8} width={width} title={label(hp.bucket, true)}
            rows={series.map((k) => ({ key: k, color: colorFor(k), value: partsOf(hp)[k] ?? 0 })).filter((r) => r.value > 0).sort((a, b) => b.value - a.value)}
            total={hp.total} />
        )}
      </div>
    </div>
  );
}

export function Tooltip({ x, y, width, title, rows, total }: {
  x: number; y: number; width: number; title: string; rows: { key: string; color: string; value: number }[]; total?: number;
}): ReactNode {
  const right = x > width / 2;
  return (
    <div className="tooltip" role="status" style={{ top: y, ...(right ? { right: Math.max(0, width - x + 12) } : { left: x + 12 }) }}>
      <b>{title}</b>
      {rows.slice(0, 8).map((r) => (
        <div className="row" key={r.key}><i className="swatch" style={{ background: r.color }} /><span className="grow">{r.key}</span><span className="num">{money(r.value)}</span></div>
      ))}
      {total !== undefined && <div className="row" style={{ marginTop: 4, fontWeight: 700 }}><span className="grow">Total</span><span className="num">{money(total)}</span></div>}
    </div>
  );
}

export interface Slice { key: string; value: number; color: string }

const arc = (cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string => {
  const p = (r: number, a: number) => `${(cx + r * Math.sin(a)).toFixed(2)},${(cy - r * Math.cos(a)).toFixed(2)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(r1, a0)}A${r1},${r1} 0 ${large} 1 ${p(r1, a1)}L${p(r0, a1)}A${r0},${r0} 0 ${large} 0 ${p(r0, a0)}Z`;
};

export function Donut({ slices, centerLabel }: { slices: Slice[]; centerLabel: string }) {
  const [hot, setHot] = useState<string | null>(null);
  const total = slices.reduce((a, s) => a + s.value, 0);
  const size = 220;
  const c = size / 2;
  let angle = 0;
  const arcs = slices.filter((s) => s.value > 0).map((s) => {
    const sweep = total > 0 ? (s.value / total) * Math.PI * 2 : 0;
    const a0 = angle;
    angle += sweep;
    const full = sweep >= Math.PI * 2 - 1e-6;
    const d = full
      ? `${arc(c, c, 62, 100, 0, Math.PI)}${arc(c, c, 62, 100, Math.PI, Math.PI * 2 - 1e-4)}`
      : arc(c, c, 62, 100, a0, a0 + sweep);
    return { ...s, d, share: s.value / total };
  });
  const hs = hot ? arcs.find((a) => a.key === hot) : undefined;
  return (
    <div className="donut-wrap">
      <div className="chart">
        <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Cost share" onMouseLeave={() => setHot(null)}>
          {arcs.map((a) => (
            <path key={a.key} d={a.d} fill={a.color} stroke="var(--panel)" strokeWidth={2} opacity={hot && hot !== a.key ? 0.5 : 1}
              onMouseEnter={() => setHot(a.key)} />
          ))}
          <text x={c} y={c - 6} textAnchor="middle" className="axis-text" style={{ fontWeight: 600 }}>{hs ? hs.key.slice(0, 18) : "Total cost"}</text>
          <text x={c} y={c + 16} textAnchor="middle" style={{ fontSize: 16, fontWeight: 700, fill: "var(--ink)", fontVariantNumeric: "tabular-nums" }}>
            {hs ? `${(hs.share * 100).toFixed(1)}%` : centerLabel}
          </text>
        </svg>
      </div>
      <div className="donut-legend">
        {arcs.map((a) => (
          <div key={a.key} className={`row ${hot === a.key ? "hot" : ""}`} onMouseEnter={() => setHot(a.key)} onMouseLeave={() => setHot(null)}>
            <i className="swatch" style={{ background: a.color }} /><span className="grow" title={a.key}>{a.key}</span>
            <span className="num">{money(a.value)}</span><span className="num" style={{ width: 44 }}>{(a.share * 100).toFixed(a.share < 0.1 ? 1 : 0)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HBars({ rows, colorOf, format = money }: {
  rows: { key: string; value: number }[]; colorOf: (k: string) => string; format?: (n: number) => string;
}) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div className="hbar" key={r.key}>
          <span className="label" title={r.key}>{r.key}</span>
          <span className="num">{format(r.value)}</span>
          <div className="track"><div className="fill" style={{ width: `${max > 0 ? (r.value / max) * 100 : 0}%`, background: colorOf(r.key) }} /></div>
        </div>
      ))}
    </div>
  );
}
