import type { ErrorCode } from '@hub/protocol';

const text: Partial<Record<ErrorCode, string>> = {
  room_not_found: 'This room does not exist. Check the code, or ask for a new link.',
  room_full: 'This room is full.',
  rate_limited: 'Too many tries. Wait a few seconds, then try again.',
};

export function Problem({ code }: { code: ErrorCode }) {
  return <p role="alert">{text[code] ?? 'Something went wrong. Try again.'}</p>;
}
