import { suitOf } from '../cards.ts';
import { cardText } from './text.ts';

/** Cards that can be seen. */
export function Cards({ cards, label }: { cards: readonly number[]; label: string }) {
  return (
    <ul className="poker-cards" role="list" aria-label={label}>
      {cards.map((card) => {
        const { rank, sign, name } = cardText(card);
        const red = suitOf(card) === 1 || suitOf(card) === 2;
        return (
          <li key={card} className={`poker-card ${red ? 'red' : ''}`}>
            <span role="img" aria-label={name}>
              {rank}
              {sign}
            </span>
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
export function HiddenCards() {
  return (
    <span className="poker-cards" role="img" aria-label="Two hidden cards">
      <span className="poker-card back" />
      <span className="poker-card back" />
    </span>
  );
}
