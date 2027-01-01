import { pictures } from '@hub/registry/client';

/** Only for the eye: the name of the game is always next to it. */
export function GamePicture({ id }: { id: string }) {
  return <img className="picture" src={pictures[id]} alt="" width="480" height="360" />;
}
