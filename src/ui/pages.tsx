// The dashboard pages. Every page filters client-side with the pure helpers in src/data/filter.ts.
import { useMemo, useState } from "react";
import { usePref } from "./prefs.js";
import { DETAIL_LABELS, DETAIL_PRESETS, type DetailPreset, type HourRow, buildDetailed, hasFractionalOffset, resolveWindow, startOfLocalDay, toLocalInput } from "../data/detailed.js";
import {
  type Agg, type Bucket, type FilteredSession, addDays, aggregate, aggregateSessions, costSeries, dayString, filterFlat, filterSessions, previousRange, sessionCounts, sumFlat, toCsv,
} from "../data/filter.js";
import { delta, duration, money, percent, tokens } from "../data/format.js";
import { Donut, HBars, StackedBars, bucketLabel } from "./charts.js";
import { OTHER_COLOR, OTHER_KEY, foldKeys } from "./colors.js";
import { Icon } from "./Icon.js";
import { type Column, DataTable, type FooterRow, EmptyState, Panel, Seg, Tile, downloadText, sortRows, useData, useSort } from "./parts.js";

const when = (iso: string | null): string => {
  if (!iso) return "–";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "–";
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
};

const NoMatch = () => <EmptyState title="Nothing matches these filters">Try a wider date range or remove a filter.</EmptyState>;

// ---------------------------------------------------------------- Overview

export function OverviewPage() {
  const { resp, flat, filters, range, colors } = useData();
  const [bucket, setBucket] = useState<Bucket>("day");
  const [by, setBy] = useState<"agent" | "model">("agent");
  const [asTable, setAsTable] = useState(false);

  const rows = useMemo(() => filterFlat(flat, filters, range), [flat, filters, range]);
  const prevRange = previousRange(range);
  const prevRows = useMemo(() => (prevRange ? filterFlat(flat, filters, prevRange) : null), [flat, filters, prevRange?.from, prevRange?.to]);
  const sessions = useMemo(() => filterSessions(resp.data.sessions, filters, range), [resp.data.sessions, filters, range]);
  const prevSessions = useMemo(() => (prevRange ? filterSessions(resp.data.sessions, filters, prevRange) : null), [resp.data.sessions, filters, prevRange?.from, prevRange?.to]);

  const now = sumFlat(rows);
  const before = prevRows ? sumFlat(prevRows) : null;
  const cacheShare = now.total > 0 ? now.cacheRead / now.total : 0;
  const prevShare = before && before.total > 0 ? before.cacheRead / before.total : null;
  const pp = prevShare === null ? null : (cacheShare - prevShare) * 100;
  const series = useMemo(() => costSeries(rows, bucket, by, range), [rows, bucket, by, range]);
  const colorOf = by === "agent" ? colors.agent : colors.model;
  const topModels = aggregate(rows, "model").slice(0, 5);
  const topProjects = aggregateSessions(sessions, "project").slice(0, 5);
  const [showWindow] = usePref("claudeWindow");
  const active = showWindow && resp.data.blocks.some((b) => b.isActive && !b.isGap);

  if (rows.length === 0 && sessions.length === 0) return <><NoMatch />{active && <BlockCard />}</>;
  return (
    <div className="stack">
      <div className="grid kpis" style={{ marginBottom: 0 }}>
        <Tile tone="violet" label="Cost" value={money(now.cost)} delta={before ? delta(now.cost, before.cost) : null} />
        <Tile tone="pink" label="Tokens" value={tokens(now.total)} delta={before ? delta(now.total, before.total) : null} />
        <Tile tone="orange" label="Sessions" value={sessions.length.toLocaleString("en-US")} delta={prevSessions ? delta(sessions.length, prevSessions.length) : null} />
        <Tile tone="teal" label="Cache reads" value={percent(now.cacheRead, now.total)}
          delta={pp === null ? null : { text: `${pp >= 0 ? "+" : "-"}${Math.abs(pp).toFixed(1)} pt`, sign: Math.abs(pp) < 0.05 ? "flat" : pp > 0 ? "up" : "down" }} />
      </div>

      <Panel lift={false} title="Cost over time" right={
        <>
          <Seg small label="Group by period" value={bucket} onChange={setBucket} options={[{ key: "day", label: "Day" }, { key: "week", label: "Week" }, { key: "month", label: "Month" }]} />
          <Seg small label="Stack by" value={by} onChange={setBy} options={[{ key: "agent", label: "Agent" }, { key: "model", label: "Model" }]} />
          <button type="button" className="btn sm" onClick={() => setAsTable((t) => !t)} aria-pressed={asTable}><Icon name={asTable ? "chart" : "table"} size={14} />{asTable ? "Chart" : "Table"}</button>
        </>
      }>
        {asTable ? <CostTable series={series} bucket={bucket} /> : <StackedBars points={series.points} keys={series.keys} colorOf={colorOf} bucket={bucket} />}
      </Panel>

      {active && <BlockCard />}

      <div className="grid two">
        <Panel title="Top models"><HBars rows={topModels.map((m) => ({ key: m.key, value: m.cost }))} colorOf={colors.model} /></Panel>
        <Panel title="Top projects">
          {topProjects.length === 0 ? <p className="s">No project data yet. Projects come from Claude Code sessions.</p>
            : <HBars rows={topProjects.map((m) => ({ key: m.key, value: m.cost }))} colorOf={colors.project} />}
        </Panel>
      </div>
    </div>
  );
}

