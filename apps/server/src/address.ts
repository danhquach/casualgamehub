import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';

/**
 * The network a request comes from, for limits. With `header`, reads the address the hosting
 * proxy puts there; only set it behind a proxy that replaces what the client sent.
 */
export function addressOf(request: IncomingMessage, header?: string): string {
  const forwarded = header && request.headers[header];
  // A request without the header did not come through the proxy.
  const address =
    typeof forwarded === 'string' && isIP(forwarded) ? forwarded : request.socket.remoteAddress;
  return network(address ?? '');
}

/** For IPv6, the /48 that a network from `addressOf` is in: a single customer can get all of it. */
export function widerNetwork(network: string): string {
  return network.split(':').slice(0, 3).join(':');
}

/** An IPv4 address, or the first half of an IPv6 one (/64): a home network has at least all of the rest. */
function network(address: string): string {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (v4 || isIP(address) !== 6) return v4 ?? address;
  // The URL parser writes every address in one way. It does not know zones, such as "%eth0".
  const [start = '', end = ''] = new URL(`http://[${address.split('%')[0]}]`).hostname
    .slice(1, -1)
    .split('::');
  const left = start.split(':').filter(Boolean);
  const right = end.split(':').filter(Boolean);
  const zeros = Array<string>(8 - left.length - right.length).fill('0');
  return [...left, ...zeros, ...right].slice(0, 4).join(':');
}
