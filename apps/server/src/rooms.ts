import { randomInt } from 'node:crypto';
import {
  MAX_ROOM_PLAYERS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type Player,
} from '@hub/protocol';
import { widerNetwork } from './address';
import { HubError } from './hub-error';
import type { HubSocket } from './sockets';
import { uniqueName } from './unique-name';

interface Member {
  /** With a name that is unique in the room, so it can differ from the player's own. */
  player: Player;
  /** Null while the player is offline. */
  socket: HubSocket | null;
  /** Offline for so long that someone else should be host. */
  away?: boolean;
  /** For `away` and for giving up the player's place. Run only while they are offline. */
  timers: NodeJS.Timeout[];
}

interface Room {
  code: string;
  /** By player id, longest in the room first. */
  members: Map<string, Member>;
  hostId: string;
  /** The networks offline players were on. By player id, longest offline first. */
  offline: Map<string, string>;
  /** Ids of everyone who has been in the room. */
  visited: Set<string>;
  /** Ids of players who may not come back. */
  kicked: Set<string>;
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

  constructor(
    private readonly holdMs = 10 * 60_000,
    private readonly hostAwayMs = 60_000,
    /** Places a room keeps for offline players from one network, so nobody can fill it by coming and going. */
    private readonly maxHeld = 8,
  ) {}

  create(socket: HubSocket, player: Player): string {
    let code: string;
    do code = randomCode();
    while (this.byCode.has(code));
    const room: Room = {
      code,
      members: new Map(),
      hostId: player.playerId,
      offline: new Map(),
      visited: new Set(),
      kicked: new Set(),
    };
    this.byCode.set(code, room);
    this.enter(socket, player, room);
    return code;
  }

  /** Also takes back the place of a player who was offline. */
  join(socket: HubSocket, player: Player, code: string): void {
    const room = this.byCode.get(code);
    if (!room) throw new HubError('room_not_found');
    if (room.kicked.has(player.playerId)) throw new HubError('kicked');
    const member = room.members.get(player.playerId);
    if (member?.socket === socket) return;
    if (!member && room.members.size >= MAX_ROOM_PLAYERS) throw new HubError('room_full');
    this.enter(socket, player, room);
  }

  leave({ playerId }: Player): void {
    const room = this.byPlayer.get(playerId);
    if (!room) return;
    room.members.get(playerId)?.timers.forEach(clearTimeout);
    room.members.delete(playerId);
    room.offline.delete(playerId);
    this.byPlayer.delete(playerId);
    this.expireIfDeserted(room);
    announce(room);
  }

  /**
   * Removes a player for good. Only the host may, and not themselves. Also works on a player
   * who has just left, so leaving first is no way around it.
   */
  kick(host: Player, playerId: string): void {
    const room = this.byPlayer.get(host.playerId);
    if (room?.hostId !== host.playerId) throw new HubError('not_host');
    if (playerId === host.playerId || !room.visited.has(playerId)) return;
    room.kicked.add(playerId);
    const member = room.members.get(playerId);
    if (!member) return;
    member.socket?.emit('kicked', { code: room.code });
    this.leave(member.player);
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
    member?.timers.forEach(clearTimeout);
    room.offline.delete(playerId);
    // Setting an existing key keeps the player's position.
    room.members.set(playerId, {
      player: member?.player ?? withUniqueName(room, player),
      socket,
      timers: [],
    });
    room.visited.add(playerId);
    this.byPlayer.set(playerId, room);
    announce(room);
  }

  private disconnected(socket: HubSocket, player: Player): void {
    const room = this.byPlayer.get(player.playerId);
    const member = room?.members.get(player.playerId);
    // Not if the player left, or is back on a newer connection.
    if (!room || member?.socket !== socket) return;
    member.socket = null;
    member.timers = [
      startTimer(() => {
        member.away = true;
        if (room.hostId === player.playerId) announce(room);
      }, this.hostAwayMs),
      startTimer(() => this.leave(player), this.holdMs),
    ];
    this.expireIfDeserted(room);
    announce(room);

    const network = widerNetwork(socket.data.address);
    room.offline.set(player.playerId, network);
    const same = [...room.offline].filter(([, other]) => other === network);
    if (same.length > this.maxHeld) this.leave(room.members.get(same[0]![0])!.player);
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

/** If the host left or is away, makes the longest-present online player host. */
function chooseHost(room: Room): void {
  const host = room.members.get(room.hostId);
  if (host && !host.away) return;
  // With nobody online, the next player to come online is chosen then.
  const next = [...room.members.values()].find((member) => member.socket);
  if (next) room.hostId = next.player.playerId;
}

/** Sends the room to everyone in it. Call after every change. */
function announce(room: Room): void {
  chooseHost(room);
  const { code, hostId, members } = room;
  const all = [...members.values()];
  const players = all.map(({ player, socket }) => ({ ...player, online: socket !== null }));
  for (const { socket } of all) socket?.emit('room', { code, hostId, players });
}

function randomCode(): string {
  return Array.from(
    { length: ROOM_CODE_LENGTH },
    () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)],
  ).join('');
}
