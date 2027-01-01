import { randomInt, randomUUID } from 'node:crypto';
import { readConfig, typeOf, type BotMove } from '@hub/game-sdk';
import {
  MAX_OPEN_ROOMS,
  MAX_ROOM_PLAYERS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type Avatar,
  type ChosenGame,
  type ClientData,
  type OpenRoom,
  type Player,
} from '@hub/protocol';
import { widerNetwork } from './address';
import { HubError } from './hub-error';
import { Log } from './log';
import { Match, type Game } from './match';
import { hashPassword, isPassword, type PasswordHash } from './password';
import { botPlayer, freeAvatar, withAvatar } from './random-player';
import { RoomList } from './room-list';
import type { HubSocket } from './sockets';
import { uniqueName } from './unique-name';

/** Of a game, by hosts from one network. So nobody can fill the whole list. */
const MAX_LISTED_PER_NETWORK = 10;

interface Member {
  /** With a name and an animal that are unique in the room, so they can differ from the own ones. */
  player: Player;
  /** Played by the server. */
  bot: boolean;
  /** Until the next move of a bot. */
  thinking?: NodeJS.Timeout;
  /** Whether the bot starts to wait again when a person does something. */
  givesTime?: boolean;
  /** Null while the player is offline, and for a bot. */
  socket: HubSocket | null;
  /** Wants no seat in the next match. */
  watching: boolean;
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
  /** The animal of everyone who has been in the room, by player id. */
  visited: Map<string, Avatar>;
  /** Ids of players who may not come back. */
  kicked: Set<string>;
  /** What new players have to know. */
  password: PasswordHash | null;
  /** For the next match. */
  game: ChosenGame | null;
  /** The one being played, or the last one. */
  match: Match | null;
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
  private readonly list = new RoomList((gameId) => this.openRooms(gameId));

  constructor(
    private readonly holdMs = 10 * 60_000,
    private readonly hostAwayMs = 60_000,
    /** Places a room keeps for offline players from one network, so nobody can fill it by coming and going. */
    private readonly maxHeld = 8,
    private readonly games: readonly Game[] = [],
    private readonly log = new Log(),
  ) {}

  /** For the log: where the player of this connection is. */
  idsOf(socket: HubSocket): { room?: string; match?: string } {
    const room = [...this.byPlayer.values()].find(({ members }) =>
      [...members.values()].some((member) => member.socket === socket),
    );
    return { room: room?.code, match: room?.match?.id };
  }

  /** The connections of everyone who is in a room. */
  sockets(): Set<HubSocket> {
    const members = [...this.byCode.values()].flatMap((room) => [...room.members.values()]);
    return new Set(members.flatMap(({ socket }) => socket ?? []));
  }

  /** Only of rooms with someone online, and only who is online. */
  counts(): { rooms: number; players: number; matches: number } {
    const counts = { rooms: 0, players: 0, matches: 0 };
    for (const { members, match } of this.byCode.values()) {
      const online = [...members.values()].filter(({ socket }) => socket).length;
      if (online === 0) continue;
      counts.rooms++;
      counts.players += online;
      if (match?.running) counts.matches++;
    }
    return counts;
  }

  /** Keeps this connection up to date about the open rooms of a game, or of none. */
  watchRooms(socket: HubSocket, gameId: string | null): void {
    if (gameId !== null) this.gameOf(gameId);
    this.list.watch(socket, gameId);
  }

  create(
    socket: HubSocket,
    player: Player,
    chosen: ChosenGame | null = null,
    password: string | null = null,
  ): string {
    const game = chosen && this.checked(chosen);
    let code: string;
    do code = randomCode();
    while (this.byCode.has(code));
    const room: Room = {
      code,
      members: new Map(),
      hostId: player.playerId,
      offline: new Map(),
      visited: new Map(),
      kicked: new Set(),
      password: password === null ? null : hashPassword(password),
      game,
      match: null,
    };
    this.byCode.set(code, room);
    this.log.info('room created', { room: code });
    this.enter(socket, player, room);
    return code;
  }

  /** Also takes back the place of a player who was offline, which needs no password. */
  join(socket: HubSocket, player: Player, code: string, password?: string): void {
    const room = this.byCode.get(code);
    if (!room) throw new HubError('room_not_found');
    if (room.kicked.has(player.playerId)) throw new HubError('kicked');
    const member = room.members.get(player.playerId);
    if (member?.socket === socket) return;
    if (!member && isFull(room)) throw new HubError('room_full');
    if (!member && room.password) {
      if (password === undefined) throw new HubError('password_needed');
      if (!isPassword(password, room.password)) throw new HubError('wrong_password');
    }
    if (!member && room.members.size >= MAX_ROOM_PLAYERS) this.removeBot(room);
    this.enter(socket, player, room);
  }

