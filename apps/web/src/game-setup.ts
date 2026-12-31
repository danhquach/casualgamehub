import type { GameManifest } from '@hub/game-sdk';
import type { ChosenGame, RoomPlayer } from '@hub/protocol';

/** Why the match cannot start with these players, or null if it can. */
export function startProblem(game: GameManifest, players: readonly RoomPlayer[]): string | null {
  const { name, minPlayers: min, maxPlayers: max } = game;
  const count = players.filter((player) => player.online && !player.watching).length;
  if (count >= min && count <= max) return null;
  const needed = min === max ? `${min}` : `${min} to ${max}`;
  const ready = `${name} is for ${needed} players. ${count === 1 ? '1 is' : `${count} are`} ready to play.`;
  return count < min
    ? `${ready} Send the link to a friend.`
    : `${ready} Someone has to choose to watch.`;
}

/** The chosen settings as text, such as "Time for each shot: 1 minute". */
export function describeSettings(game: GameManifest, { config }: ChosenGame): string[] {
  return Object.entries(game.settings).map(([key, { label, options }]) => {
    const chosen = options.find((option) => option.value === config[key]);
    return `${label}: ${chosen?.label ?? config[key]}`;
  });
}
