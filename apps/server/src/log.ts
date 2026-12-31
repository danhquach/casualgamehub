export type Fields = Readonly<Record<string, unknown>>;

/**
 * Writes one line of JSON for each event, and counts the errors. Never give it a token, or a secret
 * of a match that still runs.
 */
export class Log {
  private readonly errors: Map<string, number>;

  constructor(
    private readonly write: (line: string) => void = console.log,
    /** What every line has, such as the room. */
    private readonly fields: Fields = {},
    /** Shared with the logs from `with`. */
    parent?: Log,
  ) {
    this.errors = parent?.errors ?? new Map<string, number>();
  }

  /** The same log, with more fields in every line. */
  with(fields: Fields): Log {
    return new Log(this.write, { ...this.fields, ...fields }, this);
  }

  info(event: string, fields?: Fields): void {
    this.line('info', event, fields);
  }

  error(event: string, fields?: Fields): void {
    this.errors.set(event, (this.errors.get(event) ?? 0) + 1);
    this.line('error', event, fields);
  }

  /** How many errors there were since the start, by event. */
  errorCounts(): Record<string, number> {
    return Object.fromEntries(this.errors);
  }

  private line(level: string, event: string, fields?: Fields): void {
    const line = { time: new Date().toISOString(), level, event, ...this.fields, ...fields };
    this.write(plainText(jsonOf(line)));
  }
}

function jsonOf(line: Fields): string {
  // JSON has nothing for an error. The stack begins with the message.
  const text = (value: unknown) => {
    try {
      return String((value instanceof Error && value.stack) || value);
    } catch {
      return '(cannot be shown)';
    }
  };
  try {
    return JSON.stringify(line, (_, value: unknown) =>
      value instanceof Error ? text(value) : value,
    );
  } catch {
    // A game can throw anything, also what does not fit into JSON.
    const entries = Object.entries(line).map(([key, value]) => [key, text(value)]);
    return JSON.stringify(Object.fromEntries(entries));
  }
}

/** Still the same JSON, but without characters that can be invisible or reorder text. */
function plainText(json: string): string {
  return json.replace(
    /[^ -~]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/** Replaces what looks like a session token, also after an escaped character of a URL or of JSON. */
export function withoutTokens(text: string): string {
  return text.replace(/(?<=^|[^\w-]|%[0-9a-f]{2}|\\[nrt]|\\u[0-9a-f]{4})[\w-]{22}(?![\w-])/gi, '[token]');
}
