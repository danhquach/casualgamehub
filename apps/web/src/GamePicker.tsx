import { startTransition, useOptimistic, useState } from 'react';
import { defaultConfig, type GameManifest } from '@hub/game-sdk';
import type { ChosenGame, RoomPlayer } from '@hub/protocol';
import { games } from '@hub/registry';
import { describeSettings, startProblem } from './game-setup';
import { GamePicture } from './GamePicture';
import { Title } from './Title';

interface Props {
  isHost: boolean;
  /** The one the host chose. Everyone sees it. */
  chosen: ChosenGame | null;
  players: readonly RoomPlayer[];
  onChoose: (game: ChosenGame | null) => Promise<boolean>;
  onStart: () => Promise<boolean>;
}

/** Between matches: the host chooses a game and its settings, and starts. */
export function GamePicker({ isHost, chosen, players, onChoose, onStart }: Props) {
  // Shows a choice at once, and goes back to what the server says after its answer.
  const [shown, setShown] = useOptimistic(chosen);
  const [failed, setFailed] = useState(false);
  const game = games.find((each) => each.id === shown?.id);

  function choose(next: ChosenGame | null) {
    startTransition(async () => {
      setShown(next);
      setFailed(!(await onChoose(next)));
    });
  }

  return (
    <section className="card">
      <Title>Next game</Title>
      {game && <GamePicture id={game.id} />}
      {isHost ? (
        <div className="row">
          <label className="field">
            Game
            <select
              value={game?.id ?? ''}
              onChange={({ target }) => {
                const next = games.find((each) => each.id === target.value);
                choose(next ? { id: next.id, config: defaultConfig(next) } : null);
              }}
            >
              <option value="">Choose a game</option>
              {games.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {game && shown && <Settings game={game} chosen={shown} onChange={choose} />}
        </div>
      ) : (
        <Choice game={game} chosen={shown} />
      )}
      {failed && <p role="alert">That was not changed. Try again.</p>}
      {game && <Start {...{ isHost, game, players, onStart }} label="Start" />}
    </section>
  );
}

interface SettingsProps {
  game: GameManifest;
  chosen: ChosenGame;
  onChange: (game: ChosenGame) => void;
}

function Settings({ game, chosen, onChange }: SettingsProps) {
  return Object.entries(game.settings).map(([key, { label, options }]) => (
    <label key={key} className="field">
      {label}
      <select
        // The position, because a value can be a number or text.
        value={options.findIndex((option) => option.value === chosen.config[key])}
        onChange={({ target }) => {
          const { value } = options[Number(target.value)]!;
          onChange({ ...chosen, config: { ...chosen.config, [key]: value } });
        }}
      >
        {options.map((option, i) => (
          <option key={i} value={i}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  ));
}

function Choice({ game, chosen }: { game?: GameManifest; chosen: ChosenGame | null }) {
  if (!game || !chosen) return <p>The host is choosing a game.</p>;
  return (
    <div>
      <p>
        <strong>{game.name}</strong>
      </p>
      {describeSettings(game, chosen).map((text) => (
        <p key={text} className="muted">
          {text}
        </p>
      ))}
    </div>
  );
}

interface StartProps {
  isHost: boolean;
  game: GameManifest;
  players: readonly RoomPlayer[];
  onStart: () => Promise<boolean>;
  label: string;
}

/** The button for the host, or why the match cannot start yet. */
export function Start({ isHost, game, players, onStart, label }: StartProps) {
  const [failed, setFailed] = useState(false);
  const problem = startProblem(game, players);
  return (
    <>
      {isHost && (
        <button
          type="button"
          className="main"
          disabled={problem !== null}
          onClick={() => void onStart().then((started) => setFailed(!started))}
        >
          {label}
        </button>
      )}
      <p className="muted" aria-live="polite">
        {problem ?? (isHost ? '' : 'Waiting for the host to start.')}
      </p>
      {failed && !problem && <p role="alert">The match did not start. Try again.</p>}
    </>
  );
}
