export interface RateLimit {
  /** How many are allowed at once. */
  burst: number;
  /** How many are allowed per second after that. */
  perSecond: number;
}

/** Token bucket. */
export class RateLimiter {
  private tokens: number;
  private last: number;

  constructor(
    private readonly limit: RateLimit,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.tokens = limit.burst;
    this.last = now();
  }

  /** Whether nothing counts against the limit any more. */
  isFull(): boolean {
    this.refill();
    return this.tokens === this.limit.burst;
  }

  private refill(): void {
    const now = this.now();
    const refill = ((now - this.last) / 1000) * this.limit.perSecond;
    this.tokens = Math.min(this.limit.burst, this.tokens + refill);
    this.last = now;
  }

  /** False when the limit is reached. */
  take(): boolean {
    this.refill();
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
