// Turns ccusage's JSON (v20 CLI) into the normalised model. Tolerant: unknown or missing fields become 0 / null.
import type { BlockRow, DailyRow, ModelPart, SessionRow } from "./types.js";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

export function normalizeModelParts(v: unknown): ModelPart[] {
  return arr(v).map((m) => ({
    model: str(m.modelName) || "unknown",
    input: num(m.inputTokens),
    output: num(m.outputTokens),
    cacheWrite: num(m.cacheCreationTokens),
    cacheRead: num(m.cacheReadTokens),
    cost: num(m.cost),
  }));
}

/** Local calendar day (YYYY-MM-DD) of an ISO timestamp. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** `daily --json --sections daily,session --by-agent` gives daily rows and sessions (no project yet). */
export function normalizeUsage(json: unknown): { daily: DailyRow[]; sessions: SessionRow[] } {
  const root = isObj(json) ? json : {};
  const daily: DailyRow[] = arr(root.daily)
    .map((row) => ({
      date: str(row.period),
      agents: arr(row.agents).map((a) => ({ agent: str(a.agent) || "unknown", models: normalizeModelParts(a.modelBreakdowns) })),
    }))
    .filter((r) => r.date !== "")
    .sort((a, b) => a.date.localeCompare(b.date));
  const sessions: SessionRow[] = arr(root.session).map((s) => {
    const meta = isObj(s.metadata) ? s.metadata : {};
    return {
      id: str(s.period),
      agent: str(s.agent) || "unknown",
      project: null,
      first: null,
      last: str(meta.lastActivity),
      models: normalizeModelParts(s.modelBreakdowns),
    };
  });
  return { daily, sessions };
}

export interface ClaudeSessionInfo {
  projectPath: string;
  first: string | null;
  last: string | null;
}

/** `claude session --json` gives session id to project path and first activity. */
export function normalizeClaudeSessions(json: unknown): Map<string, ClaudeSessionInfo> {
  const out = new Map<string, ClaudeSessionInfo>();
  for (const s of arr(isObj(json) ? json.sessions : [])) {
    const id = str(s.sessionId);
    if (id) out.set(id, { projectPath: str(s.projectPath), first: str(s.firstActivity) || null, last: str(s.lastActivity) || null });
  }
  return out;
}

const KNOWN_ROOTS = new Set(["programming", "projects", "project", "code", "dev", "src", "repos", "repo", "source", "work", "github", "git", "documents", "workspace", "workspaces"]);

/**
 * Claude encodes a project folder as its path with separators turned into dashes ("C--Code-my-shop").
 * Dashes inside folder names cannot be told apart, so we strip the drive and well-known parent folders, then any
 * leading segments all projects share, and show what is left ("my-shop").
 */
export function projectNames(paths: string[]): Map<string, string> {
  const parts = new Map<string, string[]>();
  for (const p of paths) {
    // a Claude worktree folder ("...-claude-worktrees-<name>") belongs to the project it was made from
    const base = p.replace(/-+claude-worktrees-.*$/i, "") || p;
    const segs = base.replace(/^[A-Za-z]--/, "").replace(/^-+/, "").split("-").filter(Boolean);
    let i = 0;
    // "Users-name-..." or "home-name-...": drop the home folder too
    if (/^(users|home)$/i.test(segs[0] ?? "") && segs.length > 2) i = 2;
    while (i < segs.length - 1 && KNOWN_ROOTS.has(segs[i]!.toLowerCase())) i++;
    parts.set(p, segs.slice(i));
  }
  const distinct = [...parts.keys()];
  if (distinct.length > 1) {
    let n = 0;
    const lists = distinct.map((p) => parts.get(p)!);
    while (lists.every((l) => l.length > n + 1 && l[n] === lists[0]![n])) n++;
    if (n > 0) for (const p of distinct) parts.set(p, parts.get(p)!.slice(n));
  }
  const out = new Map<string, string>();
  for (const [p, segs] of parts) out.set(p, segs.join("-") || p || "Unknown");
  return out;
}

/** Joins project names onto sessions by session id. */
export function joinProjects(sessions: SessionRow[], claude: Map<string, ClaudeSessionInfo>): SessionRow[] {
  const names = projectNames([...new Set([...claude.values()].map((c) => c.projectPath).filter(Boolean))]);
  return sessions.map((s) => {
    const c = claude.get(s.id);
    if (!c) return s;
    return { ...s, project: c.projectPath ? (names.get(c.projectPath) ?? null) : null, first: c.first ?? s.first };
  });
}

export function normalizeBlocks(json: unknown): BlockRow[] {
  return arr(isObj(json) ? json.blocks : []).map((b) => {
    const t = isObj(b.tokenCounts) ? b.tokenCounts : {};
    const input = num(t.inputTokens);
    const output = num(t.outputTokens);
    const cacheWrite = num(t.cacheCreationInputTokens);
    const cacheRead = num(t.cacheReadInputTokens);
    const br = isObj(b.burnRate) ? b.burnRate : null;
    const pr = isObj(b.projection) ? b.projection : null;
    return {
      id: str(b.id),
      start: str(b.startTime),
      end: str(b.endTime),
      actualEnd: str(b.actualEndTime) || null,
      isActive: b.isActive === true,
      isGap: b.isGap === true,
      entries: num(b.entries),
      cost: num(b.costUSD),
      tokens: { input, output, cacheWrite, cacheRead, total: num(b.totalTokens) || input + output + cacheWrite + cacheRead },
      models: Array.isArray(b.models) ? b.models.filter((m): m is string => typeof m === "string") : [],
      burnRate: br ? { tokensPerMinute: num(br.tokensPerMinute), costPerHour: num(br.costPerHour) } : null,
      projection: pr ? { totalTokens: num(pr.totalTokens), totalCost: num(pr.totalCost), remainingMinutes: num(pr.remainingMinutes) } : null,
    };
  });
}
