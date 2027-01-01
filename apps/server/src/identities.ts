import { randomBytes } from 'node:crypto';
import type { ClientReply, Player } from '@hub/protocol';
import { HubError } from './hub-error';
import { randomPlayer } from './random-player';
import type { HubSocket } from './sockets';

interface Identity {
  token: string;
  player: Player;
  /** The connection that is this player now, or null while they are offline. */
  socket: HubSocket | null;
}

/** Everyone the server knows. Kept in memory, so a restart gives everyone a new identity. */
export class Identities {
  private readonly byToken = new Map<string, Identity>();
  /** By connection, not socket: a client can leave and rejoin on the same connection. */
  private readonly tokenOf = new WeakMap<HubSocket['conn'], string>();
  /** Longest offline first. */
  private readonly offline = new Set<Identity>();

  /** Past `maxOffline`, the player who has been offline longest is forgotten, so memory stays bounded. */
  constructor(private readonly maxOffline = 10_000) {}

  /** Makes the connection the player with this token, or a new player if there is none. */
  hello(socket: HubSocket, token: string | null): ClientReply<'hello'> {
    // A connection stays the same player, so repeating hello cannot create more of them.
    const known = this.tokenOf.get(socket.conn) ?? token ?? '';
    const identity = this.byToken.get(known) ?? this.create();
    this.tokenOf.set(socket.conn, identity.token);

    const previous = identity.socket;
    if (previous !== socket) {
      identity.socket = socket;
      this.offline.delete(identity);
      socket.once('disconnect', () => this.release(identity, socket));
      previous?.emit('replaced', {});
      previous?.disconnect(true);
    }
    return { token: identity.token, me: identity.player };
  }

  /** The player this connection is. Throws `no_player` before hello. */
  playerOf(socket: HubSocket): Player {
    return this.identityOf(socket).player;
  }

  /** Gives the player with the new name. */
  rename(socket: HubSocket, name: string): Player {
    const identity = this.identityOf(socket);
    // The same name is still a random one, if it was.
    if (name !== identity.player.name) identity.player = { ...identity.player, name };
    return identity.player;
  }

  private identityOf(socket: HubSocket): Identity {
    const identity = this.byToken.get(this.tokenOf.get(socket.conn) ?? '');
    if (identity?.socket !== socket) throw new HubError('no_player');
    return identity;
  }

  private create(): Identity {
    const token = randomBytes(16).toString('base64url');
    const identity = { token, player: randomPlayer(), socket: null };
    this.byToken.set(token, identity);
    return identity;
  }

  private release(identity: Identity, socket: HubSocket): void {
    // A replaced connection closing does not take the player offline.
    if (identity.socket !== socket) return;
    identity.socket = null;
    this.offline.add(identity);
    if (this.offline.size > this.maxOffline) {
      const [oldest] = this.offline;
      this.offline.delete(oldest!);
      this.byToken.delete(oldest!.token);
    }
  }
}
