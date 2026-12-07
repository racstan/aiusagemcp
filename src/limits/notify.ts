// A native system notification: a toast on Windows, Notification Center on macOS, notify-send on Linux
// (all through node-notifier). It never throws: a machine without a notifier (a container) just reports it.
import notifier from "node-notifier";

export type Notifier = (title: string, message: string) => Promise<{ ok: boolean; error?: string }>;

/** A notifier that fails does so at once; one that works may only call back when the toast closes (about 7 s on
 * Windows), so after this long without an error it counts as shown. */
const SHOWN_AFTER_MS = 2000;

export const systemNotifier: Notifier = (title, message) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: true }), SHOWN_AFTER_MS);
    const done = (r: { ok: boolean; error?: string }) => { clearTimeout(timer); resolve(r); };
    try {
      notifier.notify({ title: `aiusagemcp: ${title}`, message, sound: true, wait: false }, (err) => {
        done(err ? { ok: false, error: err.message } : { ok: true });
      });
    } catch (e) {
      done({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

export const sendTestNotification = (notify: Notifier = systemNotifier) =>
  notify("Test notification", "Notifications work. You will see one like this when usage crosses a limit.");
