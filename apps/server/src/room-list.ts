import type { OpenRoom } from '@hub/protocol';
import type { HubSocket } from './sockets';

interface Watcher {
  gameId: string;
  /** The rooms this connection was sent last, as JSON. */
  sent: string;
}

/** Keeps everyone who looks at a game up to date about its open rooms. */
export class RoomList {
  private readonly watchers = new Map<HubSocket, Watcher>();
  /** Connections that already have a "disconnect" listener. */
  private readonly known = new WeakSet<HubSocket>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly roomsOf: (gameId: string) => OpenRoom[],
    /** Changes in this time are sent together, so busy rooms do not cause a flood. */
    private readonly waitMs = 1000,
  ) {}

  /** Sends the rooms of this game now and after every change, or nothing any more for null. */
  watch(socket: HubSocket, gameId: string | null): void {
    if (gameId === null) return void this.watchers.delete(socket);
    if (!this.known.has(socket)) {
      this.known.add(socket);
      socket.once('disconnect', () => this.watchers.delete(socket));
    }
    const rooms = this.roomsOf(gameId);
    this.watchers.set(socket, { gameId, sent: JSON.stringify(rooms) });
    socket.emit('openRooms', { gameId, rooms });
  }

  /** Call after every change of a room. */
  changed(): void {
    if (this.watchers.size === 0) return;
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.send();
    }, this.waitMs).unref();
  }

  private send(): void {
    const byGame = new Map<string, { rooms: OpenRoom[]; text: string }>();
    for (const [socket, watcher] of this.watchers) {
      const { gameId } = watcher;
      let latest = byGame.get(gameId);
      if (!latest) {
        const rooms = this.roomsOf(gameId);
        latest = { rooms, text: JSON.stringify(rooms) };
        byGame.set(gameId, latest);
      }
      if (watcher.sent === latest.text) continue;
      watcher.sent = latest.text;
      socket.emit('openRooms', { gameId, rooms: latest.rooms });
    }
  }
}
