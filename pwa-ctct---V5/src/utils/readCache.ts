// In-memory read cache for direct Apps Script services that bypass
// apiClient. Tab returns render the last verified payload immediately and
// share one in-flight request instead of reloading every screen. Entries
// are keyed by a token fingerprint (never the raw token) and invalidated
// by writes in the same service; nothing is persisted to storage.
type Entry = { at: number; value: unknown };
const entries = new Map<string, Entry>();
const inFlight = new Map<string, Promise<unknown>>();

export const tokenFingerprint = (token?: string | null): string => {
  const raw = token || "anonymous";
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
};

const clone = <T,>(value: T): T => {
  try { return structuredClone(value); } catch { return JSON.parse(JSON.stringify(value)); }
};

export async function cachedRead<T>(key: string, ttlMs: number, loader: () => Promise<T>, force = false): Promise<T> {
  const hit = entries.get(key);
  if (!force && hit && Date.now() - hit.at < ttlMs) return clone(hit.value) as T;
  const pending = inFlight.get(key);
  if (pending) return clone(await pending) as T;
  const request = (async () => {
    const value = await loader();
    entries.set(key, { at: Date.now(), value: clone(value) });
    if (entries.size > 100) entries.delete(entries.keys().next().value as string);
    return value;
  })().finally(() => { if (inFlight.get(key) === request) inFlight.delete(key); });
  inFlight.set(key, request);
  return clone(await request) as T;
}

export const invalidateReadCache = (prefix?: string): void => {
  if (!prefix) { entries.clear(); return; }
  [...entries.keys()].filter(key => key.startsWith(prefix)).forEach(key => entries.delete(key));
};
