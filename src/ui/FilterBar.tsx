// The filter bar shared by every page: date presets, agent and model multi-selects, text search, removable pills.
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { RangePreset } from "../data/filter.js";
import { Icon } from "./Icon.js";
import { Seg, useData } from "./parts.js";

const PRESETS: { key: RangePreset; label: string }[] = [
  { key: "7d", label: "7d" }, { key: "30d", label: "30d" }, { key: "90d", label: "90d" },
  { key: "month", label: "This month" }, { key: "all", label: "All" }, { key: "custom", label: "Custom" },
];

function MultiSelect({ label, options, selected, onChange, colorOf }: {
  label: string; options: string[]; selected: string[]; onChange: (v: string[]) => void; colorOf: (k: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const toggle = (o: string) => onChange(selected.includes(o) ? selected.filter((s) => s !== o) : [...selected, o]);
  return (
    <div className="dropdown" ref={box}>
      <button type="button" className="btn sm" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}{selected.length > 0 && ` (${selected.length})`}<Icon name="chevronDown" size={12} />
      </button>
      {open && (
        <div className="dropdown-menu" role="group" aria-label={label}>
          {options.length === 0 && <div className="s" style={{ padding: 8 }}>Nothing to pick yet</div>}
          {options.map((o) => (
            <label key={o} className="check">
              <input type="checkbox" checked={selected.includes(o)} onChange={() => toggle(o)} />
              <i className="swatch" style={{ background: colorOf(o) }} />{o}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function FilterBar({ extra, hideDate }: { extra?: ReactNode; hideDate?: boolean }) {
  const { filters: f, setFilters, agents, models, colors } = useData();
  const pills: { key: string; label: string; color?: string; clear: () => void }[] = [
    ...f.agents.map((a) => ({ key: `a:${a}`, label: a, color: colors.agent(a), clear: () => setFilters({ agents: f.agents.filter((x) => x !== a) }) })),
    ...f.models.map((m) => ({ key: `m:${m}`, label: m, color: colors.model(m), clear: () => setFilters({ models: f.models.filter((x) => x !== m) }) })),
    ...(f.text ? [{ key: "q", label: `“${f.text}”`, clear: () => setFilters({ text: "" }) }] : []),
  ];
  return (
    <div className="filters">
      <div className="filter-row">
        {!hideDate && <Seg label="Date range" value={f.range} options={PRESETS} onChange={(range) => setFilters({ range })} />}
        {!hideDate && f.range === "custom" && (
          <>
            <label className="s">From <input className="field" type="date" value={f.from} max={f.to || undefined} onChange={(e) => setFilters({ from: e.target.value })} /></label>
            <label className="s">to <input className="field" type="date" value={f.to} min={f.from || undefined} onChange={(e) => setFilters({ to: e.target.value })} /></label>
          </>
        )}
        <MultiSelect label="Agents" options={agents} selected={f.agents} onChange={(a) => setFilters({ agents: a })} colorOf={colors.agent} />
        <MultiSelect label="Models" options={models} selected={f.models} onChange={(m) => setFilters({ models: m })} colorOf={colors.model} />
        <label className="search">
          <Icon name="search" size={14} />
          <input className="field" type="search" placeholder="Search agent, model, project" aria-label="Search" value={f.text} onChange={(e) => setFilters({ text: e.target.value })} />
        </label>
        {extra}
      </div>
      {pills.length > 0 && (
        <div className="pills">
          {pills.map((p) => (
            <button key={p.key} type="button" className="pill" style={p.color ? ({ "--pc": p.color } as React.CSSProperties) : undefined} onClick={p.clear} aria-label={`Remove filter ${p.label}`}>
              {p.label}<Icon name="close" size={12} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
