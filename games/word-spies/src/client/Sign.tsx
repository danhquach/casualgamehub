import type { Kind } from '../view.ts';

/** The medallion of a team, of nobody or of the assassin. Only for the eye: the word is next to it. */
export function Sign({ kind }: { kind: Kind }) {
  return <span className={`word-spies-sign ${kind}`} aria-hidden />;
}
