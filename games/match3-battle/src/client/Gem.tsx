import { isFrozen, kindOf } from '../board.ts';

/** Every kind has its own shape, so nobody needs to tell the colours apart. */
export function Gem({ gem }: { gem: number }) {
  return (
    <span className={`match3-battle-gem ${kindOf(gem)} ${isFrozen(gem) ? 'frozen' : ''}`}>
      <span />
    </span>
  );
}
