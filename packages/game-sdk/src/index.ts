/** What the hub needs to list a game. The full module contract arrives with #13. */
export interface GameManifest {
  id: string;
  name: string;
  minPlayers: number;
  maxPlayers: number;
}
