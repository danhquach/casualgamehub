import { useState, type CSSProperties, type ReactNode } from 'react';
import { suitOf } from '../cards.ts';
import { cardText } from './text.ts';

/** After how many other cards one is dealt or turned. Null if it was already there. */
type Order = (index: number) => number | null;

interface CardProps {
  look: string;
  order: number | null;
  children?: ReactNode;
}

function Card({ look, order, children }: CardProps) {
  // As it was when the card came.
  const [turn] = useState(order);
  return (
    <span
      className={`poker-card ${look} ${turn === null ? '' : 'dealt'}`}
      style={{ '--order': turn } as CSSProperties}
    >
      {children}
    </span>
  );
}

/** Cards that can be seen. */
export function Cards({
  cards,
  label,
  order,
  best,
}: {
  cards: readonly number[];
  label: string;
  order: Order;
  /** The five cards of the hand that won. Those of them that are here stand out. */
  best?: readonly number[] | null;
}) {
  return (
    <ul className="poker-cards" role="list" aria-label={label}>
      {cards.map((card, i) => {
        const { rank, sign, name } = cardText(card);
        const red = suitOf(card) === 1 || suitOf(card) === 2;
        const wins = best?.includes(card);
        const look = [red && 'red', best && (wins ? 'best' : 'rest')].filter(Boolean).join(' ');
        return (
          <li key={card}>
            <Card look={look} order={order(i)}>
              <span role="img" aria-label={wins ? `${name}, in the winning hand` : name}>
                {rank}
                {sign}
              </span>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}

/** Only for the eye: how many chips is next to it. */
export function Chips() {
  return <span className="poker-chips" aria-hidden />;
}

/** The two cards of someone else. */
export function HiddenCards({ order }: { order: Order }) {
  return (
    <span className="poker-cards" role="img" aria-label="Two hidden cards">
      <Card look="back" order={order(0)} />
      <Card look="back" order={order(1)} />
    </span>
  );
}
