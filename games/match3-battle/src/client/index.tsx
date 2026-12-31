import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { GameClientProps, SeatId } from '@hub/game-sdk';
import { TimeLeft, useAct } from '@hub/game-sdk/ui';
import { groupsOf, isFrozen, swapped, swapProblem } from '../board.ts';
import { MAX_SHIELD, type Action, type PlayerView, type View } from '../view.ts';
import { Board, Gems } from './Board.tsx';
import { Gem } from './Gem.tsx';
import { BoardShow } from './show.ts';
import './style.css';
import { endText, iceText, moveText } from './text.ts';

const withoutMovement = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The board of a player while gems move. */
function useShow(player: PlayerView, now: () => number) {
  const [show] = useState(() => new BoardShow(player, now, withoutMovement));
  const shown = useSyncExternalStore(show.subscribe, show.get, show.get);
  useEffect(() => {
    show.begin();
    return () => show.stop();
  }, [show]);
  useEffect(() => show.update(player), [show, player]);
  return { show, shown };
}

interface PlayerProps {
  player: PlayerView;
  maxHealth: number;
  title: ReactNode;
}

/** The health and shield of a player. */
function Stats({ player, maxHealth, title }: PlayerProps) {
  const { health, shield } = player;
  return (
    <div className="match3-battle-stats">
      <h3>{title}</h3>
      <p>
        <strong>{health}</strong> of {maxHealth} health
      </p>
      <div className="match3-battle-bar health" aria-hidden>
        <div style={{ width: `${(health / maxHealth) * 100}%` }} />
      </div>
      <p>
        <strong>{shield}</strong> shield
      </p>
      <div className="match3-battle-bar shield" aria-hidden>
        <div style={{ width: `${(shield / MAX_SHIELD) * 100}%` }} />
      </div>
    </div>
  );
}

function LastMove({ player: { move } }: { player: PlayerView }) {
  return <p className="match3-battle-move">{move ? moveText(move) : 'No swap yet.'}</p>;
}

/** A player whose gems can only be watched. */
function Other({ now, ...props }: PlayerProps & { now: () => number }) {
  const { player } = props;
  const { shown } = useShow(player, now);
  return (
    <section className="match3-battle-other">
      <div className="match3-battle-board" role="img" aria-label={`Gems, ${iceText(player.board)}`}>
        <Gems shown={shown} />
      </div>
      <Stats {...props} />
      <LastMove player={player} />
    </section>
  );
}

interface MineProps extends PlayerProps {
  active: boolean;
  send: GameClientProps<View, Action>['send'];
  now: () => number;
}

function Mine({ active, send, now, ...props }: MineProps) {
  const { player } = props;
  const { board, move } = player;
  const { show, shown } = useShow(player, now);
  const { act, refusal } = useAct(send, move?.id);
  const [problem, setProblem] = useState<string | null>(null);
  /** Counts the swaps, also those that were not sent. */
  const [count, setCount] = useState(0);
  const reason = problem ?? refusal;

  function swap(from: number, to: number) {
    // The same rules as on the server, so there is no need to ask it.
    const wrong = swapProblem(board, from, to);
    setProblem(wrong);
    setCount(count + 1);
    if (!wrong) {
      void show.swap(from, to);
      void act({ type: 'swap', from, to }).then((ok) => ok || show.undo());
    } else if (
      ![from, to].some((cell) => isFrozen(board[cell]!)) &&
      groupsOf(swapped(board, from, to)).length === 0
    ) {
      void show.tryOut(from, to);
    }
  }

  return (
    <section className="match3-battle-mine">
      <Stats {...props} />
      <LastMove player={player} />
      <Board shown={shown} active={active} onSwap={swap} />
      {/* A new element each time, so the same reason is read aloud again. */}
      <p role="alert">{active && reason && <span key={count}>{reason}</span>}</p>
    </section>
  );
}

export default function Match3Battle(props: GameClientProps<View, Action>) {
  const { view, mySeat, seats, active, send, now } = props;
  const { phase, players, maxHealth, endsAt } = view;
  const me = players.find(({ seat }) => seat === mySeat) ?? null;
  const others = players.filter((player) => player !== me);

  const nameOf = (seat: string) =>
    seat === mySeat ? 'You' : seats.find(({ id }) => id === seat)!.name;
  const titleOf = (seat: SeatId) => {
    const { avatar, name, status } = seats.find(({ id }) => id === seat)!;
    return (
      <>
        <span aria-hidden>{avatar}</span> {name}
        {seat === mySeat && <span className="muted"> (you)</span>}
        {status === 'offline' && <span className="muted"> (offline)</span>}
      </>
    );
  };

  return (
    <div className="match3-battle">
      <div className="match3-battle-status">
        <div aria-live="polite">
          <p>
            <strong>
              {phase === 'ready' && 'Get ready. Both play at the same time.'}
              {phase === 'playing' && 'Make lines of three or more.'}
              {phase === 'over' && endText(view, nameOf)}
            </strong>
          </p>
          {/* The other player's moves are not read aloud, as there would be no end to it. */}
          <p className="match3-battle-read">
            {me?.move && `${moveText(me.move)} The opponent has ${others[0]!.health} health.`}
          </p>
          <p className="match3-battle-read">
            {me && phase === 'playing' && `You have ${me.health} health, ${iceText(me.board)}.`}
          </p>
        </div>
        {endsAt !== null && (
          <TimeLeft
            label={phase === 'ready' ? 'Starts in' : 'Time left'}
            endsAt={endsAt}
            now={now}
          />
        )}
      </div>
      <div className={`match3-battle-players ${me ? '' : 'watching'}`}>
        {others.map((player) => (
          <Other
            key={player.seat}
            {...{ player, maxHealth, now }}
            title={titleOf(player.seat)}
          />
        ))}
        {me && (
          <Mine
            {...{ maxHealth, send, now }}
            player={me}
            title={titleOf(me.seat)}
            active={active && phase === 'playing'}
          />
        )}
      </div>
      <Help />
    </div>
  );
}

function Help() {
  return (
    <details>
      <summary>How to play</summary>
      <ul>
        <li>Swipe a gem, or choose it and then the one next to it. The swap has to make a line.</li>
        <li className="row">
          {[0, 1, 2, 3].map((gem) => (
            <Gem key={gem} gem={gem} />
          ))}
          Triangle, star, diamond, hexagon: damage to the opponent
        </li>
        <li className="row">
          <Gem gem={4} /> Heart: health for you
        </li>
        <li className="row">
          <Gem gem={5} /> Shield: is hit before your health
        </li>
        <li className="row">
          <Gem gem={6} /> Frozen: cannot be swapped until a gem next to it is cleared
        </li>
        <li>
          Lines of four or more are stronger and freeze gems of the opponent. New lines from falling
          gems are a combo, and stronger, too.
        </li>
      </ul>
    </details>
  );
}
