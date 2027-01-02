// Minimal diagnostics helpers: log/audit redaction + timing.
// Redaction is defence-in-depth for values that reach logs, audit rows or
// CSV export; it never mutates the caller's object.

export const REDACTED = "[đã ẩn]";

const SECRET_KEY =
  /pass(word|wd)?|token|secret|credential|authorization|cookie|session|api[-_]?key|private[-_]?key|bearer|jwt|hash|salt|otp|activation[-_]?code|verification[-_]?code/i;

export const isSecretKey = (key: unknown): boolean => SECRET_KEY.test(String(key || ""));

/** Redact secrets/PII embedded in free text (error messages, audit scope…). */
export function redactLogText(value: unknown): string {
  let text = typeof value === "string" ? value : String(value ?? "");
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`);
  text = text.replace(
    /\b(password|passwd|token|secret|credential|authorization|cookie|session|api[-_]?key|otp|activation[-_]?code)\b(\s*[:=]\s*)\S+/gi,
    `$1$2${REDACTED}`
  );
  // JWT-shaped strings.
  text = text.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, REDACTED);
  text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, REDACTED);
  // Vietnamese phone numbers (0xxxxxxxxx / +84xxxxxxxxx, optional separators).
  text = text.replace(/(?<!\d)(?:\+84|0)(?:[\s.-]?\d){9}(?!\d)/g, REDACTED);
  return text;
}

/** Deep-redact a value for logging: secret keys, embedded secrets, cycles. */
export function redactLogValue(value: unknown, maxDepth = 4): unknown {
  const seen = new WeakSet<object>();
  const walk = (v: unknown, depth: number): unknown => {
    if (typeof v === "string") return redactLogText(v);
    if (v === null || typeof v !== "object") return v;
    if (v instanceof Error) return { name: v.name, message: redactLogText(v.message) };
    if (depth >= maxDepth) return "[…]";
    if (seen.has(v)) return "[circular]";
    seen.add(v);
    if (Array.isArray(v)) {
      const out = v.slice(0, 50).map(item => walk(item, depth + 1));
      if (v.length > 50) out.push(`[… ${v.length - 50} more]`);
      return out;
    }
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).map(([k, val]) => [
        k,
        isSecretKey(k) ? REDACTED : walk(val, depth + 1)
      ])
    );
  };
  return walk(value, 0);
}

export interface TimedResult<T> { value: T; durationMs: number }

const nowMs = (): number =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

/** Time a sync/async step without logging its payload. Clock injectable for tests. */
export function measureSync<T>(fn: () => T, clock: () => number = nowMs): TimedResult<T> {
  const start = clock();
  const value = fn();
  return { value, durationMs: Math.max(0, clock() - start) };
}

export async function measureAsync<T>(
  fn: () => Promise<T>,
  clock: () => number = nowMs
): Promise<TimedResult<T>> {
  const start = clock();
  const value = await fn();
  return { value, durationMs: Math.max(0, clock() - start) };
}
