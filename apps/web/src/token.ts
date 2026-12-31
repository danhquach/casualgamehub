import { tokenSchema } from '@hub/protocol';

const KEY = 'hub.token';

/** Used when the browser blocks storage: the identity then lasts until the page is closed. */
let fallback: string | null = null;

export function loadToken(): string | null {
  try {
    const stored = tokenSchema.safeParse(localStorage.getItem(KEY));
    if (stored.success) return stored.data;
  } catch {
    console.warn('Browser storage is blocked, so your player will not be remembered');
  }
  return fallback;
}

export function saveToken(token: string): void {
  fallback = token;
  try {
    localStorage.setItem(KEY, token);
  } catch {
    console.warn('Browser storage is blocked, so your player will not be remembered');
  }
}
