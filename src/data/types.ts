// The one normalised model every part of aiusagemcp works on (CLI summary, server, dashboard).

export interface Tokens {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export interface ModelPart extends Tokens {
  model: string;
  cost: number;
}

export interface DayAgent {
  agent: string;
  models: ModelPart[];
}

export interface DailyRow {
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
  agents: DayAgent[];
}

export interface SessionRow {
  id: string;
  agent: string;
  /** Project name (Claude sessions only); null when unknown. */
  project: string | null;
  /** First activity (ISO), when known. */
  first: string | null;
  /** Last activity (ISO). */
  last: string;
  models: ModelPart[];
}

export interface BlockRow {
  id: string;
  start: string;
  end: string;
  actualEnd: string | null;
  isActive: boolean;
  isGap: boolean;
  entries: number;
  cost: number;
  tokens: Tokens & { total: number };
  models: string[];
  burnRate: { tokensPerMinute: number; costPerHour: number } | null;
  projection: { totalTokens: number; totalCost: number; remainingMinutes: number } | null;
}

export interface UsageData {
  daily: DailyRow[];
  sessions: SessionRow[];
  blocks: BlockRow[];
  /** Claude Code usage per UTC hour (ccusage `blocks --session-length 1`), gaps dropped. */
  hours: BlockRow[];
}

export interface SourceError {
  source: "usage" | "projects" | "blocks" | "hours";
  message: string;
}

export interface UsageResponse {
  data: UsageData;
  updatedAt: string | null;
  refreshing: boolean;
  errors: SourceError[];
  /** False until the first refresh has finished (success or not). */
  loaded: boolean;
}

export const totalTokens = (t: Tokens): number => t.input + t.output + t.cacheWrite + t.cacheRead;
