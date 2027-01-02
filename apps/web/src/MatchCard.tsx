import {
  Component,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { ResultLook, SeatInfo } from '@hub/game-sdk';
import type { ChosenGame, MatchInfo, Player, RoomPlayer } from '@hub/protocol';
import { games } from '@hub/registry';
import { screens } from '@hub/registry/client';
import { Ending } from './Ending';
import { Start } from './GamePicker';
import type { ActionResult, MatchView } from './hub';
import { avatarEmoji, playerColor } from './PlayerBadge';
import type { Tune } from './sound';
import { Title } from './Title';

interface Props {
  me: Player;
  isHost: boolean;
  /** Cannot change while there is a match, so it is the game of this one. */
  chosen: ChosenGame;
  match: MatchInfo;
  /** Null until the server has sent it. */
  view: MatchView | null;
  /** False while the connection is down. */
  online: boolean;
  players: readonly RoomPlayer[];
  onAct: (payload: unknown) => Promise<ActionResult>;
  now: () => number;
  onRematch: () => Promise<boolean>;
  onChangeGame: () => Promise<boolean>;
}

/** In this time, the last view arrives after the match is over. */
const VIEW_MS = 100;

/** The match, and afterwards its result. */
export function MatchCard(props: Props) {
  const { me, isHost, chosen, match, view, online, players, onAct, now } = props;
  const game = games.find(({ id }) => id === chosen.id);
  const seat = match.seats.find(
    ({ player, status }) => player.playerId === me.playerId && status !== 'left',
  );
  const seats = useMemo(() => match.seats.map(seatInfo), [match.seats]);
  // Not for someone who comes when it is over, such as after a reload.
  const [sawMatch] = useState(match.status === 'playing');
  const [closed, setClosed] = useState(false);
  // The game can hold the result back, once it has the last view. That comes after the status.
  const [held, setHeld] = useState(false);
  const [ready, setReady] = useState(false);
  const [look, setLook] = useState<ResultLook>({});
  const over = match.status === 'over';
  const board = useRef<HTMLDivElement>(null);
  const boardHadFocus = useRef(false);
  useLayoutEffect(() => {
    // Out of reach now, so browsers take the focus from it before the result is there.
    boardHadFocus.current = over && board.current?.contains(document.activeElement) === true;
  }, [over]);
  useEffect(() => {
    if (!over) return;
    const timer = setTimeout(() => setReady(true), VIEW_MS);
    return () => clearTimeout(timer);
  }, [over]);
  const heading = useRef<HTMLDivElement>(null);
  if (!game) return null;

  const Screen = screens[game.id]!;
  const playing = match.status === 'playing';
  const result = resultOf(match, seat?.id);
  const ending = over && sawMatch && !closed ? endingOf(match, seat?.id) : null;
  const next = !playing && (
    <>
      <Start {...{ isHost, game, players }} onStart={props.onRematch} label="Rematch" />
      {isHost && <ChangeGame onChange={props.onChangeGame} />}
    </>
  );
  const popup = ending && ready && !held && (
    <Ending
      {...{ ending, result, look, boardHadFocus }}
      onClose={() => {
        setClosed(true);
        // The button is gone, and the focus with it.
        heading.current?.querySelector('h2')?.focus();
      }}
    >
      {next}
    </Ending>
  );
  return (
    <section className="card match">
      {/* Read aloud when it becomes the result. The key lets it take the focus if nothing has it. */}
      <div aria-live="polite" ref={heading}>
        <Title key={match.status}>{playing ? game.name : result}</Title>
      </div>
      {playing && !seat && (
        <p>
          You are watching.{' '}
          {players.some(({ playerId, watching }) => playerId === me.playerId && watching)
            ? 'To play in the next match, turn off “Only watch”.'
            : 'You can play in the next match.'}
        </p>
      )}
      <div className={playing || held ? 'stage' : 'stage over'}>
        {/* Before the board if it is above it, also for the keyboard. */}
        {look.beside && popup}
        {/* Out of reach while the result covers it. */}
        <div className="board" ref={board} inert={ending !== null && !look.beside}>
          {view && (
            <ScreenGuard>
              <Suspense fallback={<p>Loading the game…</p>}>
                <Screen
                  // The server sent it for this game.
                  view={view.view as never}
                  mySeat={seat?.id ?? null}
                  seats={seats}
                  active={online && playing && seat !== undefined}
                  send={onAct}
                  now={now}
                  holdResult={setHeld}
                  setResultLook={setLook}
                />
              </Suspense>
            </ScreenGuard>
          )}
        </div>
        {!look.beside && popup}
      </div>
      {!ending && next}
    </section>
  );
}

function ChangeGame({ onChange }: { onChange: () => Promise<boolean> }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button type="button" onClick={() => void onChange().then((done) => setFailed(!done))}>
        Change game
      </button>
      {failed && <p role="alert">That did not work. Try again.</p>}
    </>
  );
}

function seatInfo({ id, player, status }: MatchInfo['seats'][number]): SeatInfo {
  const { name, avatar, color } = player;
  return { id, name, avatar: avatarEmoji[avatar], color: playerColor[color], status };
}

export function resultOf({ status, seats, winners }: MatchInfo, mySeat?: string): string {
  if (status === 'failed') return 'A mistake in the game ended this match.';
  if (winners.length === 0) return 'It is a draw.';
  if (winners.some((seat) => seat === mySeat)) return 'You won!';
  const names = seats.filter(({ id }) => winners.includes(id)).map(({ player }) => player.name);
  const won = `${new Intl.ListFormat('en').format(names)} won.`;
  return mySeat ? `You lost. ${won}` : won;
}

/** How it ended for this player. Without a winner or a seat, it is just over. */
export function endingOf({ winners }: MatchInfo, mySeat?: string): Tune {
  if (!mySeat || winners.length === 0) return 'over';
  return winners.some((seat) => seat === mySeat) ? 'won' : 'lost';
}

/** Shows an error instead of the game when its screen fails, and keeps the rest of the page. */
class ScreenGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card">
        <p role="alert">
          The game cannot be shown. Reload the page to go on. You keep your place in the match.
        </p>
        <button type="button" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
