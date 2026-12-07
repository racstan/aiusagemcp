// The page frame: top bar, sidebar, filter bar and the page for the current address (the location hash).
import { useCallback, useEffect, useMemo, useState } from "react";
import type { DetailChoice } from "../data/detailed.js";
import { type Filters, dayString, filterFlat, flattenDaily, resolveRange } from "../data/filter.js";
import { SettingsPage } from "./Settings.js";
import { SPONSOR_LINKS, SponsorMenu } from "./Sponsor.js";
import { makeColors } from "./colors.js";
import { FilterBar } from "./FilterBar.js";
import { Icon, type IconName } from "./Icon.js";
import { LOGO } from "./logo.js";
import { BreakdownPage, DetailedPage, OverviewPage, SessionsPage } from "./pages.js";
import { DataContext, type DataCtx, EmptyState, ErrorBox, LoadingPage, Seg } from "./parts.js";
import { PAGES, PAGE_TITLES, type Loc, type PageName, formatHash, parseHash } from "./route.js";
import { type ThemeChoice, applyTheme, loadTheme, themeLabel } from "./theme.js";
import { useUsage } from "./useResource.js";

const SIDEBAR_KEY = "aiusagemcp.sidebar-collapsed";
const isPhone = () => matchMedia("(max-width: 900px)").matches;
const ICONS: Record<PageName, IconName> = { overview: "overview", agents: "agents", models: "models", projects: "projects", sessions: "sessions", detailed: "detailed", settings: "settings" };

const THEMES = (["system", "light", "dark"] as ThemeChoice[]).map((t) => ({ key: t, label: themeLabel(t) }));

function BrandMark() {
  return (
    <svg className="brand-mark" viewBox={`0 0 ${LOGO.width} ${LOGO.height}`} aria-hidden="true">
      <path d={LOGO.d} fill="var(--primary)" fillRule="evenodd" />
    </svg>
  );
}

