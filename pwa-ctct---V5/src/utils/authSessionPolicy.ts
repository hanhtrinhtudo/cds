export const passwordVersion = (passwordChangedAt?: string | null): string =>
  String(passwordChangedAt || "");

export const isTokenPasswordVersionCurrent = (
  tokenPasswordVersion: unknown,
  passwordChangedAt?: string | null
): boolean => {
  const current = passwordVersion(passwordChangedAt);
  if (!current) return true;
  return typeof tokenPasswordVersion === "string" && tokenPasswordVersion === current;
};

export const canAccessBusiness = (user: {
  accountStatus?: string;
  mustChangePassword?: boolean;
}): boolean => user.accountStatus === "active" && !user.mustChangePassword;

export class LoginRateLimiter {
  private attempts = new Map<string, { count: number; resetAt: number }>();
  constructor(
    private maxAttempts = 5,
    private windowMs = 15 * 60 * 1000,
    private now: () => number = Date.now
  ) {}
  isLimited(key: string): boolean {
    const attempt = this.attempts.get(key);
    if (!attempt) return false;
    if (attempt.resetAt <= this.now()) {
      this.attempts.delete(key);
      return false;
    }
    return attempt.count >= this.maxAttempts;
  }
  recordFailure(key: string): void {
    const current = this.attempts.get(key);
    this.attempts.set(
      key,
      current && current.resetAt > this.now()
        ? { ...current, count: current.count + 1 }
        : { count: 1, resetAt: this.now() + this.windowMs }
    );
  }
  clear(key: string): void {
    this.attempts.delete(key);
  }
}
