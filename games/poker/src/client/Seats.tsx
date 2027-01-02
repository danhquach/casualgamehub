import type { SeatId, SeatInfo } from '@hub/game-sdk';
import type { PlayerView, View } from '../view.ts';
import { Cards, Chips, HiddenCards } from './Cards.tsx';
import { stepOf } from './motion.ts';
import { beatenText, chipsText, didText, placeText, wonText } from './text.ts';

interface Props {
  view: View;
  mySeat: SeatId | null;
  seats: readonly SeatInfo[];
  /** False for what was there when the page was opened. */
  moving: boolean;
}

/** Everyone at the table, with their chips and what they did. */
export function Seats({ view, mySeat, seats, moving }: Props) {
  const { handNumber, players, turn, button } = view;
  const orderOf = (place: number) => (card: number) =>
    moving ? stepOf(card, place, players.length) : null;

  /** What they did, or what became of their cards. */
  const noteOf = (player: PlayerView) => {
    if (turn !== null) return didText(player);
    if (player.folded) return player.place === null ? 'Folded' : '';
    return beatenText(player, mySeat);
  };

  const tile = (player: PlayerView, i: number) => {
    const { seat, place, away, stack, folded, cards, category, best } = player;
    const { avatar, name } = seats.find(({ id }) => id === seat)!;
    const notes = [seat === mySeat && 'you', away && 'away'].filter(Boolean);
    // Who goes out in this hand is still shown with their cards until the next one.
    const inHand = !folded;
    const won = wonText(view, seat);
    return (
      <li
        key={seat}
        data-seat={seat}
        className={`poker-seat ${seat === turn ? 'turn' : ''} ${won ? 'won' : ''} ${inHand ? '' : 'folded'}`}
        aria-current={seat === turn || undefined}
      >
        <p className="poker-name">
          <span aria-hidden>{avatar}</span> {name}
          {notes.length > 0 && <span className="muted"> ({notes.join(', ')})</span>}
        </p>
        {seat === button && <p className="poker-dealer">Dealer</p>}
        <p>
          {place === null ? (
            <>
              <Chips /> {chipsText(stack)} chips
            </>
          ) : (
            placeText(place)
          )}
        </p>
        {/* The same lines all the time, so that nothing below moves during a hand. */}
        {!inHand ? (
          <p className="poker-cards" />
        ) : cards ? (
          <Cards
            key={handNumber}
            cards={cards}
            label={`Cards of ${name}`}
            order={orderOf(i)}
            best={best}
          />
        ) : (
          <HiddenCards key={handNumber} order={orderOf(i)} />
        )}
        <p>{(inHand && category) || '\u{a0}'}</p>
        {won ? (
          <p className="poker-won">{won}</p>
        ) : (
          <p>{(place === null || turn === null ? noteOf(player) : '') || '\u{a0}'}</p>
        )}
      </li>
    );
  };

  return (
    <ul className="poker-seats" role="list" aria-label="Players at the table">
      {players.map(tile)}
    </ul>
  );
}