  leave({ playerId }: Player): void {
    const room = this.byPlayer.get(playerId);
    if (!room) return;
    room.members.get(playerId)?.timers.forEach(clearTimeout);
    room.members.delete(playerId);
    room.offline.delete(playerId);
    this.byPlayer.delete(playerId);
    room.match?.setStatus(playerId, 'left');
    // Nobody can come back to it.
    if (![...room.members.values()].some(({ bot }) => !bot)) room.match?.stop();
    if (!room.match?.running) stopBots(room);
    this.makeRoom(room);
    this.expireIfDeserted(room);
    this.announce(room);
    this.sendViews(room);
  }

  /** Adds a bot that plays the chosen game. */
  addBot(host: Player): void {
    const room = this.roomOfHost(host);
    if (room.match?.running) throw new HubError('match_running');
    if (!room.game) throw new HubError('no_match');
    const { maxPlayers } = this.gameOf(room.game.id).manifest;
    if (room.members.size >= MAX_ROOM_PLAYERS || playing(room).length >= maxPlayers) {
      throw new HubError('player_count');
    }
    const others = [...room.members.values()].map(({ player }) => player);
    const bot = botPlayer(freeAvatar(new Set(others.map(({ avatar }) => avatar))));
    const name = uniqueName(bot.name, others.map((other) => other.name));
    const player = { ...bot, name };
    const member = { player, bot: true, socket: null, watching: false, timers: [] };
    room.members.set(player.playerId, member);
    this.byPlayer.set(player.playerId, room);
    this.announce(room);
  }

  /** Takes the newest bot out of the room, without telling anyone. */
  private removeBot(room: Room): void {
    const id = [...room.members].findLast(([, { bot }]) => bot)?.[0];
    if (id === undefined) return;
    clearTimeout(room.members.get(id)!.thinking);
    room.members.delete(id);
    this.byPlayer.delete(id);
  }

  /** Between matches, bots make room for people. */
  private makeRoom(room: Room): void {
    if (!room.game || room.match?.running) return;
    const { maxPlayers } = this.gameOf(room.game.id).manifest;
    const bots = [...room.members.values()].filter(({ bot }) => bot).length;
    const extra = Math.min(bots, playing(room).length - maxPlayers);
    for (let i = 0; i < extra; i++) this.removeBot(room);
  }

  /**
   * Removes a player for good. Only the host may, and not themselves. Also works on a player
   * who has just left, so leaving first is no way around it.
   */
  kick(host: Player, playerId: string): void {
    const room = this.roomOfHost(host);
    const member = room.members.get(playerId);
    if (member?.bot) {
      if (room.match?.running) throw new HubError('match_running');
      return this.leave(member.player);
    }
    if (playerId === host.playerId || !room.visited.has(playerId)) return;
    room.kicked.add(playerId);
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
    member.player = uniqueIn(room, player);
    if (member.player.name === name) return;
    room.match?.update(member.player);
    this.announce(room);
  }

  /** For players who join from now on. Null for none. */
  setPassword(host: Player, password: string | null): void {
    const room = this.roomOfHost(host);
    room.password = password === null ? null : hashPassword(password);
    this.announce(room);
  }

  /** Sets the game for the next match, or none. */
  chooseGame(host: Player, chosen: ChosenGame | null): void {
    const room = this.roomOfHost(host);
    if (room.match?.running) throw new HubError('match_running');
    room.game = chosen && this.checked(chosen);
    room.match = null;
    this.makeRoom(room);
    this.announce(room);
  }

  setWatching({ playerId }: Player, watching: boolean): void {
    const room = this.byPlayer.get(playerId);
    const member = room?.members.get(playerId);
    if (!room || !member || member.watching === watching) return;
    member.watching = watching;
    this.makeRoom(room);
    this.announce(room);
  }

  /** Starts the chosen game with the bots and everyone who is online and does not want to watch. */
  startMatch(host: Player): void {
    const room = this.roomOfHost(host);
    if (room.match?.running) throw new HubError('match_running');
    if (!room.game) throw new HubError('no_match');
    const game = this.gameOf(room.game.id);
    const players = playing(room);
    const { minPlayers, maxPlayers } = game.manifest;
    if (players.length < minPlayers || players.length > maxPlayers) {
      throw new HubError('player_count');
    }
    stopBots(room);
    room.match = new Match(
      game,
      room.game.config,
      players.map(({ player }) => player),
      () => {
        if (!room.match!.running) this.matchEnded(room);
        this.sendViews(room);
      },
      this.log.with({ room: room.code }),
    );
    this.announce(room);
    this.sendViews(room);
  }

