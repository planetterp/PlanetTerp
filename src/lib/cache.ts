/**
 * Keeps a loader's results in memory for `ttlSeconds`, one per set of
 * arguments, so slow queries run at most once per period for each (and once
 * after each restart). Requests that arrive while a result is loading share
 * that load. A failed load isn't kept.
 */
/** A week, in seconds, for `ttlSeconds` */
export const WEEK = 60 * 60 * 24 * 7;

export function cached<A extends unknown[], T>(load: (...args: A) => Promise<T>, ttlSeconds: number): (...args: A) => Promise<T> {
  const entries = new Map<string, { value: Promise<T>; loadedAt: number }>();
  return (...args) => {
    const key = JSON.stringify(args);
    const entry = entries.get(key);
    if (entry && Date.now() - entry.loadedAt < ttlSeconds * 1000) return entry.value;
    const value = load(...args);
    entries.set(key, { value, loadedAt: Date.now() });
    value.catch(() => {
      if (entries.get(key)?.value === value) entries.delete(key);
    });
    return value;
  };
}
