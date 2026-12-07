// Ties the pieces together: after each usage refresh, check the limits, notify the new crossings once,
// and save which ones fired. Used by both the MCP server and the dashboard.
import { dayString } from "../data/filter.js";
import type { UsageData } from "../data/types.js";
import type { ConfigStore } from "./config.js";
import { type LimitStatus, limitStatuses, limitsToNotify, notificationText } from "./limits.js";
import type { Notifier } from "./notify.js";

export interface LimitMonitor {
  /** Current status of every limit for this data. */
  statuses(data: UsageData): LimitStatus[];
  /** Checks and notifies; resolves with the limits that notified. */
  check(data: UsageData): Promise<LimitStatus[]>;
}

export function createLimitMonitor(opts: { config: ConfigStore; notify: Notifier; now?: () => Date; log?: (msg: string) => void }): LimitMonitor {
  const today = () => dayString((opts.now ?? (() => new Date()))());
  return {
    statuses: (data) => limitStatuses(data, opts.config.read().settings, today()),
    async check(data) {
      const { settings, fired } = opts.config.read();
      const r = limitsToNotify(limitStatuses(data, settings, today()), fired);
      if (r.notify.length === 0 && JSON.stringify(r.fired) === JSON.stringify(fired)) return [];
      // record before notifying, so a second process checking at the same moment stays quiet
      opts.config.saveFired(r.fired);
      if (settings.notifications) {
        for (const s of r.notify) {
          const t = notificationText(s);
          const res = await opts.notify(t.title, t.message);
          if (!res.ok) opts.log?.(`Could not show a notification: ${res.error ?? "unknown error"}`);
        }
      }
      return r.notify;
    },
  };
}