function CostTable({ series, bucket }: { series: ReturnType<typeof costSeries>; bucket: Bucket }) {
  const { shown, hasOther } = foldKeys(series.keys);
  const cols = hasOther ? [...shown, OTHER_KEY] : shown;
  const part = (p: (typeof series.points)[number], k: string) =>
    k === OTHER_KEY ? Object.entries(p.parts).filter(([key]) => !shown.includes(key)).reduce((a, [, v]) => a + v, 0) : (p.parts[k] ?? 0);
  return (
    <div className="table-wrap" style={{ maxHeight: 320 }}>
      <table>
        <caption className="visually-hidden">Cost per period and series</caption>
        <thead><tr><th>Period</th>{cols.map((c) => <th key={c} className="num">{c}</th>)}<th className="num">Total</th></tr></thead>
        <tbody>
          {[...series.points].reverse().map((p) => (
            <tr key={p.bucket}><td>{bucketLabel(p.bucket, bucket, true)}</td>{cols.map((c) => <td key={c} className="num">{money(part(p, c))}</td>)}<td className="num"><b>{money(p.total)}</b></td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BlockCard() {
  const { resp } = useData();
  const b = resp.data.blocks.find((x) => x.isActive && !x.isGap);
  if (!b) return null;
  const start = new Date(b.start).getTime();
  const end = new Date(b.end).getTime();
  const now = Date.now();
  const left = b.projection?.remainingMinutes ?? Math.max(0, (end - now) / 60000);
  const pct = Math.min(100, Math.max(0, ((now - start) / (end - start || 1)) * 100));
  return (
    <section className="panel block-card">
      <h2 className="panel-title">Claude 5-hour limit window <span className="pill live-pill" title="You have used Claude in the last 5 hours, so a window is open">Open now</span></h2>
      <p className="block-intro">Claude Pro and Max plans reset your usage limit every 5 hours, starting from your first message. This is what you have used in the window that is open now.</p>
      <div className="block-stats">
        <div><div className="k">Used so far</div><div className="v">{money(b.cost)}</div></div>
        <div><div className="k">Spending rate (per hour)</div><div className="v">{b.burnRate ? money(b.burnRate.costPerHour) : "–"}</div></div>
        <div><div className="k">Expected by window end</div><div className="v">{b.projection ? money(b.projection.totalCost) : "–"}</div></div>
        <div><div className="k">Window resets in</div><div className="v">{duration(left)}</div></div>
      </div>
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Time used in this window"><div style={{ width: `${pct}%` }} /></div>
      <p className="s" style={{ marginTop: 8 }}>Window started {when(b.start)} · {tokens(b.tokens.total)} tokens · {b.models.join(", ") || "no models"}</p>
    </section>
  );
}

// ---------------------------------------------------------------- Agents / Models / Projects

type Kind = "agent" | "model" | "project";
const KIND: Record<Kind, { title: string; one: string }> = {
  agent: { title: "Agents", one: "Agent" }, model: { title: "Models", one: "Model" }, project: { title: "Projects", one: "Project" },
};

export function BreakdownPage({ kind }: { kind: Kind }) {
  const { resp, flat, filters, range, colors } = useData();
  const colorOf = colors[kind];
  const [sort, onSort] = useSort({ id: "cost", dir: "desc" });
  const sessions = useMemo(() => filterSessions(resp.data.sessions, filters, range), [resp.data.sessions, filters, range]);
  const rows: Agg[] = useMemo(() => {
    if (kind === "project") return aggregateSessions(sessions, "project");
    const base = aggregate(filterFlat(flat, filters, range), kind);
    const counts = sessionCounts(sessions, kind);
    return base.map((a) => ({ ...a, sessions: counts.get(a.key) ?? 0 }));
  }, [kind, flat, filters, range, sessions]);
  const totalCost = rows.reduce((a, r) => a + r.cost, 0);

  const cols: Column<Agg>[] = [
    { id: "name", label: KIND[kind].one, get: (r) => r.key, cell: (r) => <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><i className="swatch" style={{ background: colorOf(r.key) }} />{r.key}</span> },
    { id: "cost", label: "Cost", num: true, get: (r) => r.cost, cell: (r) => money(r.cost) },
    { id: "total", label: "Tokens", num: true, get: (r) => r.total, cell: (r) => tokens(r.total) },
    { id: "input", label: "Input", num: true, hidePhone: true, get: (r) => r.input, cell: (r) => tokens(r.input) },
    { id: "output", label: "Output", num: true, hidePhone: true, get: (r) => r.output, cell: (r) => tokens(r.output) },
    { id: "cw", label: "Cache write", num: true, hidePhone: true, get: (r) => r.cacheWrite, cell: (r) => tokens(r.cacheWrite) },
    { id: "cr", label: "Cache read", num: true, hidePhone: true, get: (r) => r.cacheRead, cell: (r) => tokens(r.cacheRead) },
    { id: "sessions", label: "Sessions", num: true, get: (r) => r.sessions },
    { id: "share", label: "Share", num: true, get: (r) => r.cost, cell: (r) => percent(r.cost, totalCost) },
  ];
  if (rows.length === 0) return <NoMatch />;

  const top = rows.filter((r) => r.cost > 0);
  const head = top.slice(0, 7);
  const rest = top.slice(7).reduce((a, r) => a + r.cost, 0);
  const slices = [...head.map((r) => ({ key: r.key, value: r.cost, color: colorOf(r.key) })), ...(rest > 0 ? [{ key: `Other (${top.length - 7})`, value: rest, color: OTHER_COLOR }] : [])];

  return (
    <div className="stack">
      <Panel lift={false} title={`Cost share by ${KIND[kind].one.toLowerCase()}`}><Donut slices={slices} centerLabel={money(totalCost)} /></Panel>
      <Panel lift={false} title={KIND[kind].title}>
        <DataTable rows={sortRows(rows, cols, sort)} cols={cols} sort={sort} onSort={onSort} rowKey={(r) => r.key} caption={`${KIND[kind].title}: cost and tokens`} />
        {kind === "project" && <p className="s" style={{ marginTop: 8 }}>Projects are known for Claude Code sessions; other agents appear as “Unknown”.</p>}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------- Sessions

const PAGE = 50;

export function SessionsPage() {
  const { resp, filters, range, setFilters, colors } = useData();
  const [sort, onSort] = useSort({ id: "last", dir: "desc" });
  const [page, setPage] = useState(0);
  const rows = useMemo(() => filterSessions(resp.data.sessions, filters, range, true), [resp.data.sessions, filters, range]);
  const cols: Column<FilteredSession>[] = [
    { id: "agent", label: "Agent", get: (r) => r.session.agent, cell: (r) => <span className="tag" style={{ borderColor: colors.agent(r.session.agent) }}>{r.session.agent}</span> },
    { id: "project", label: "Project", get: (r) => r.session.project ?? "", cell: (r) => r.session.project ?? "–" },
    { id: "models", label: "Models", wrap: true, hidePhone: true, get: (r) => r.models.map((m) => m.model).join(", "), cell: (r) => r.models.map((m) => <span className="tag" key={m.model}>{m.model}</span>) },
    { id: "first", label: "First activity", hidePhone: true, get: (r) => r.session.first ?? "", cell: (r) => when(r.session.first) },
    { id: "last", label: "Last activity", get: (r) => r.session.last, cell: (r) => when(r.session.last) },
    { id: "tokens", label: "Tokens", num: true, get: (r) => r.tokens.total, cell: (r) => tokens(r.tokens.total) },
    { id: "cost", label: "Cost", num: true, get: (r) => r.cost, cell: (r) => money(r.cost) },
  ];
  const sorted = useMemo(() => sortRows(rows, cols, sort), [rows, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const p = Math.min(page, pages - 1);
  const totalCost = rows.reduce((a, r) => a + r.cost, 0);
  const totalTokens = rows.reduce((a, r) => a + r.tokens.total, 0);

  const exportCsv = () =>
    downloadText("sessions.csv", toCsv(
      ["session", "agent", "project", "models", "first_activity", "last_activity", "input_tokens", "output_tokens", "cache_write_tokens", "cache_read_tokens", "total_tokens", "cost_usd"],
      sorted.map((r) => [r.session.id, r.session.agent, r.session.project ?? "", r.models.map((m) => m.model).join("; "), r.session.first ?? "", r.session.last,
        r.tokens.input, r.tokens.output, r.tokens.cacheWrite, r.tokens.cacheRead, r.tokens.total, r.cost.toFixed(4)]),
    ));

  return (
    <Panel lift={false} title={`${rows.length.toLocaleString("en-US")} sessions · ${money(totalCost)}`} right={
      <>
        <label className="s">Min cost $ <input className="field" type="number" min={0} step={1} style={{ width: 80 }} value={filters.minCost || ""} placeholder="0"
          onChange={(e) => { setFilters({ minCost: Math.max(0, Number(e.target.value) || 0) }); setPage(0); }} /></label>
        <button type="button" className="btn sm" onClick={exportCsv} disabled={rows.length === 0}><Icon name="download" size={14} />Export CSV</button>
      </>
    }>
      {rows.length === 0 ? <NoMatch /> : (
        <>
          <DataTable rows={sorted.slice(p * PAGE, p * PAGE + PAGE)} cols={cols} sort={sort} onSort={(id, n) => { onSort(id, n); setPage(0); }} rowKey={(r) => `${r.session.agent}:${r.session.id}`} caption="Sessions"
            footer={[{ key: "total", total: true, cells: { agent: "Cost of this period", tokens: tokens(totalTokens), cost: money(totalCost) } }]} />
          <div className="table-foot">
            <button type="button" className="btn sm" disabled={p === 0} onClick={() => setPage(p - 1)}><Icon name="left" size={14} />Previous</button>
            <span>Page {p + 1} of {pages}</span>
            <button type="button" className="btn sm" disabled={p >= pages - 1} onClick={() => setPage(p + 1)}>Next<Icon name="right" size={14} /></button>
            <span className="spacer" />
            <span>Showing {p * PAGE + 1}–{Math.min(sorted.length, (p + 1) * PAGE)} of {sorted.length}</span>
          </div>
        </>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- Detailed usage

const hhmm = (d: Date) => d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
const dayShort = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
const stamp = (d: Date) => `${dayShort(d)}, ${hhmm(d)}`;
/** Local time span of an hourly bucket: "Dec 5, 14:00–15:00" (half-hour zones show "23:30–00:30"). */
const hourSpan = (startIso: string): string => {
  const a = new Date(startIso);
  return `${stamp(a)}–${hhmm(new Date(a.getTime() + 3_600_000))}`;
};
const OTHER_AGENTS = "Other agents (daily totals)";

export function DetailedPage() {
  const { resp, flat, filters, detail, setDetail } = useData();
  const [sort, onSort] = useSort({ id: "start", dir: "desc" });
  const now = useMemo(() => new Date(), [resp.updatedAt, detail.preset, detail.from, detail.to]);
  const win = useMemo(() => resolveWindow(detail, now), [detail, now]);
  const result = useMemo(() => (win ? buildDetailed({ hours: resp.data.hours, flat, window: win, filters }) : null), [resp.data.hours, flat, win, filters]);

  const pick = (preset: DetailPreset) => {
    if (preset === "custom" && !detail.from) setDetail({ preset, from: toLocalInput(startOfLocalDay(addDays(dayString(now), -1))), to: toLocalInput(now) });
    else setDetail({ preset });
  };

  const rows: HourRow[] = result?.rows ?? [];
  const cols: Column<HourRow>[] = [
    { id: "start", label: "Time (local)", get: (r) => r.start, cell: (r) => hourSpan(r.start) },
    { id: "models", label: "Models", wrap: true, hidePhone: true, get: (r) => r.models.join(", "), cell: (r) => r.models.map((m) => <span className="tag" key={m}>{m}</span>) },
    { id: "input", label: "Input", num: true, hidePhone: true, get: (r) => r.tokens.input, cell: (r) => tokens(r.tokens.input) },
    { id: "output", label: "Output", num: true, hidePhone: true, get: (r) => r.tokens.output, cell: (r) => tokens(r.tokens.output) },
    { id: "cw", label: "Cache write", num: true, hidePhone: true, get: (r) => r.tokens.cacheWrite, cell: (r) => tokens(r.tokens.cacheWrite) },
    { id: "cr", label: "Cache read", num: true, hidePhone: true, get: (r) => r.tokens.cacheRead, cell: (r) => tokens(r.tokens.cacheRead) },
    { id: "total", label: "Total tokens", num: true, get: (r) => r.tokens.total, cell: (r) => tokens(r.tokens.total) },
    { id: "cost", label: "Cost", num: true, get: (r) => r.cost, cell: (r) => money(r.cost) },
  ];
  const sorted = useMemo(() => sortRows(rows, cols, sort), [rows, sort]);

  const footer: FooterRow[] = [];
  if (result?.other) {
    const o = result.other;
    footer.push({ key: "other", cells: { start: OTHER_AGENTS, input: tokens(o.input), output: tokens(o.output), cw: tokens(o.cacheWrite), cr: tokens(o.cacheRead), total: tokens(o.total), cost: money(o.cost) } });
  }
  if (result) {
    const t = result.totals;
    footer.push({ key: "total", total: true, cells: { start: "Cost of this period", input: tokens(t.input), output: tokens(t.output), cw: tokens(t.cacheWrite), cr: tokens(t.cacheRead), total: tokens(t.total), cost: money(t.cost) } });
  }

  const long = win ? win.to.getTime() - win.from.getTime() > 36 * 3_600_000 : false;
  const labelOf = (b: string, longLabel: boolean): string => {
    const d = new Date(b);
    return longLabel ? hourSpan(b) : long ? `${dayShort(d)} ${String(d.getHours()).padStart(2, "0")}h` : hhmm(d);
  };

  return (
    <div className="stack">
      <div className="filters">
        <div className="filter-row">
          <Seg label="Time window" value={detail.preset} options={DETAIL_PRESETS.map((p) => ({ key: p, label: DETAIL_LABELS[p] }))} onChange={pick} />
          {detail.preset === "custom" && (
            <>
              <label className="s">From <input className="field" type="datetime-local" value={detail.from} max={detail.to || undefined} onChange={(e) => setDetail({ from: e.target.value })} /></label>
              <label className="s">to <input className="field" type="datetime-local" value={detail.to} min={detail.from || undefined} onChange={(e) => setDetail({ to: e.target.value })} /></label>
            </>
          )}
          {win && <span className="s window-text">{stamp(win.from)} to {stamp(win.to)}</span>}
        </div>
      </div>

      {!win || !result ? (
        <EmptyState title="Pick a start and an end">Choose a start that is before the end to see the hours in between.</EmptyState>
      ) : (
        <>
          <Panel lift={false} title="Cost per hour">
            <StackedBars points={result.chart} keys={["Cost"]} colorOf={() => "var(--c1)"} bucket="day" labelOf={labelOf} ariaLabel="Cost per hour" />
          </Panel>
          <Panel lift={false} title={`${rows.length.toLocaleString("en-US")} ${rows.length === 1 ? "hour" : "hours"} with usage`}>
            {rows.length === 0 && !result.other ? <NoMatch /> : (
              <DataTable rows={sorted} cols={cols} sort={sort} onSort={onSort} rowKey={(r) => r.id} caption="Usage per hour, with the cost of the period in the last row" footer={footer} />
            )}
            <p className="s" style={{ marginTop: 8 }}>
              Counted per hour.{hasFractionalOffset(now) && " Your time zone is not a whole number of hours from UTC, so edge hours may begin up to 30 minutes early."}
              {" "}Hours cover Claude Code only.
            </p>
            {result.otherSkipped && <p className="s" style={{ marginTop: 4 }}>Other agents are only tracked per day, so they are not included in hour windows.</p>}
          </Panel>
        </>
      )}
    </div>
  );
}
