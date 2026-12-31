import { z } from 'zod';

/**
 * Every message a client can send: `data` is what it sends, `reply` is what a
 * successful acknowledgement carries. Use `z.strictObject`, so unknown keys are rejected.
 */
export const clientMessages = {
  ping: { data: z.strictObject({}), reply: z.strictObject({}) },
} satisfies Record<string, { data: z.ZodType; reply: z.ZodType }>;

export const errorSchema = z.strictObject({
  code: z.enum(['unknown_message', 'invalid_message', 'rate_limited', 'internal']),
  /** Fixed text for developers. Never contains anything the client sent. */
  message: z.string(),
});

/** Every message the server can send that is not an acknowledgement. */
export const serverMessages = {
  /** Sent instead of an acknowledgement when a rejected message did not ask for one. */
  rejected: errorSchema,
} satisfies Record<string, z.ZodType>;

export type ProtocolError = z.infer<typeof errorSchema>;
export type ErrorCode = ProtocolError['code'];

export type ClientMessage = keyof typeof clientMessages;
export type ClientData<M extends ClientMessage> = z.infer<(typeof clientMessages)[M]['data']>;
export type ClientReply<M extends ClientMessage> = z.infer<(typeof clientMessages)[M]['reply']>;
export type Ack<M extends ClientMessage> =
  | { ok: true; data: ClientReply<M> }
  | { ok: false; error: ProtocolError };

/** Event maps for typing Socket.IO on both sides. */
export type ClientToServerEvents = {
  [M in ClientMessage]: (data: ClientData<M>, ack: (result: Ack<M>) => void) => void;
};
export type ServerToClientEvents = {
  [M in keyof typeof serverMessages]: (data: z.infer<(typeof serverMessages)[M]>) => void;
};

export function isClientMessage(name: unknown): name is ClientMessage {
  // hasOwn, so names like "constructor" are not found on the prototype.
  return typeof name === 'string' && Object.hasOwn(clientMessages, name);
}
