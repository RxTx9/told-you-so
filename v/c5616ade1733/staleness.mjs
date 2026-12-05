export const STALE_AFTER_MS = 36 * 60 * 60 * 1000;
export const RECHECK_INTERVAL_MS = 5 * 60 * 1000;

// True when the data was generated more than 36 hours before `nowMs`.
// An unreadable timestamp counts as stale.
export function isStale(generatedAt, nowMs) {
  const generatedMs = Date.parse(generatedAt);
  if (!Number.isFinite(generatedMs)) return true;
  return nowMs - generatedMs > STALE_AFTER_MS;
}

// Reports staleness now, every few minutes, and whenever the page becomes
// visible again. Returns a function that stops watching.
export function watchStaleness(generatedAt, onChange, environment = {}) {
  const now = environment.now ?? (() => Date.now());
  const startInterval = environment.setInterval ?? ((callback, period) => globalThis.setInterval(callback, period));
  const stopInterval = environment.clearInterval ?? ((id) => globalThis.clearInterval(id));
  const page = environment.document ?? globalThis.document;

  const check = () => onChange(isStale(generatedAt, now()));
  const onVisibilityChange = () => {
    if (page.visibilityState === "visible") check();
  };

  check();
  const interval = startInterval(check, RECHECK_INTERVAL_MS);
  page?.addEventListener("visibilitychange", onVisibilityChange);
  return () => {
    stopInterval(interval);
    page?.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
