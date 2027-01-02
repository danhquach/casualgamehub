import type { ReactNode } from 'react';
import type { GameClientProps, SeatId } from '@hub/game-sdk';
import { useAct } from '@hub/game-sdk/ui';
import type { Action, PlayerView, View } from '../view.ts';
import { endText, waitText } from './text.ts';

interface Props extends Pick<GameClientProps<View, Action>, 'view' | 'mySeat' | 'active' | 'send'> {
  /** Of the boards. */
  look: string;
  /** Gives "You" for the viewer. */
  playerName: (seat: string) => string;
  titleOf: (seat: SeatId) => ReactNode;
}

/** Before the gems are drawn: who is ready. Also the end of a match that never began. */
export function Waiting({ view, mySeat, active, send, look, playerName, titleOf }: Props) {
  const { phase, players } = view;
  const me = players.find(({ seat }) => seat === mySeat);
  const { act, sending, refusal } = useAct(send, me?.ready);
  const canAct = active && !sending;

  const board = (player: PlayerView) => (
    <section
      key={player.seat}
      className={player === me ? 'match3-battle-mine' : 'match3-battle-other'}
    >
      <h3>{titleOf(player.seat)}</h3>
      <div className="match3-battle-board match3-battle-empty">
        {phase === 'waiting' && (
          <p>
            <span aria-hidden>{player.ready ? '✅' : '⏳'}</span>{' '}
            {player.ready ? 'Ready' : 'Not ready yet'}
          </p>
        )}
        {phase === 'waiting' && player === me && (
          // The same button, so it keeps the focus.
          <button
            type="button"
            className={me.ready ? '' : 'main'}
            aria-disabled={!canAct}
            onClick={({ detail }) => {
              // The second of two fast clicks does not take it back.
              if (canAct && detail < 2) void act({ type: 'ready', ready: !me.ready });
            }}
          >
            {me.ready ? 'Wait, not ready' : 'Ready'}
          </button>
        )}
      </div>
      {player === me && <p role="alert">{refusal}</p>}
    </section>
  );

  return (
    <>
      <div className="match3-battle-status">
        <div aria-live="polite">
          <p>
            <strong>
              {phase === 'waiting' ? waitText(view, mySeat, playerName) : endText(view, playerName)}
            </strong>
          </p>
        </div>
      </div>
      <div className={`match3-battle-players ${look}`}>
        {players.filter((player) => player !== me).map(board)}
        {me && board(me)}
      </div>
    </>
  );
}
