import { randomInt } from 'node:crypto';
import {
  MAX_ROOM_PLAYERS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type Player,
} from '@hub/protocol';
import { HubError } from './hub-error';
import type { HubSocket } from './sockets';
import { uniqueName } from './unique-name';

interface Member {
  /** With a name that is unique in the room, so it can differ from the player's own. */
  player: Player;
  /** Null while the player is offline. */
  socket: HubSocket | null;
  /** Gives up the player's place. Runs only while they are offline. */
  removal?: NodeJS.Timeout;
}

interface Room {
  code: string;
  /** By player id, longest in the room first. */
  members: Map<string, Member>;
  /** Deletes the room. Runs only while nobody in it is online. */
  expiry?: NodeJS.Timeout;
}

/**
 * All rooms. A player is in one room at most. Losing the connection keeps their place for
 * `holdMs`; a room is deleted once nobody has been online in it for that long.
 */
export class Rooms {
  private readonly byCode = new Map<string, Room>();
  private readonly byPlayer = new Map<string, Room>();
  /** Connections that already have a "disconnect" listener. */
  private readonly watched = new WeakSet<HubSocket>();

  constructor(private readonly holdMs = 10 * 60_000) {}

  create(socket: HubSocket, player: Player): string {
    let code: string;
    do code = randomCode();
    while (this.byCode.has(code));
    const room: Room = { code, members: new Map() };
    this.byCode.set(code, room);
    this.enter(socket, player, room);
    return code;
  }

  /** Also takes back the place of a player who was offline. */
  join(socket: HubSocket, player: Player, code: string): void {
    const room = this.byCode.get(code);
    if (!room) throw new HubError('room_not_found');
    const member = room.members.get(player.playerId);
    if (member?.socket === socket) return;
    if (!member && room.members.size >= MAX_ROOM_PLAYERS) throw new HubError('room_full');
    this.enter(socket, player, room);
  }

  leave({ playerId }: Player): void {
    const room = this.byPlayer.get(playerId);
    if (!room) return;
    clearTimeout(room.members.get(playerId)?.removal);
    room.members.delete(playerId);
    this.byPlayer.delete(playerId);
    this.expireIfDeserted(room);
    announce(room);
  }

  /** Shows the player's new name to everyone in their room, if they are in one. */
  update(player: Player): void {
    const room = this.byPlayer.get(player.playerId);
    const member = room?.members.get(player.playerId);
    if (!room || !member) return;
    const { name } = member.player;
    member.player = withUniqueName(room, player);
    if (member.player.name !== name) announce(room);
  }

  private enter(socket: HubSocket, player: Player, room: Room): void {
    const { playerId } = player;
    if (this.byPlayer.get(playerId) !== room) this.leave(player);
    if (!this.watched.has(socket)) {
      this.watched.add(socket);
      socket.once('disconnect', () => this.disconnected(socket, player));
    }
    clearTimeout(room.expiry);
    room.expiry = undefined;

    const member = room.members.get(playerId);
    clearTimeout(member?.removal);
    // Setting an existing key keeps the player's position.
    room.members.set(playerId, { player: member?.player ?? withUniqueName(room, player), socket });
    this.byPlayer.set(playerId, room);
    announce(room);
  }

  private disconnected(socket: HubSocket, player: Player): void {
    const room = this.byPlayer.get(player.playerId);
    const member = room?.members.get(player.playerId);
    // Not if the player left, or is back on a newer connection.
    if (!room || member?.socket !== socket) return;
    member.socket = null;
    member.removal = startTimer(() => this.leave(player), this.holdMs);
    this.expireIfDeserted(room);
    announce(room);
  }

  private expireIfDeserted(room: Room): void {
    if ([...room.members.values()].some((member) => member.socket)) return;
    // By then nobody is left in it: everyone went offline before this started.
    room.expiry ??= startTimer(() => this.byCode.delete(room.code), this.holdMs);
  }
}

/** Does not keep the process running. */
function startTimer(callback: () => void, ms: number): NodeJS.Timeout {
  return setTimeout(callback, ms).unref();
}

function withUniqueName({ members }: Room, player: Player): Player {
  const others = [...members.values()].filter((other) => other.player.playerId !== player.playerId);
  const name = uniqueName(
    player.name,
    others.map((other) => other.player.name),
  );
  return { ...player, name };
}

function announce({ code, members }: Room): void {
  const all = [...members.values()];
  const players = all.map(({ player, socket }) => ({ ...player, online: socket !== null }));
  for (const { socket } of all) socket?.emit('room', { code, players });
}

function randomCode(): string {
  return Array.from(
    { length: ROOM_CODE_LENGTH },
    () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)],
  ).join('');
}
