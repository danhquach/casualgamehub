const KEY = 'hub.tab';

/** Null until this tab claims the player, or when the browser blocks storage. */
let claim: string | null = null;

/** Makes this the tab that plays. Called when the player opens it or picks it. */
export function claimPlayer(): void {
  const id = `${Date.now()}-${Math.random()}`;
  try {
    localStorage.setItem(KEY, id);
    claim = id;
  } catch {
    // Without storage, tabs also cannot share a token, so each is its own player.
    claim = null;
  }
}

/**
 * False once a newer tab has claimed the player. The server only sees connections, so
 * without this an older tab that reconnects would look like the newest one.
 */
export function ownsPlayer(): boolean {
  if (claim === null) return true;
  try {
    const owner = localStorage.getItem(KEY);
    return owner === null || owner === claim;
  } catch {
    return true;
  }
}
