import type { GameClientProps } from '../client.ts';
import type { Action, View } from './counter.ts';

export default function CounterClient({ view, mySeat, seats, active, send }: GameClientProps<View, Action>) {
  const turn = seats.find((seat) => seat.id === view.turn);
  return (
    <section>
      <p>
        {view.total} of {view.target}
      </p>
      <p>{view.turn === mySeat ? 'Your turn' : `${turn?.name}'s turn`}</p>
      {[1, 2, 3].map((add) => (
        <button
          key={add}
          type="button"
          disabled={!active || view.turn !== mySeat}
          onClick={() => void send({ add })}
        >
          Add {add}
        </button>
      ))}
    </section>
  );
}
