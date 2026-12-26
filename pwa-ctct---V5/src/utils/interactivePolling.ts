export interface PollerOptions {
  task: () => Promise<boolean | void>;
  intervalMs?: number;
  maxBackoffMs?: number;
  shouldContinue?: () => boolean;
  setTimeoutFn?: (fn: () => void, ms: number) => any;
  clearTimeoutFn?: (id: any) => void;
}

/** Sequential polling: the next run is scheduled only after the previous
 * settles (never overlapping), failures back off exponentially, and stop()
 * or a failing session guard prevents any further run. */
export function createPoller(opts: PollerOptions) {
  const interval = opts.intervalMs ?? 3000;
  const maxBackoff = opts.maxBackoffMs ?? 30000;
  const schedule = opts.setTimeoutFn ?? ((fn, ms) => setTimeout(fn, ms));
  const cancel = opts.clearTimeoutFn ?? ((id) => clearTimeout(id));
  let timer: any = null;
  let running = false;
  let stopped = true;
  let failures = 0;

  const tick = async () => {
    timer = null;
    if (stopped || running) return;
    if (opts.shouldContinue && !opts.shouldContinue()) { stopped = true; return; }
    running = true;
    let ok = true;
    try { ok = (await opts.task()) !== false; } catch { ok = false; }
    running = false;
    if (stopped) return;
    if (opts.shouldContinue && !opts.shouldContinue()) { stopped = true; return; }
    failures = ok ? 0 : failures + 1;
    const delay = ok ? interval : Math.min(maxBackoff, interval * 2 ** failures);
    timer = schedule(tick, delay);
  };

  return {
    start() { if (!stopped) return; stopped = false; failures = 0; timer = schedule(tick, interval); },
    stop() { stopped = true; if (timer !== null) cancel(timer); timer = null; },
    get running() { return running; },
    get stopped() { return stopped; },
  };
}

/** In-flight dedupe for answer submits: concurrent calls with the same key
 * (double-tap, retry while the first request is still running, queued
 * offline flush racing a manual retry) share one request and one result —
 * the first choice wins, matching server idempotency. The key is released
 * when the request settles, so a later legitimate call runs normally. */
export function createInFlightDedupe() {
  const pending = new Map<string, Promise<any>>();
  return {
    run<T>(key: string, task: () => Promise<T>): Promise<T> {
      const existing = pending.get(key);
      if (existing) return existing as Promise<T>;
      const promise = (async () => task())();
      pending.set(key, promise);
      const release = () => { if (pending.get(key) === promise) pending.delete(key); };
      promise.then(release, release);
      return promise;
    },
    get size() { return pending.size; },
  };
}