  /** Carries out a player's move. */
  act({ playerId }: Player, action: ClientData<'action'>): void {
    const room = this.byPlayer.get(playerId);
    const match = room?.match;
    if (!room || match?.id !== action.matchId) throw new HubError('no_match');
    const { version, running } = match;
    // Looked up first, as a bot can lose its place when the match ends.
    const bot = room.members.get(playerId)?.bot;
    try {
      match.act(playerId, action);
    } finally {
      if (running && !match.running) this.matchEnded(room);
      if (match.version !== version) {
        if (!bot) this.giveTime(room);
        this.sendViews(room);
      }
    }
  }

  /** A person did something, so what bots do next waits if they gave time for that. */
  private giveTime(room: Room): void {
    stopBots(room, ({ givesTime }) => givesTime);
  }

  private matchEnded(room: Room): void {
    stopBots(room);
    // For people who came during the match.
    this.makeRoom(room);
    this.announce(room);
  }

  /** Sends everyone what they may see of the match, if there is one, and lets the bots think. */
  private sendViews(room: Room): void {
    const { match, members } = room;
    for (const { player, socket } of members.values()) {
      const view = socket && match?.viewFor(player.playerId);
      if (view) socket.emit('view', view);
    }
    if (!match?.running || !hasPeople(room)) return;
    for (const member of members.values()) {
      if (!member.bot || member.thinking) continue;
      const move = match.botMove(member.player.playerId, botsOf(room));
      if (move) this.think(room, match, member, move);
    }
  }

  private think(room: Room, match: Match, member: Member, move: BotMove<unknown>): void {
    member.givesTime = move.givesTime;
    member.thinking = startTimer(() => {
      member.thinking = undefined;
      // When someone comes back, it starts to think again.
      if (!hasPeople(room)) return;
      // What it sees may have changed while it was thinking.
      const next = match.botMove(member.player.playerId, botsOf(room));
      if (!next) return;
      // For something else, it takes the time that this needs.
      if (typeOf(next) !== typeOf(move)) this.think(room, match, member, next);
      else this.moveBot(room, match, member.player, next);
    }, move.waitMs);
  }

  private moveBot(room: Room, match: Match, player: Player, move: BotMove<unknown>): void {
    try {
      this.act(player, { matchId: match.id, actionId: randomUUID(), payload: move.action });
    } catch (error) {
      if (!(error instanceof HubError)) throw error;
      // The match has failed, and logged that.
      if (error.code === 'internal') return;
      this.log.error('bot refused', { room: room.code, match: match.id, code: error.code });
    }
  }

  private roomOfHost({ playerId }: Player): Room {
    const room = this.byPlayer.get(playerId);
    if (room?.hostId !== playerId) throw new HubError('not_host');
    return room;
  }

  private gameOf(id: string): Game {
    const game = this.games.find(({ manifest }) => manifest.id === id);
    if (!game) throw new HubError('invalid_message');
    return game;
  }

  private checked({ id, config: wanted }: ChosenGame): ChosenGame {
    const config = readConfig(this.gameOf(id).manifest, wanted);
    if (!config) throw new HubError('invalid_message');
    return { id, config };
  }

  /** With someone online and a free place. First the ones that wait for players, the newest first. */
  private openRooms(gameId: string): OpenRoom[] {
    const open: OpenRoom[] = [];
    const perNetwork = new Map<string, number>();
    for (const room of [...this.byCode.values()].reverse()) {
      const { code, hostId, members, game, match } = room;
      if (game?.id !== gameId || isFull(room)) continue;
      const online = [...members.values()].flatMap(({ socket }) => socket ?? []);
      if (online.length === 0) continue;
      const network = widerNetwork((members.get(hostId)!.socket ?? online[0]!).data.address);
      const listed = (perNetwork.get(network) ?? 0) + 1;
      perNetwork.set(network, listed);
      if (listed > MAX_LISTED_PER_NETWORK) continue;
      const host = members.get(hostId)!.player.name;
      open.push({
        code,
        host,
        players: online.length,
        playing: match?.running ?? false,
        locked: room.password !== null,
      });
    }
    open.sort((a, b) => Number(a.playing) - Number(b.playing));
    return open.slice(0, MAX_OPEN_ROOMS);
  }

