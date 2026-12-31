import type { Avatar, Color, Player } from '@hub/protocol';

export const avatarEmoji: Record<Avatar, string> = {
  badger: '🦡',
  bear: '🐻',
  camel: '🐫',
  cat: '🐱',
  crab: '🦀',
  dolphin: '🐬',
  duck: '🦆',
  eagle: '🦅',
  fox: '🦊',
  frog: '🐸',
  hedgehog: '🦔',
  koala: '🐨',
  lion: '🦁',
  llama: '🦙',
  octopus: '🐙',
  otter: '🦦',
  owl: '🦉',
  panda: '🐼',
  penguin: '🐧',
  rabbit: '🐰',
  sloth: '🦥',
  tiger: '🐯',
  turtle: '🐢',
  whale: '🐳',
};

/** Light enough for black text. */
export const playerColor: Record<Color, string> = {
  red: '#f28b82',
  orange: '#fbbc75',
  yellow: '#fff07a',
  green: '#a8dc8c',
  teal: '#7fdcd0',
  blue: '#8ab8f5',
  purple: '#c9a3f0',
  pink: '#f9a8d0',
  brown: '#c9a27e',
  gray: '#c4c8cc',
};

export function PlayerBadge({ player }: { player: Player }) {
  return (
    <span className="badge">
      <span
        className="avatar"
        aria-hidden="true"
        style={{ background: playerColor[player.color] }}
      >
        {avatarEmoji[player.avatar]}
      </span>{' '}
      {/* "auto" keeps a right-to-left name from reordering the text around it. */}
      <strong dir="auto">{player.name}</strong>
    </span>
  );
}
