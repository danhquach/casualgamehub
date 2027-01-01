import { widerNetwork } from './address';
import { RateLimiter, type RateLimit } from './rate-limiter';

export interface AddressLimitOptions {
  /** Open connections, from everyone together. */
  total: number;
  /** Open connections from one address. Friends in one home share an address. */
  perAddress: number;
  /** New connections from one address. */
  connects: RateLimit;
  /** Creating and joining rooms from one address. */
  rooms: RateLimit;
  /** Setting and trying passwords of rooms from one address. */
  passwords: RateLimit;
  /** Errors reported from one address. */
  reports: RateLimit;
}

export const ADDRESS_LIMITS: AddressLimitOptions = {
  total: 500,
  perAddress: 40,
  // Slow enough that filling the server's memory of offline players takes hours, also from a /48.
  connects: { burst: 100, perSecond: 0.2 },
  rooms: { burst: 60, perSecond: 1 },
  // Enough for friends in one home, and far too slow for guessing.
  passwords: { burst: 20, perSecond: 1 / 30 },
  reports: { burst: 20, perSecond: 1 / 60 },
};

/** A wider IPv6 network may have several customers, so it gets this many times the limits. */
const WIDER_FACTOR = 3;

interface Entry {
  open: number;
  maxOpen: number;
  connects: RateLimiter;
  rooms: RateLimiter;
  passwords: RateLimiter;
  reports: RateLimiter;
}

const CLEANUP_MS = 60_000;

/** Limits that a client cannot get around by connecting again. */
export class AddressLimits {
  private open = 0;
  private readonly entries = new Map<string, Entry>();
  private cleaned: number;

  constructor(
    private readonly limits: AddressLimitOptions,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.cleaned = now();
  }

  /** Counts a new connection. False when it is not allowed; otherwise call `disconnect` later. */
  connect(address: string): boolean {
    this.cleanUp();
    if (this.open >= this.limits.total) return false;
    const entries = this.entriesOf(address);
    if (entries.some(({ open, maxOpen }) => open >= maxOpen)) return false;
    if (!entries.every(({ connects }) => connects.take())) return false;
    for (const entry of entries) entry.open++;
    this.open++;
    return true;
  }

  disconnect(address: string): void {
    for (const entry of this.entriesOf(address)) entry.open--;
    this.open--;
  }

  /** False when this address has created and joined too many rooms. */
  takeRoom(address: string): boolean {
    return this.entriesOf(address).every(({ rooms }) => rooms.take());
  }

  /** False when this address has set and tried too many passwords. */
  takePassword(address: string): boolean {
    return this.entriesOf(address).every(({ passwords }) => passwords.take());
  }

  /** False when this address has reported too many errors. */
  takeReport(address: string): boolean {
    return this.entriesOf(address).every(({ reports }) => reports.take());
  }

  /** For tests: how many addresses are remembered. */
  get size(): number {
    return this.entries.size;
  }

  private entriesOf(address: string): Entry[] {
    const wider = widerNetwork(address);
    if (wider === address) return [this.entry(address, 1)];
    return [this.entry(address, 1), this.entry(wider, WIDER_FACTOR)];
  }

  private entry(address: string, factor: number): Entry {
    let entry = this.entries.get(address);
    if (!entry) {
      entry = {
        open: 0,
        maxOpen: this.limits.perAddress * factor,
        connects: new RateLimiter(times(this.limits.connects, factor), this.now),
        rooms: new RateLimiter(times(this.limits.rooms, factor), this.now),
        passwords: new RateLimiter(times(this.limits.passwords, factor), this.now),
        reports: new RateLimiter(times(this.limits.reports, factor), this.now),
      };
      this.entries.set(address, entry);
    }
    return entry;
  }

  /** Forgets addresses that would get a new entry with the same limits. */
  private cleanUp(): void {
    if (this.now() - this.cleaned < CLEANUP_MS) return;
    this.cleaned = this.now();
    for (const [address, { open, connects, rooms, passwords, reports }] of this.entries) {
      const full = [connects, rooms, passwords, reports].every((limiter) => limiter.isFull());
      if (open === 0 && full) this.entries.delete(address);
    }
  }
}

function times({ burst, perSecond }: RateLimit, factor: number): RateLimit {
  return { burst: burst * factor, perSecond: perSecond * factor };
}
