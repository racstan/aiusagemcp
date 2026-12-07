// A native system notification: a toast on Windows, Notification Center on macOS, notify-send on Linux
// (all through node-notifier). It never throws: a machine without a notifier (a container) just reports it.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import notifier from "node-notifier";

/** The aiusagemcp logo, next to this file once built (dist/limits). */
const ICON = fileURLToPath(new URL("./notification-icon.png", import.meta.url));

/** Notification options for this platform. On Windows the app ID makes the toast's header say "aiusagemcp"
 * (instead of the notifier's own name), so the title does not repeat it. */
export function notificationOptions(title: string, message: string, platform: NodeJS.Platform = process.platform, icon: string | null = existsSync(ICON) ? ICON : null) {
  const win = platform === "win32";
  return { title: win ? title : `aiusagemcp: ${title}`, message, sound: true, wait: false, ...(icon ? { icon } : {}), ...(win ? { appID: "aiusagemcp" } : {}) };
}

export type Notifier = (title: string, message: string) => Promise<{ ok: boolean; error?: string }>;

/** A notifier that fails does so at once; one that works may only call back when the toast closes (about 7 s on
 * Windows), so after this long without an error it counts as shown. */
const SHOWN_AFTER_MS = 2000;

export const systemNotifier: Notifier = (title, message) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: true }), SHOWN_AFTER_MS);
    const done = (r: { ok: boolean; error?: string }) => { clearTimeout(timer); resolve(r); };
    try {
      notifier.notify(notificationOptions(title, message), (err) => {
        done(err ? { ok: false, error: err.message } : { ok: true });
      });
    } catch (e) {
      done({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

export const sendTestNotification = (notify: Notifier = systemNotifier) =>
  notify("Test notification", "Notifications work. You will see one like this when usage crosses a limit.");
