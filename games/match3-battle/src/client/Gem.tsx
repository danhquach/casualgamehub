import { isFrozen, kindOf, type Kind } from '../board.ts';

/** Every kind has its own shape, so nobody needs to tell the colours apart. */
const SHAPES: Readonly<Record<Kind, string>> = {
  triangle: 'M12 2.5 22 21H2Z',
  star: 'M12 1.5l3.1 6.9 7.4.8-5.5 5 1.5 7.3L12 17.8l-6.5 3.7L7 14.2l-5.5-5 7.4-.8Z',
  diamond: 'M12 1 21 12 12 23 3 12Z',
  hexagon: 'M7 3.5h10L22 12l-5 8.5H7L2 12Z',
  heart: 'M12 21.5C5 16 2 12.5 2 8.5A5 5 0 0 1 12 6a5 5 0 0 1 10 2.5c0 4-3 7.5-10 13Z',
  shield: 'M12 2 21 5v7c0 5-3.5 8.5-9 10.5C6.5 20.5 3 17 3 12V5ZM12 6v12c3-1.5 5-3.5 5-6V7.5Z',
};

export function Gem({ gem }: { gem: number }) {
  const kind = kindOf(gem);
  return (
    <span className={`match3-battle-gem ${kind} ${isFrozen(gem) ? 'frozen' : ''}`}>
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d={SHAPES[kind]} fillRule="evenodd" />
      </svg>
    </span>
  );
}
