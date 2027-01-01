import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { GameClientProps, SeatId } from '@hub/game-sdk';
import { TimeLeft, useAct } from '@hub/game-sdk/ui';
import {
  FROZEN,
  groupsOf,
  isFrozen,
  KINDS,
  swapped,
  swapProblem,
  type Kind,
} from '../board.ts';
import { MAX_DEFENCE, SKILLS, type Action, type PlayerView, type View } from '../view.ts';
import { Board, Gems } from './Board.tsx';
import { Gem } from './Gem.tsx';
import { BoardShow } from './show.ts';
import { Charge, Effects } from './Skills.tsx';
import './style.css';
import { endText, iceText, moveText, nameOf, skillsText } from './text.ts';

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
  other: PlayerView;
  maxHealth: number;
  title: ReactNode;
}

/** The health, defence and skills of a player. */
function Stats({ player, maxHealth, title }: Omit<PlayerProps, 'other'>) {
  const { health, defence } = player;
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
        <strong>{defence}</strong> defence
      </p>
      <div className="match3-battle-bar defence" aria-hidden>
        <div style={{ width: `${(defence / MAX_DEFENCE) * 100}%` }} />
      </div>
      <Charge player={player} />
    </div>
  );
}

function LastMove({ player: { move } }: { player: PlayerView }) {
  return <p className="match3-battle-move">{move ? moveText(move) : 'No swap yet.'}</p>;
}

/** A player whose gems can only be watched. */
function Other({ now, ...props }: PlayerProps & { now: () => number }) {
  const { player, other } = props;
  const { shown } = useShow(player, now);
  return (
    <section className="match3-battle-other">
      <div className="match3-battle-board" role="img" aria-label={`Gems, ${iceText(player.board)}`}>
        <Gems shown={shown} />
        <Effects {...{ player, other }} />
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
  const { player, other } = props;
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
      <Board shown={shown} active={active} onSwap={swap}>
        <Effects {...{ player, other }} />
      </Board>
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

  const playerName = (seat: string) =>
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
              {phase === 'playing' && 'Make lines to charge your skills.'}
              {phase === 'over' && endText(view, playerName)}
            </strong>
          </p>
          {/* A new element for each move, so the same text is read aloud again. */}
          <p className="match3-battle-read">
            {me?.move && (
              <span key={me.move.id}>
                {moveText(me.move)} The opponent has {others[0]!.health} health.
              </span>
            )}
          </p>
          {/* Of other players, only the skills, as there would be no end to it. */}
          {others.map(({ seat, move }) => (
            <p key={seat} className="match3-battle-read">
              {move && move.skills.length > 0 && (
                <span key={move.id}>
                  {playerName(seat)} used {skillsText(move.skills)}
                </span>
              )}
            </p>
          ))}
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
            other={players.find((each) => each !== player)!}
            title={titleOf(player.seat)}
          />
        ))}
        {me && (
          <Mine
            {...{ maxHealth, send, now }}
            player={me}
            other={others[0]!}
            title={titleOf(me.seat)}
            active={active && phase === 'playing'}
          />
        )}
      </div>
      <Help />
    </div>
  );
}

const HELP: Readonly<Record<Kind, string>> = {
  fire: `${SKILLS.fire.damage} damage`,
  metal: `${SKILLS.metal.damage} damage, and defence does not help against it`,
  ice: `${SKILLS.ice.damage} damage, and freezes ${SKILLS.ice.freezes} gems of the opponent`,
  earth: `${SKILLS.earth.defence} defence for you, which takes damage before your health`,
  wood: `${SKILLS.wood.health} health for you`,
};

function Help() {
  return (
    <details>
      <summary>How to play</summary>
      <ul>
        <li>Swipe a gem, or choose it and then the one next to it. The swap has to make a line.</li>
        <li>
          Gems charge the skill of their element, which is used by itself when it is full. Lines of
          four or more charge more, and so do new lines from falling gems.
        </li>
        {KINDS.map((kind, gem) => (
          <li key={kind} className="row">
            <Gem gem={gem} /> {nameOf(kind)}: {HELP[kind]}
          </li>
        ))}
        <li className="row">
          <Gem gem={FROZEN} /> Frozen: cannot be swapped until a gem next to it is cleared
        </li>
      </ul>
    </details>
  );
}
