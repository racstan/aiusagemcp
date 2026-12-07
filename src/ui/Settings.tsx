// The Settings page: appearance (theme, animations) and which optional cards the Overview shows.
// Those are saved in this browser only; the Warnings (limits) are saved by the server.
import { type ReactNode, useState } from "react";
import { applyMotion, loadMotion, systemReducesMotion } from "./motion.js";
import { LimitsPanel } from "./Limits.js";
import { Seg } from "./parts.js";
import { usePref } from "./prefs.js";
import { type ThemeChoice, themeLabel } from "./theme.js";

const THEMES = (["system", "light", "dark"] as ThemeChoice[]).map((t) => ({ key: t, label: themeLabel(t) }));

function Switch({ title, children, checked, onChange, note }: { title: string; children: ReactNode; checked: boolean; onChange: (v: boolean) => void; note?: string | false }) {
  return (
    <label className="switch-row">
      <span className="switch-text">
        <b>{title}</b>
        <span>{children}</span>
        {note && <span className="switch-note">{note}</span>}
      </span>
      <input type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function SettingsPage({ theme, onTheme }: { theme: ThemeChoice; onTheme: (t: ThemeChoice) => void }) {
  const [motion, setMotion] = useState(loadMotion);
  const [claudeWindow, setClaudeWindow] = usePref("claudeWindow");
  return (
    <div className="stack settings-page">
      <section className="panel">
        <h2 className="panel-title">Appearance</h2>
        <div className="setting-row">
          <span className="switch-text"><b>Theme</b><span>System follows your computer's light or dark setting.</span></span>
          <Seg label="Theme" value={theme} options={THEMES} onChange={onTheme} />
        </div>
        <Switch title="Animations and transitions" checked={motion} onChange={(v) => { setMotion(v); applyMotion(v); }}
          note={systemReducesMotion() && "Your system asks for reduced motion, so they stay off."}>
          Pages fade in, charts grow and colours blend when you switch theme. Off by default.
        </Switch>
      </section>
      <section className="panel">
        <h2 className="panel-title">Overview</h2>
        <Switch title="Claude 5-hour limit window" checked={claudeWindow} onChange={setClaudeWindow}>
          Only useful if you use Claude Code on a Claude Pro or Max plan. Those plans limit how much you can use Claude in
          5-hour windows: a window opens with your first message and resets 5 hours later. When this is on, the Overview
          shows a card with what you have used in the window that is open now, how fast, and when it resets. It is left
          out when you have not used Claude in the last 5 hours. Off by default.
        </Switch>
      </section>
      <LimitsPanel />
      <p className="s">Appearance and Overview settings are saved in this browser only.</p>
    </div>
  );
}
