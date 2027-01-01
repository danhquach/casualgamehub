import type { ErrorCode } from '@hub/protocol';

const text: Partial<Record<ErrorCode, string>> = {
  room_not_found:
    'This room does not exist, or it is gone. Rooms end when the server restarts, or 10 minutes ' +
    'after everyone has left. Check the code, or create a new room.',
  room_full: 'This room is full.',
  wrong_password: 'That is not the password.',
  kicked: 'The host removed you from this room.',
  rate_limited: 'Too many tries. Wait a minute, then try again.',
};

export function Problem({ code }: { code: ErrorCode }) {
  return <p role="alert">{text[code] ?? 'Something went wrong. Try again.'}</p>;
}
