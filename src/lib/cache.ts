/**
 * Keeps a loader's result in memory for `ttlSeconds`, so slow queries run at
 * most once per period (and once after each restart). Requests that arrive
 * while it's loading share the same load. A failed load isn't kept.
 */
export function cached<T>(load: () => Promise<T>, ttlSeconds: number): () => Promise<T> {
  let value: Promise<T> | null = null;
  let loadedAt = 0;
  return () => {
    if (value && Date.now() - loadedAt < ttlSeconds * 1000) return value;
    loadedAt = Date.now();
    const current = load();
    value = current;
    current.catch(() => {
      if (value === current) value = null;
    });
    return current;
  };
}
