import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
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
import { Change, Impact, useFlights, useHits, type Hit, type Shows } from './Impact.tsx';
import { useLayout } from './layout.ts';
import { BoardShow, type Shown } from './show.ts';
import { Charge } from './Skills.tsx';
import { shownStats } from './stats.ts';
import './style.css';
import { endText, iceText, moveText, nameOf, skillsText } from './text.ts';
import { Waiting } from './Waiting.tsx';

const withoutMovement = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The board of a player while gems move. */
function useShow(player: PlayerView, now: () => number) {
  const [show] = useState(() => new BoardShow(player, now, withoutMovement));
  const shown = useSyncExternalStore(show.subscribe, show.get, show.get);
  useEffect(() => {
    show.begin();
    return () => show.stop();
  }, [show]);
  // Before the browser draws, as the new view already counts what is not shown yet.
  useLayoutEffect(() => show.update(player), [show, player]);
  return { show, shown };
}

interface PlayerProps extends Shows {
  player: PlayerView;
  other: PlayerView;
  maxHealth: number;
  title: ReactNode;
  /** What flies between the players is drawn there. */
  sky: RefObject<HTMLElement | null>;
}

/** What both screens of a player need. */
function usePlayer({ player, other, maxHealth, shown, otherShown, sky }: PlayerProps) {
  const section = useRef<HTMLElement>(null);
  const hits = useHits({ shown, otherShown });
  useFlights(section, sky, player, shown, withoutMovement);
  return { section, hits, ...shownStats(player, other, shown, otherShown, maxHealth) };
}

/** From here on, the health stands out. */
const LOW_HEALTH = 0.3;

interface BarsProps {
  health: number;
  defence: number;
  maxHealth: number;
  hits: readonly Hit[];
}

/** The health and defence of a player, next to their board and as high as it is. */
function Bars({ health, defence, maxHealth, hits }: BarsProps) {
  const low = health <= maxHealth * LOW_HEALTH;
  return (
    <div className="match3-battle-bars">
      <p className="match3-battle-read">
        {health} of {maxHealth} health, {defence} defence
      </p>
      <Upright
        look={low ? 'health low' : 'health'}
        icon={low ? '⚠️' : '❤️'}
        value={health}
        max={maxHealth}
      >
        <Change hits={hits} of="health" />
      </Upright>
      <Upright look="defence" icon="🛡️" value={defence} max={MAX_DEFENCE}>
        <Change hits={hits} of="defence" />
      </Upright>
    </div>
  );
}

interface UprightProps {
  look: string;
  icon: string;
  value: number;
  max: number;
  children: ReactNode;
}

function Upright({ look, icon, value, max, children }: UprightProps) {
  return (
    <div className={`match3-battle-upright ${look}`} aria-hidden>
      <span>{icon}</span>
      <div className="match3-battle-bar">
        <div style={{ height: `${(value / max) * 100}%` }} />
      </div>
      <strong>{value}</strong>
      {children}
    </div>
  );
}

function LastMove({ shown: { done: move } }: { shown: Shown }) {
  return <p className="match3-battle-move">{move ? moveText(move) : 'No swap yet.'}</p>;
}

/** A player whose gems can only be watched. */
function Other(props: PlayerProps) {
  const { player, maxHealth, title, shown } = props;
  const { section, hits, health, defence } = usePlayer(props);
  return (
    <section className="match3-battle-other" ref={section} data-seat={player.seat}>
      <h3>{title}</h3>
      <Bars {...{ health, defence, maxHealth, hits }} />
      <div className="match3-battle-board" role="img" aria-label={`Gems, ${iceText(player.board)}`}>
        <Gems shown={shown} />
        <Impact burst={shown.burst} hits={hits} />
      </div>
      <Charge shown={shown} />
      <LastMove shown={shown} />
    </section>
  );
}

interface MineProps extends PlayerProps {
  active: boolean;
  send: GameClientProps<View, Action>['send'];
  show: BoardShow;
}

function Mine({ active, send, show, ...props }: MineProps) {
  const { player, maxHealth, title, shown } = props;
  const { section, hits, health, defence } = usePlayer(props);
  const { board, move } = player;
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
    <section className="match3-battle-mine" ref={section} data-seat={player.seat}>
      <h3>{title}</h3>
      <Bars {...{ health, defence, maxHealth, hits }} />
      <Board shown={shown} active={active} onSwap={swap}>
        <Impact burst={shown.burst} hits={hits} />
      </Board>
      <Charge shown={shown} />
      <LastMove shown={shown} />
      {/* A new element each time, so the same reason is read aloud again. */}
      <p role="alert">{active && reason && <span key={count}>{reason}</span>}</p>
    </section>
  );
}

