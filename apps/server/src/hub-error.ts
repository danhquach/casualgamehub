import type { ErrorCode } from '@hub/protocol';

/** Thrown by a handler to answer with this error. Anything else thrown is a bug and becomes `internal`. */
export class HubError extends Error {
  constructor(
    readonly code: ErrorCode,
    /** Sent instead of the usual text for this code. */
    readonly reason?: string,
  ) {
    super(code);
  }
}
