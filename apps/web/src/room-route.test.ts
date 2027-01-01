import { expect, test } from 'vitest';
import { gameFromHash, roomFromHash } from './room-route';

test.each([
  ['#/r/BCDFGH', 'BCDFGH'],
  ['#/r/bcdfgh', 'BCDFGH'],
  // Not a code, but clearly meant as one: the room page then says it does not exist.
  ['#/r/nope', 'NOPE'],
  ['#/r/%3Cb%3E%', '%3CB%3E%'],
  ['', null],
  ['#/', null],
  ['#/r/', null],
  ['#/r/BCDFGH/more', null],
  ['#/x/BCDFGH', null],
])('the hash %j gives %j', (hash, code) => {
  expect(roomFromHash(hash)).toBe(code);
});

test.each([
  ['#/g/sea-battle', 'sea-battle'],
  ['#/g/%3Cb%3E', '%3Cb%3E'],
  ['', null],
  ['#/g/', null],
  ['#/g/poker/more', null],
  ['#/r/BCDFGH', null],
])('the hash %j is of the game %j', (hash, id) => {
  expect(gameFromHash(hash)).toBe(id);
});
