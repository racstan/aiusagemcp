// Small shared pieces: the data context, panels, tiles, segmented control, states and the sortable table.
import { type ReactNode, createContext, useContext, useState } from "react";
import type { DetailChoice } from "../data/detailed.js";
import type { DateRange, Filters, Flat, SortDir } from "../data/filter.js";
import { sortBy } from "../data/filter.js";
import type { SourceError, UsageResponse } from "../data/types.js";
import type { Colors } from "./colors.js";
import { Icon } from "./Icon.js";

export interface DataCtx {
  resp: UsageResponse;
  filters: Filters;
  setFilters: (patch: Partial<Filters>) => void;
  detail: DetailChoice;
  setDetail: (patch: Partial<DetailChoice>) => void;
  today: string;
  range: DateRange;
  flat: Flat[];
  colors: Colors;
  agents: string[];
  models: string[];
}
export const DataContext = createContext<DataCtx | null>(null);
export const useData = (): DataCtx => {
  const c = useContext(DataContext);
  if (!c) throw new Error("DataContext missing");
  return c;
};

export function Panel({ title, right, children, lift = true, className = "" }: { title?: ReactNode; right?: ReactNode; children: ReactNode; lift?: boolean; className?: string }) {
  return (
    <section className={`panel ${lift ? "lift" : ""} ${className}`}>
      {(title || right) && <h2 className="panel-title">{title}<span className="spacer" />{right}</h2>}
      {children}
    </section>
  );
}

export function Seg<T extends string>({ value, options, onChange, label, small }: { value: T; options: { key: T; label: string }[]; onChange: (v: T) => void; label: string; small?: boolean }) {
  return (
    <div className={`seg ${small ? "sm" : ""}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" className={o.key === value ? "on" : ""} aria-pressed={o.key === value} onClick={() => onChange(o.key)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Tile({ tone, label, value, delta }: { tone: "violet" | "pink" | "orange" | "teal"; label: string; value: string; delta?: { text: string; sign: "up" | "down" | "flat" } | null; }) {
  return (
    <div className={`tile ${tone}`}>
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      <div className="tile-delta">
        {delta ? <>{delta.sign !== "flat" && <Icon name={delta.sign === "up" ? "up" : "down"} />}{delta.text} <span style={{ fontWeight: 400 }}>vs previous period</span></> : <span style={{ fontWeight: 400 }}>No earlier period to compare</span>}
      </div>
    </div>
  );
}

export function Skeleton({ h = 120, w = "100%" }: { h?: number; w?: number | string }) {
  return <div className="skeleton" style={{ height: h, width: w }} aria-hidden="true" />;
}

export function LoadingPage() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading usage">
      <div className="page-head"><h1 className="page-title">Reading your usage logs…</h1><span className="page-sub">The first load takes a few seconds.</span></div>
      <div className="grid kpis">{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={112} />)}</div>
      <div className="stack"><Skeleton h={320} /><div className="grid two"><Skeleton h={200} /><Skeleton h={200} /></div></div>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="panel empty" style={{ marginTop: 0 }}>
      <Icon name="inbox" size={32} />
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </div>
  );
}

export function ErrorBox({ errors, title = "Could not read some usage data" }: { errors: SourceError[]; title?: string }) {
  const names: Record<SourceError["source"], string> = { usage: "usage (daily and sessions)", projects: "Claude projects", blocks: "Claude 5-hour limit window", hours: "hourly usage" };
  return (
    <div className="panel errbox" role="alert">
      <h2><Icon name="warning" size={18} />{title}</h2>
      {errors.map((e) => (
        <p key={e.source}><b>{names[e.source]}:</b> <code>{e.message}</code></p>
      ))}
      <p className="s">Other pages keep working with whatever loaded. Press Refresh to try again.</p>
    </div>
  );
}

// ---- sorting + table

export interface Sort { id: string; dir: SortDir }

export function useSort(initial: Sort): [Sort, (id: string, numeric?: boolean) => void] {
  const [sort, setSort] = useState<Sort>(initial);
  return [sort, (id, numeric) => setSort((s) => (s.id === id ? { id, dir: s.dir === "asc" ? "desc" : "asc" } : { id, dir: numeric ? "desc" : "asc" }))];
}

export interface Column<T> {
  id: string;
  label: string;
  num?: boolean;
  wrap?: boolean;
  hidePhone?: boolean;
  get: (r: T) => string | number;
  cell?: (r: T) => ReactNode;
}

export const sortRows = <T,>(rows: T[], cols: Column<T>[], sort: Sort): T[] => {
  const col = cols.find((c) => c.id === sort.id) ?? cols[0];
  return col ? sortBy(rows, col.get, sort.dir) : rows;
};

/** A row under the table body that stays at the bottom of the scroll area. `cells` is keyed by column id. */
export interface FooterRow { key: string; cells: Record<string, ReactNode>; total?: boolean }

export function DataTable<T>({ rows, cols, sort, onSort, rowKey, caption, footer }: {
  rows: T[]; cols: Column<T>[]; sort: Sort; onSort: (id: string, numeric?: boolean) => void; rowKey: (r: T) => string; caption: string; footer?: FooterRow[];
}) {
  return (
    <div className="table-wrap">
      <table>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.id} className={`sortable ${c.num ? "num" : ""} ${c.hidePhone ? "hide-phone" : ""}`} aria-sort={sort.id === c.id ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                onClick={() => onSort(c.id, c.num)} tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSort(c.id, c.num); } }}>
                {c.label}{sort.id === c.id && <Icon name={sort.dir === "asc" ? "up" : "down"} size={12} className="sort-arrow" />}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)}>
              {cols.map((c) => (
                <td key={c.id} className={`${c.num ? "num" : ""} ${c.wrap ? "wrap" : ""} ${c.hidePhone ? "hide-phone" : ""}`}>{c.cell ? c.cell(r) : c.get(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer && footer.length > 0 && (
          <tfoot>
            {footer.map((f, i) => (
              <tr key={f.key} className={f.total ? "foot-total" : "foot-extra"} style={{ "--foot-bottom": `${(footer.length - 1 - i) * 38}px` } as React.CSSProperties}>
                {cols.map((c) => (
                  <td key={c.id} className={`${c.num ? "num" : ""} ${c.hidePhone ? "hide-phone" : ""}`}>{f.cells[c.id] ?? null}</td>
                ))}
              </tr>
            ))}
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** Saves text as a file in the browser. */
export function downloadText(name: string, text: string, type = "text/csv;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
