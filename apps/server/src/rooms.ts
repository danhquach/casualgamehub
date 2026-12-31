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

interface Room {
  code: string;
  /** Longest in the room first. Names are unique in the room, so they can differ from the player's own. */
  members: Map<HubSocket, Player>;
  /** Deletes the room. Runs only while it is empty. */
  expiry?: NodeJS.Timeout;
}

/**
 * All rooms. A connection is in one room at most, and losing the connection leaves it
 * (#10 will hold the place instead).
 */
export class Rooms {
  private readonly byCode = new Map<string, Room>();
  /** Null once a connection has left its room. */
  private readonly current = new WeakMap<HubSocket, Room | null>();

  constructor(private readonly emptyRoomMs = 10 * 60_000) {}

  create(socket: HubSocket, player: Player): string {
    let code: string;
    do code = randomCode();
    while (this.byCode.has(code));
    const room: Room = { code, members: new Map() };
    this.byCode.set(code, room);
    this.enter(socket, player, room);
    return code;
  }

  join(socket: HubSocket, player: Player, code: string): void {
    const room = this.byCode.get(code);
    if (!room) throw new HubError('room_not_found');
    if (room.members.has(socket)) return;
    if (room.members.size >= MAX_ROOM_PLAYERS) throw new HubError('room_full');
    this.enter(socket, player, room);
  }

  leave(socket: HubSocket): void {
    const room = this.current.get(socket);
    if (!room) return;
    this.current.set(socket, null);
    room.members.delete(socket);
    if (room.members.size === 0) {
      room.expiry = setTimeout(() => this.byCode.delete(room.code), this.emptyRoomMs);
      // Does not keep the process running.
      room.expiry.unref();
    }
    announce(room);
  }

  /** Shows the player's new name to everyone in their room, if they are in one. */
  update(socket: HubSocket, player: Player): void {
    const room = this.current.get(socket);
    if (!room) return;
    const before = room.members.get(socket)?.name;
    place(room, socket, player);
    if (room.members.get(socket)?.name !== before) announce(room);
  }

  private enter(socket: HubSocket, player: Player, room: Room): void {
    if (!this.current.has(socket)) socket.once('disconnect', () => this.leave(socket));
    this.leave(socket);
    clearTimeout(room.expiry);
    place(room, socket, player);
    this.current.set(socket, room);
    announce(room);
  }
}

function place({ members }: Room, socket: HubSocket, player: Player): void {
  const others = [...members].filter(([other]) => other !== socket);
  const name = uniqueName(
    player.name,
    others.map(([, other]) => other.name),
  );
  // Keeps the player's position if they are in the room already.
  members.set(socket, { ...player, name });
}

function announce({ code, members }: Room): void {
  const players = [...members.values()];
  for (const socket of members.keys()) socket.emit('room', { code, players });
}

function randomCode(): string {
  return Array.from(
    { length: ROOM_CODE_LENGTH },
    () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)],
  ).join('');
}
