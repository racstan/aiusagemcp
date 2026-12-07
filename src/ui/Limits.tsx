// The Warnings panel on Settings: usage limits that show a system notification once per period when crossed.
// Saved on the server (the settings file the MCP server reads too), not in this browser.
import { useCallback, useEffect, useState } from "react";
import { money, tokens } from "../data/format.js";
import { LIMIT_METRICS, LIMIT_PERIODS, MAX_CHECK_MINUTES, MIN_CHECK_MINUTES, type Limit, type LimitSettings, type LimitStatus, PERIOD_LABEL, newLimitId } from "../limits/limits.js";
import { Icon } from "./Icon.js";

interface LimitsResponse {
  settings: LimitSettings;
  path: string;
  statuses: LimitStatus[];
  /** Per agent: whether `aiusagemcp hook install --agent <id>` was run for it. */
  agents: { id: string; name: string; installed: boolean; installCommand: string }[];
}

const METRIC_LABEL: Record<Limit["metric"], string> = { cost: "Cost (USD)", tokens: "Tokens" };

async function call(method: string, url: string, body?: unknown): Promise<LimitsResponse> {
  const r = await fetch(url, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const j = (await r.json()) as LimitsResponse & { error?: string };
  if (!r.ok) throw new Error(j.error ?? `Server answered ${r.status}`);
  return j;
}

function Used({ s }: { s: LimitStatus | undefined }) {
  if (!s) return <span className="s">Not checked yet</span>;
  const pct = Math.min(100, s.ratio * 100);
  const used = s.limit.metric === "cost" ? money(s.used) : tokens(s.used);
  return (
    <div className="limit-used">
      <div className={`progress ${s.over ? "over" : ""}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Used of this limit"><div style={{ width: `${pct}%` }} /></div>
      <span className="s">{used} used · {Math.round(s.ratio * 100)}%{s.over ? " · over the limit" : ""}</span>
    </div>
  );
}

export function LimitsPanel() {
  const [resp, setResp] = useState<LimitsResponse>();
  const [draft, setDraft] = useState<Limit[]>([]);
  const [notifications, setNotifications] = useState(true);
  const [agentHook, setAgentHook] = useState(true);
  const [minutes, setMinutes] = useState(5);
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);

  const take = useCallback((r: LimitsResponse) => {
    setResp(r);
    setDraft(r.settings.limits);
    setNotifications(r.settings.notifications);
    setAgentHook(r.settings.agentHook);
    setMinutes(r.settings.checkIntervalMinutes);
    setError(undefined);
  }, []);

  useEffect(() => {
    call("GET", "/api/limits").then(take, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    // keep the "used" bars current (and fill them once the first usage load finishes) without touching unsaved edits
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = (ms: number) => {
      timer = setTimeout(() => {
        call("GET", "/api/limits").then((r) => {
          if (!alive) return;
          setResp(r);
          poll(r.settings.limits.length > 0 && r.statuses.length === 0 ? 2000 : 60_000);
        }, () => alive && poll(60_000));
      }, ms);
    };
    poll(2000);
    return () => { alive = false; clearTimeout(timer); };
  }, [take]);

  const save = async (change: Partial<LimitSettings>) => {
    const next: LimitSettings = { ...(resp?.settings ?? { notifications, checkIntervalMinutes: minutes, agentHook, limits: draft }), ...change };
    setBusy(true);
    setNote(undefined);
    try {
      take(await call("PUT", "/api/limits", next));
      setNote("Saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setNote(undefined);
    const r = await fetch("/api/limits/test", { method: "POST" }).then((x) => x.json() as Promise<{ ok: boolean; error?: string }>).catch((e: unknown) => ({ ok: false, error: String(e) }));
    setNote(r.ok ? "Test notification sent." : `The notification could not be shown: ${r.error ?? "unknown error"}`);
  };

  const patch = (i: number, p: Partial<Limit>) => setDraft((d) => d.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const add = () => setDraft((d) => [...d, { id: newLimitId(d, "month", "cost"), period: "month", metric: "cost", amount: 100, enabled: true }]);
  const dirty = resp !== undefined && JSON.stringify(draft) !== JSON.stringify(resp.settings.limits);
  const minutesOk = Number.isInteger(minutes) && minutes >= MIN_CHECK_MINUTES && minutes <= MAX_CHECK_MINUTES;
  const dirtyMinutes = resp !== undefined && minutes !== resp.settings.checkIntervalMinutes;
  const valid = minutesOk && draft.every((l) => Number.isFinite(l.amount) && l.amount > 0);

  if (!resp && !error) return <section className="panel"><h2 className="panel-title">Warnings</h2><p className="s">Loading…</p></section>;

  return (
    <section className="panel limits">
      <h2 className="panel-title">Warnings</h2>
      <p className="s">
        Set a limit on what you spend or use per day, week (Monday to Sunday) or month. When usage reaches a limit, your computer shows a
        notification, once per limit per period. The MCP server checks the same limits.
      </p>
      {error && <p className="limit-error" role="alert">{error}</p>}
      <label className="switch-row">
        <span className="switch-text"><b>System notifications</b><span>Show a notification when a limit is reached.</span></span>
        <input type="checkbox" role="switch" className="switch" checked={notifications} disabled={busy}
          onChange={(e) => { setNotifications(e.target.checked); void save({ notifications: e.target.checked }); }} />
      </label>
      <label className="switch-row">
        <span className="switch-text">
          <b>Tell me in my AI agent</b>
          <span>When a limit is reached, show a message in your AI agent (Claude Code, Codex CLI, Gemini CLI, VS Code) on your next prompt, once per limit per period and agent.</span>
        </span>
        <input type="checkbox" role="switch" className="switch" checked={agentHook} disabled={busy}
          onChange={(e) => { setAgentHook(e.target.checked); void save({ agentHook: e.target.checked }); }} />
      </label>
      {resp?.agents.map((a) => (
        <p key={a.id} className="s limit-hook" role="status" data-agent={a.id}>
          {a.installed
            ? <>{a.name}: the hook is installed.</>
            : <>{a.name}: not installed yet. Run <code>npm install -g aiusagewebmcp</code>, then <code>{a.installCommand}</code>, in a terminal to add it.</>}
        </p>
      ))}
      <label className="limit-interval">
        <span>Check usage every</span>
        <input className="field" type="number" min={MIN_CHECK_MINUTES} max={MAX_CHECK_MINUTES} step={1} aria-label="Check usage every N minutes" value={Number.isFinite(minutes) ? minutes : ""}
          onChange={(e) => setMinutes(e.target.value === "" ? NaN : Number(e.target.value))} />
        <span>minutes</span>
      </label>
      {draft.length === 0 && <p className="s limit-none">No limits yet.</p>}
      {draft.map((l, i) => (
        <div className="limit-row" key={l.id}>
          <select className="field" aria-label="Period" value={l.period} onChange={(e) => patch(i, { period: e.target.value as Limit["period"] })}>
            {LIMIT_PERIODS.map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
          </select>
          <select className="field" aria-label="Measure" value={l.metric} onChange={(e) => patch(i, { metric: e.target.value as Limit["metric"] })}>
            {LIMIT_METRICS.map((m) => <option key={m} value={m}>{METRIC_LABEL[m]}</option>)}
          </select>
          <input className="field limit-amount" type="number" min={0} step={l.metric === "cost" ? 1 : 100000} aria-label="Limit" value={Number.isFinite(l.amount) ? l.amount : ""}
            onChange={(e) => patch(i, { amount: e.target.value === "" ? NaN : Number(e.target.value) })} />
          <label className="check"><input type="checkbox" checked={l.enabled} onChange={(e) => patch(i, { enabled: e.target.checked })} />On</label>
          <button type="button" className="btn sm" aria-label="Remove limit" onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}><Icon name="close" size={14} /></button>
          <Used s={resp?.statuses.find((s) => s.limit.id === l.id && s.limit.amount === l.amount && s.limit.metric === l.metric && s.limit.period === l.period)} />
        </div>
      ))}
      <div className="limit-actions">
        <button type="button" className="btn sm" onClick={add}>Add limit</button>
        <span className="spacer" />
        <button type="button" className="btn sm" onClick={() => void test()}>Send a test notification</button>
        <button type="button" className="btn sm primary" disabled={!(dirty || dirtyMinutes) || !valid || busy} onClick={() => void save({ limits: draft, checkIntervalMinutes: minutes })}>Save</button>
      </div>
      {note && <p className="s" role="status">{note}</p>}
      {resp && <p className="s">Saved in {resp.path}</p>}
    </section>
  );
}