interface PlayingProps extends Omit<GameClientProps<View, Action>, 'seats'> {
  /** Of the boards. */
  look: string;
  /** Gives "You" for the viewer. */
  playerName: (seat: string) => string;
  titleOf: (seat: SeatId) => ReactNode;
  /** Whether the page was there before the countdown. */
  waited: boolean;
}

/** From the countdown to the end. */
function Playing(props: PlayingProps) {
  const { view, mySeat, active, send, now, holdResult, look, playerName, titleOf, waited } = props;
  const { phase, players, maxHealth, endsAt } = view;
  const me = players.find(({ seat }) => seat === mySeat) ?? null;
  const others = players.filter((player) => player !== me);
  const sky = useRef<HTMLDivElement>(null);
  const shows = [useShow(players[0]!, now), useShow(players[1]!, now)] as const;
  const status = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The button that had the focus is gone, so a screen reader goes on here.
    if (waited && document.activeElement === document.body) {
      status.current!.focus({ preventScroll: true });
    }
  }, [waited]);
  // The last hit is seen before the result.
  const ending =
    phase === 'over' && players.some(({ move }, i) => move?.id !== shows[i]!.shown.landed?.id);
  useEffect(() => {
    holdResult(ending);
    return () => holdResult(false);
  }, [holdResult, ending]);
  const propsOf = (player: PlayerView): PlayerProps => {
    const index = players.indexOf(player);
    const [{ shown }, { shown: otherShown }] = [shows[index]!, shows[1 - index]!];
    const other = players[1 - index]!;
    return { player, other, shown, otherShown, maxHealth, sky, title: titleOf(player.seat) };
  };

  return (
    <>
      <div className="match3-battle-status" ref={status} tabIndex={-1}>
        <div aria-live="polite">
          <p>
            <strong>
              {phase === 'ready' && 'Get ready. Both play at the same time.'}
              {(phase === 'playing' || ending) && 'Make lines to charge your skills.'}
              {phase === 'over' && !ending && endText(view, playerName)}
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
      <div className={`match3-battle-players ${look}`}>
        {others.map((player) => (
          <Other key={player.seat} {...propsOf(player)} />
        ))}
        {me && (
          <Mine
            {...propsOf(me)}
            show={shows[players.indexOf(me)]!.show}
            send={send}
            active={active && phase === 'playing'}
          />
        )}
        <div className="match3-battle-sky" ref={sky} aria-hidden />
      </div>
    </>
  );
}

export default function Match3Battle(props: GameClientProps<View, Action>) {
  const { mySeat, seats, ...rest } = props;
  const { players } = props.view;
  const [layout, changeLayout] = useLayout();
  const isPlayer = players.some(({ seat }) => seat === mySeat);
  const look = isPlayer
    ? [layout.right && 'right', layout.large && 'large'].filter(Boolean).join(' ')
    : '';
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

  const waiting = players.some(({ board }) => board.length === 0);
  const [waited] = useState(waiting);
  const shared = { ...rest, mySeat, look, playerName, titleOf };
  return (
    <div className="match3-battle">
      {/* There all the time, so the start is read aloud wherever the focus is. */}
      <p className="match3-battle-read" aria-live="polite">
        {waited && props.view.phase === 'ready' && 'Both players are ready.'}
      </p>
      {/* Outside of both, so it keeps the focus when the match starts. */}
      {isPlayer && (
        <div className="match3-battle-layout" role="group" aria-label="Your board">
          <label>
            <input
              type="checkbox"
              checked={layout.right}
              onChange={({ target }) => changeLayout({ right: target.checked })}
            />
            My board on the right
          </label>
          <label>
            <input
              type="checkbox"
              checked={layout.large}
              onChange={({ target }) => changeLayout({ large: target.checked })}
            />
            My board larger
          </label>
        </div>
      )}
      {waiting ? <Waiting {...shared} /> : <Playing {...shared} waited={waited} />}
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
        <li>The match starts when both players are ready. The gems come with the countdown.</li>
        <li>❤️ is health, and 🛡️ defence. Who has no health left loses.</li>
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