  private announce(room: Room): void {
    sendRoom(room);
    this.list.changed();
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
    const entering = member?.player ?? uniqueIn(room, player);
    // Setting an existing key keeps the player's position.
    room.members.set(playerId, {
      player: entering,
      bot: false,
      socket,
      watching: member?.watching ?? false,
      timers: [],
    });
    room.visited.set(playerId, entering.avatar);
    this.byPlayer.set(playerId, room);
    room.match?.setStatus(playerId, 'online');
    this.makeRoom(room);
    this.announce(room);
    this.sendViews(room);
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
        if (room.hostId === player.playerId) this.announce(room);
      }, this.hostAwayMs),
      startTimer(() => this.leave(player), this.holdMs),
    ];
    room.match?.setStatus(player.playerId, 'offline');
    this.expireIfDeserted(room);
    this.announce(room);
    this.sendViews(room);

    const network = widerNetwork(socket.data.address);
    room.offline.set(player.playerId, network);
    const same = [...room.offline].filter(([, other]) => other === network);
    if (same.length > this.maxHeld) this.leave(room.members.get(same[0]![0])!.player);
  }

  private expireIfDeserted(room: Room): void {
    if (hasPeople(room)) return;
    // By then only bots are left in it: everyone went offline before this started.
    room.expiry ??= startTimer(() => {
      room.match?.stop();
      stopBots(room);
      for (const playerId of room.members.keys()) this.byPlayer.delete(playerId);
      this.byCode.delete(room.code);
      this.log.info('room deleted', { room: room.code });
    }, this.holdMs);
  }
}

/** Does not keep the process running. */
function startTimer(callback: () => void, ms: number): NodeJS.Timeout {
  return setTimeout(callback, ms).unref();
}

/** Whether someone is online who is not a bot. */
function hasPeople({ members }: Room): boolean {
  return [...members.values()].some(({ socket }) => socket);
}

/** Makes bots forget what they were about to do. */
function stopBots({ members }: Room, which: (bot: Member) => boolean | undefined = () => true) {
  for (const member of members.values()) {
    if (!which(member)) continue;
    clearTimeout(member.thinking);
    member.thinking = undefined;
  }
}

function botsOf({ members }: Room): Set<string> {
  return new Set([...members].filter(([, { bot }]) => bot).map(([id]) => id));
}

/** Everyone who gets a seat in the next match. */
function playing({ members }: Room): Member[] {
  return [...members.values()].filter(({ bot, socket, watching }) => (bot || socket) && !watching);
}

/** Whether nobody can join. Between matches, a bot would make room. */
function isFull({ members, match }: Room): boolean {
  if (members.size < MAX_ROOM_PLAYERS) return false;
  return match?.running || ![...members.values()].some(({ bot }) => bot);
}

/** With a name and an animal that nobody else in the room has. Keeps the animal from last time. */
function uniqueIn({ members, visited }: Room, player: Player): Player {
  const others = [...members.values()]
    .map((member) => member.player)
    .filter(({ playerId }) => playerId !== player.playerId);
  const taken = new Set(others.map(({ avatar }) => avatar));
  const wanted = visited.get(player.playerId) ?? player.avatar;
  const unique = withAvatar(player, taken.has(wanted) ? freeAvatar(taken) : wanted);
  return { ...unique, name: uniqueName(unique.name, others.map(({ name }) => name)) };
}

/** If the host left or is away, makes the longest-present online player host. */
function chooseHost(room: Room): void {
  const host = room.members.get(room.hostId);
  if (host && !host.away) return;
  // With nobody online, the next player to come online is chosen then.
  const next = [...room.members.values()].find((member) => member.socket);
  if (next) room.hostId = next.player.playerId;
}

/** Sends the room to everyone in it. */
function sendRoom(room: Room): void {
  chooseHost(room);
  const { code, hostId, members, game } = room;
  const locked = room.password !== null;
  const match = room.match?.info() ?? null;
  const all = [...members.values()];
  const players = all.map(({ player, bot, socket, watching }) => ({
    ...player,
    online: bot || socket !== null,
    watching,
    bot,
  }));
  for (const { socket } of all) {
    socket?.emit('room', { code, hostId, locked, players, game, match });
  }
}

function randomCode(): string {
  return Array.from(
    { length: ROOM_CODE_LENGTH },
    () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)],
  ).join('');
}
