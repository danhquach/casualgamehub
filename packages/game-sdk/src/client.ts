// Every package that uses this one gets it too. An import would end up in the bundle.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./css.d.ts" />
import type { ComponentType } from 'react';
import type { SeatId, SeatStatus } from './game.ts';

/** The player in a seat, as the hub shows them. Can change at any time, also the name. */
export interface SeatInfo {
  id: SeatId;
  name: string;
  /** An emoji. */
  avatar: string;
  /** A CSS colour, light enough for black text on it. */
  color: string;
  status: SeatStatus;
}

/** How the hub shows the result of the match. */
export interface ResultLook {
  /** One line more, such as what the winner won with. */
  note?: string;
  /** Above the board instead of on top of it, so that it covers nothing. */
  beside?: boolean;
}

export interface GameClientProps<View, Action> {
  /** From `viewFor`. */
  view: View;
  /** Null for a spectator. */
  mySeat: SeatId | null;
  /** In the order of play. */
  seats: readonly SeatInfo[];
  /** Whether actions can be sent. False while the connection is down and once the match is over. */
  active: boolean;
  /** Sends an action. The new view arrives by itself. */
  send(action: Action): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** The server's clock, for showing the time left until a deadline. */
  now(): number;
  /** The result of the match waits while this is on, so the last move can be shown first. */
  holdResult(hold: boolean): void;
  /** Call it, in an effect, whenever the look changes. Without it, the result covers the board. */
  setResultLook(look: ResultLook): void;
}

/** The screen of a game: the default export of its `./client`. */
export type GameClient<View, Action> = ComponentType<GameClientProps<View, Action>>;
