import { useEffect, useRef, useState } from 'react';
import type { GameClientProps } from '@hub/game-sdk';
import { TurnSign, useAct, useLastMove } from '@hub/game-sdk/ui';
import { spymasterOf, startProblem, TEAMS, type Action, type View } from '../view.ts';
import { Board } from './Board.tsx';
import { ClueForm } from './ClueForm.tsx';
import { Sign } from './Sign.tsx';
import './style.css';
import { Teams } from './Teams.tsx';
import {
  clueText,
  KIND_TEXT,
  lastGuess,
  lastGuessText,
  missedText,
  remainingText,
  roleText,
  statusText,
} from './text.ts';

export default function WordSpies(props: GameClientProps<View, Action>) {
  const { view, mySeat, seats, active, send, now, holdResult } = props;
  const { phase, players, cards, turn, clues, remaining } = view;
  const { act, sending, refusal } = useAct(send, view.endsAt);
  const status = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<Element>(null);
  /** Only counts for the clue it was made for. */
  const [choice, setChoice] = useState({ card: 0, clue: 0 });

  const me = players.find(({ seat }) => seat === mySeat) ?? null;
  const setup = phase === 'setup';
  const playing = turn !== null;
  const spymaster = playing && me?.role === 'spymaster';
  const guesser = playing && me?.role === 'guesser';
  const canAct = active && !sending;
  const canGuess = canAct && guesser && phase === 'guess' && turn === me.team;
  const chosen =
    canGuess && choice.clue === clues.length && !cards[choice.card]!.revealed ? choice.card : null;
  const mayPass = canGuess && clues.at(-1)!.guesses.length > 0;
  const missed = missedText(view, me);
  const needsSpymaster = playing && !!me?.team && !spymasterOf(players, me.team);
  /** Not `canAct`: the sign stays the same while something is sent. */
  const mustAct = playing
    ? me?.team === turn && (needsSpymaster || me.role === (phase === 'clue' ? 'spymaster' : 'guesser'))
    : setup && me !== null && !me.team;

  useLastMove(holdResult, view.end === 'agents' || view.end === 'assassin', 1000);
  // A card that was revealed before the page was opened does not turn.
  const guess = lastGuess(view);
  const [oldGuess] = useState(guess?.id);

  const givesClue = spymaster && phase === 'clue' && turn === me.team;
  const alert = refusal && <p role="alert">{refusal}</p>;

  // When the button or field that had the focus is gone, a screen reader continues from the status.
  useEffect(() => {
    if (!lastFocus.current || lastFocus.current.isConnected) return;
    lastFocus.current = null;
    if (document.activeElement === document.body) status.current?.focus({ preventScroll: true });
  }, [view]);

  return (
    <div className="word-spies" onFocus={({ target }) => (lastFocus.current = target)}>
      {/* In the colour of the team whose turn it is. */}
      <div className={turn ?? ''}>
        <TurnSign
          ref={status}
          icon={turn && <Sign kind={turn} />}
          act={mustAct}
          endsAt={view.endsAt}
          now={now}
        >
          <p>{lastGuessText(view)}</p>
          <p>
            <strong>{statusText(view, me)}</strong>
          </p>
          {missed && <p>{missed}</p>}
        </TurnSign>
      </div>
      {!setup && (
        <ul className="word-spies-score" aria-label="Score">
          {TEAMS.map((team) => (
            <li key={team} className={`${team} ${team === turn ? 'turn' : ''}`}>
              <Sign kind={team} />
              <span>
                <strong>{KIND_TEXT[team]}</strong>
                {team === me?.team && ' (your team)'}: {remainingText(remaining[team])}
              </span>
            </li>
          ))}
        </ul>
      )}
      {playing && me?.team && (
        <p className={`word-spies-role ${me.role}`}>
          <span aria-hidden>{me.role === 'spymaster' ? '🔑' : '🔍'}</span> {roleText(me)}
        </p>
      )}
      {givesClue && (
        <ClueForm
          active={canAct}
          onClue={(word, number) => void act({ type: 'clue', word, number })}
          alert={alert}
        />
      )}
      {needsSpymaster && (
        <div className="row">
          <button
            type="button"
            className="main"
            aria-disabled={!canAct}
            onClick={() => canAct && void act({ type: 'take-over' })}
          >
            Become the spymaster
          </button>
          <span>You will see who is behind the words, and give the clues.</span>
        </div>
      )}
      {!setup && cards.length > 0 && (
        <Board
          cards={cards}
          chosen={chosen}
          onChoose={guesser ? (card) => setChoice({ card, clue: clues.length }) : null}
          reveal={guess && guess.id !== oldGuess ? guess : null}
          active={canGuess}
        />
      )}
      {guesser && (
        <div className={`row word-spies-actions ${canGuess || refusal ? 'sticky' : ''}`}>
          <button
            type="button"
            className="main"
            aria-disabled={chosen === null}
            onClick={() => chosen !== null && void act({ type: 'guess', card: chosen })}
          >
            {chosen === null ? 'Reveal a card' : `Reveal “${cards[chosen]!.word}”`}
          </button>
          <button
            type="button"
            aria-disabled={!mayPass}
            onClick={() => mayPass && void act({ type: 'pass' })}
          >
            End turn
          </button>
          {alert}
        </div>
      )}
      <Teams
        view={view}
        mySeat={mySeat}
        seats={seats}
        onJoin={setup && canAct ? (team, role) => void act({ type: 'join', team, role }) : null}
      />
      {setup && me && (
        <>
          <p className="muted">
            Two teams look for their agents behind 25 words. The spymasters see where they are and
            give clues: one word, and how many words it is for. Stay away from the assassin: who
            finds it loses. When the time is up, the match starts by itself.
          </p>
          <button
            type="button"
            className="main"
            aria-disabled={!canAct || startProblem(players) !== null}
            onClick={() => canAct && !startProblem(players) && void act({ type: 'start' })}
          >
            Start the match
          </button>
        </>
      )}
      {clues.length > 0 && (
        <section aria-label="Clues">
          <h3>Clues</h3>
          <ol className="word-spies-clues">
            {clues.map((clue, i) => (
              <li key={i}>
                {KIND_TEXT[clue.team]}: {clueText(clue)}
                {clue.guesses.length > 0 &&
                  ` → ${clue.guesses
                    .map((card) => `${cards[card]!.word} (${KIND_TEXT[cards[card]!.kind!]})`)
                    .join(', ')}`}
              </li>
            ))}
          </ol>
        </section>
      )}
      {!givesClue && !guesser && alert && <div className="word-spies-actions sticky">{alert}</div>}
    </div>
  );
}
