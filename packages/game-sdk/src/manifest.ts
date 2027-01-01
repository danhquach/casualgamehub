/** One thing the host can set before a match, as a choice from a list. */
export interface Setting {
  label: string;
  options: readonly { value: string | number; label: string }[];
  /** The value of one of the options. */
  default: string | number;
}

/** What the hub needs to list a game and set it up. Used by both the server and the client. */
export interface GameManifest {
  /** Lower-case letters, digits and dashes. */
  id: string;
  name: string;
  minPlayers: number;
  maxPlayers: number;
  /** By key. The hub makes the form for them and checks what the host sends. */
  settings: Readonly<Record<string, Setting>>;
  /** What players should know about the bots of this game. Shown in a room that has some. */
  botNote?: string;
}

/** The chosen value of every setting. */
export type GameConfig = Readonly<Record<string, string | number>>;

/** The exact config type of a manifest written with `as const satisfies GameManifest`. */
export type ConfigOf<M extends GameManifest> = {
  readonly [K in keyof M['settings']]: M['settings'][K]['options'][number]['value'];
};

export function defaultConfig({ settings }: GameManifest): GameConfig {
  return Object.fromEntries(Object.entries(settings).map(([key, { default: value }]) => [key, value]));
}

/** Gives the config, or null unless every setting, and nothing else, has one of its options. */
export function readConfig({ settings }: GameManifest, input: unknown): GameConfig | null {
  if (typeof input !== 'object' || input === null) return null;
  const given = new Map<string, unknown>(Object.entries(input));
  const config: [string, string | number][] = [];
  for (const [key, { options }] of Object.entries(settings)) {
    const option = options.find(({ value }) => value === given.get(key));
    if (!option) return null;
    config.push([key, option.value]);
  }
  return given.size === config.length ? Object.fromEntries(config) : null;
}
