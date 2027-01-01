import { useSyncExternalStore } from 'react';

/** The room code in a link such as `#/r/BCDFGH`, or null on another page. May not be a valid code. */
export function roomFromHash(hash: string): string | null {
  return /^#\/r\/([^/]+)$/.exec(hash)?.[1]?.toUpperCase() ?? null;
}

/** The id of the game in a link such as `#/g/poker`, or null. May not be a game. */
export function gameFromHash(hash: string): string | null {
  return /^#\/g\/([^/]+)$/.exec(hash)?.[1] ?? null;
}

/** The link to the page of a game. */
export const gameHash = (id: string) => `#/g/${id}`;

export function openGame(id: string): void {
  location.hash = gameHash(id);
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

/** The part of the address that says which page to show. */
export function useHash(): string {
  return useSyncExternalStore(
    (onChange) => {
      addEventListener('hashchange', onChange);
      return () => removeEventListener('hashchange', onChange);
    },
    () => location.hash,
    () => '',
  );
}
