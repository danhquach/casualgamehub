import {
  clientMessages,
  SOCKET_PATH,
  type ClientToServerEvents,
  type Player,
  type ServerToClientEvents,
} from '@hub/protocol';
import { io, type Socket } from 'socket.io-client';
import { claimPlayer, ownsPlayer } from './active-tab';
import { loadToken, saveToken } from './token';

export type HubState =
  | { status: 'connecting' | 'offline' }
  /** This player is now in another tab. */
  | { status: 'replaced' }
  | { status: 'online'; me: Player };

export interface Hub {
  /** Takes the player back from another tab. */
  reconnect(): void;
  close(): void;
}

export function connectToHub(onChange: (state: HubState) => void): Hub {
  claimPlayer();
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
    path: SOCKET_PATH,
    transports: ['websocket'],
  });

  function stop() {
    // Without this, a lost connection would reconnect and take the player back.
    socket.disconnect();
    onChange({ status: 'replaced' });
  }

  async function sayHello() {
    if (!ownsPlayer()) return stop();
    const ack = await socket.timeout(10_000).emitWithAck('hello', { token: loadToken() });
    if (!ack.ok) throw new Error(ack.error.code);
    const { token, me } = clientMessages.hello.reply.parse(ack.data);
    // A newer tab opened meanwhile. Its token must not be overwritten.
    if (!ownsPlayer()) return stop();
    saveToken(token);
    onChange({ status: 'online', me });
  }

  socket.on('connect', () => {
    sayHello().catch(() => {
      if (!socket.connected) return;
      console.warn('The server did not accept this player, trying again');
      // Socket.IO reconnects by itself after this.
      socket.io.engine.close();
    });
  });
  socket.on('connect_error', () => onChange({ status: 'offline' }));
  socket.on('disconnect', () => onChange({ status: 'offline' }));
  socket.on('replaced', stop);

  return {
    reconnect() {
      claimPlayer();
      onChange({ status: 'connecting' });
      socket.connect();
    },
    close() {
      socket.off();
      socket.disconnect();
    },
  };
}