export function App() {
  const [loc, setLoc] = useState<Loc>(() => parseHash(window.location.hash));
  const [theme, setTheme] = useState<ThemeChoice>(loadTheme);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(SIDEBAR_KEY) === "1"; } catch { return false; }
  });
  const usage = useUsage();

  useEffect(() => {
    const onHash = () => setLoc(parseHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const f = () => applyTheme("system");
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    document.title = `${PAGE_TITLES[loc.page]} · aiusagemcp`;
    window.scrollTo(0, 0);
  }, [loc.page]);

  const setFilters = useCallback((patch: Partial<Filters>) => {
    const filters = { ...loc.filters, ...patch };
    history.replaceState(null, "", formatHash(loc.page, filters, loc.detail));
    setLoc({ ...loc, filters });
  }, [loc]);

  const setDetail = useCallback((patch: Partial<DetailChoice>) => {
    const detail = { ...loc.detail, ...patch };
    history.replaceState(null, "", formatHash(loc.page, loc.filters, detail));
    setLoc({ ...loc, detail });
  }, [loc]);

  const toggleSidebar = () => {
    if (isPhone()) { setMenuOpen((o) => !o); return; }
    setCollapsed((c) => {
      try { if (c) localStorage.removeItem(SIDEBAR_KEY); else localStorage.setItem(SIDEBAR_KEY, "1"); } catch { /* not remembered */ }
      return !c;
    });
  };

  const resp = usage.resp;
  const data = resp?.data;
  const flat = useMemo(() => flattenDaily(data?.daily ?? []), [data?.daily]);
  const colors = useMemo(() => makeColors(flat, data?.sessions ?? []), [flat, data?.sessions]);
  const today = dayString(new Date());
  const range = useMemo(() => resolveRange(loc.filters, today), [loc.filters, today]);
  const agents = useMemo(() => [...new Set([...flat.map((r) => r.agent), ...(data?.sessions ?? []).map((s) => s.agent)])].sort(), [flat, data?.sessions]);
  const models = useMemo(() => {
    const cost = new Map<string, number>();
    for (const r of flat) cost.set(r.model, (cost.get(r.model) ?? 0) + r.cost);
    return [...cost.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  }, [flat]);

  const ctx: DataCtx | null = resp ? { resp, filters: loc.filters, setFilters, detail: loc.detail, setDetail, today, range, flat, colors, agents, models } : null;
  const hasData = Boolean(data && (data.daily.length > 0 || data.sessions.length > 0 || data.blocks.length > 0 || data.hours.length > 0));
  const failedAll = Boolean(resp && resp.errors.length >= 4);
  const state = usage.offline ? "error" : usage.refreshing ? "refreshing" : resp && resp.errors.length > 0 ? "error" : "ok";
  const updated = resp?.updatedAt ? new Date(resp.updatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false }) : null;

  let body;
  if (usage.offline && !resp) {
    body = <ErrorBox title="Cannot reach the aiusagemcp server" errors={[{ source: "usage", message: usage.offline }]} />;
  } else if (!resp || !ctx || !resp.loaded) {
    body = <LoadingPage />;
  } else if (failedAll || (!hasData && resp.errors.length > 0)) {
    body = <ErrorBox errors={resp.errors} title="ccusage could not read your usage" />;
  } else if (!hasData) {
    body = (
      <EmptyState title="No usage found">
        ccusage did not find logs from any supported coding agent (Claude Code, Codex, Gemini CLI and others). Use one of them for a while, then press Refresh.
      </EmptyState>
    );
  } else if (loc.page !== "settings") {
    const page = loc.page;
    body = (
      <DataContext.Provider value={ctx}>
        {resp.errors.length > 0 && <div className="banner"><ErrorBox errors={resp.errors} /></div>}
        <FilterBar hideDate={page === "detailed"} />
        {page === "overview" && <OverviewPage />}
        {page === "detailed" && <DetailedPage />}
        {page === "sessions" && <SessionsPage />}
        {page === "agents" && <BreakdownPage kind="agent" />}
        {page === "models" && <BreakdownPage kind="model" />}
        {page === "projects" && <BreakdownPage kind="project" />}
      </DataContext.Provider>
    );
  }
  // Settings works without usage data, so it shows even while ccusage is loading or failing
  if (loc.page === "settings") body = <SettingsPage theme={theme} onTheme={(t) => { setTheme(t); applyTheme(t); }} />;

  return (
    <div className={`${menuOpen ? "menu-open" : ""} ${collapsed ? "collapsed" : ""}`}>
      <header className="topbar">
        <button type="button" className="btn icon-btn" onClick={toggleSidebar} aria-label="Toggle navigation"><Icon name={menuOpen ? "close" : "menu"} size={18} /></button>
        <div className="brand"><BrandMark /><span>aiusagemcp</span></div>
        <span className="spacer" />
        <div className="status" title={state === "error" ? "Some data could not be read" : state === "refreshing" ? "Refreshing" : "Data is fresh"}>
          <i className={`dot ${state === "refreshing" ? "refreshing" : state === "error" ? "error" : ""}`} />
          <span className="when">{state === "refreshing" ? "Refreshing…" : updated ? `Updated ${updated}` : "Loading…"}</span>
        </div>
        <button type="button" className="btn" onClick={usage.refresh} disabled={usage.refreshing}><Icon name="refresh" size={16} /><span className="hide-phone">Refresh</span></button>
        <SponsorMenu />
        <a className={`btn ${loc.page === "settings" ? "on" : ""}`} href={formatHash("settings", loc.filters, loc.detail)} aria-label="Settings"><Icon name="settings" size={16} /><span className="hide-phone">Settings</span></a>
        {/* On phones the theme lives in Settings only: the top bar has no room for it. */}
        <div className="theme-seg"><Seg label="Theme" value={theme} options={THEMES} onChange={(t) => { setTheme(t); applyTheme(t); }} /></div>
      </header>
      <div className="shell">
        <nav className="sidebar" aria-label="Pages">
          {PAGES.map((p) => (
            <a key={p} data-page={p} href={formatHash(p, loc.filters, loc.detail)} className={`nav-link ${p === loc.page ? "active" : ""}`} aria-current={p === loc.page ? "page" : undefined} onClick={() => setMenuOpen(false)}>
              <Icon name={ICONS[p]} size={18} />{PAGE_TITLES[p]}
            </a>
          ))}
          <div className="side-foot">
            <div className="side-sponsor">
              <Icon name="heart" size={12} />
              {SPONSOR_LINKS.map((l, i) => (
                <span key={l.href}>{i > 0 && " · "}<a href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a></span>
              ))}
            </div>
          </div>
        </nav>
        <div className="backdrop" onClick={() => setMenuOpen(false)} />
        <main>
          <div className="page" key={loc.page}>
            <div className="page-head">
              <h1 className="page-title">{PAGE_TITLES[loc.page]}</h1>
              {resp?.loaded && loc.page !== "detailed" && loc.page !== "settings" && <span className="page-sub">{rangeText(loc.filters, range)}</span>}
            </div>
            {body}
          </div>
        </main>
      </div>
    </div>
  );
}

function rangeText(f: Filters, r: { from: string | null; to: string | null }): string {
  if (f.range === "all") return "All time";
  if (r.from && r.to) return `${r.from} to ${r.to}`;
  return r.from ? `From ${r.from}` : r.to ? `Until ${r.to}` : "All time";
}
