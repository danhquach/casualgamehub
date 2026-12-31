import { useSyncExternalStore } from 'react';

/** The room code in a link such as `#/r/BCDFGH`, or null on the home page. May not be a valid code. */
export function roomFromHash(hash: string): string | null {
  return /^#\/r\/([^/]+)$/.exec(hash)?.[1]?.toUpperCase() ?? null;
}

export function openRoom(code: string): void {
  location.hash = `#/r/${code}`;
}

/** The link to share. Without anything else that is in the address bar. */
export function roomLink(code: string): string {
  return `${location.origin}${location.pathname}#/r/${code}`;
}

export function openHome(): void {
  location.hash = '#/';
}

export function useRoomCode(): string | null {
  return useSyncExternalStore(
    (onChange) => {
      addEventListener('hashchange', onChange);
      return () => removeEventListener('hashchange', onChange);
    },
    () => roomFromHash(location.hash),
    () => null,
  );
}
