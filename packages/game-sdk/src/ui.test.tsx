import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { TimeLeft, timeText, TurnSign, untilNextSecond } from './ui';

test('the time left', () => {
  expect([65_000, 60_000, 900, 0, -5000].map(timeText)).toEqual([
    '1:05',
    '1:00',
    '0:01',
    '0:00',
    '0:00',
  ]);
});

test('the time left changes right after each full second', () => {
  for (const left of [5300, 5000, 4999.5, 1, 0, -300, -1000]) {
    const wait = untilNextSecond(left);
    // Never in a hurry, also when the time is over.
    expect(wait).toBeGreaterThanOrEqual(20);
    expect(wait).toBeLessThanOrEqual(1020);
    if (left > 0) expect(timeText(left - wait)).not.toBe(timeText(left));
  }
});

test('counts from the clock of the server', () => {
  const html = renderToStaticMarkup(<TimeLeft endsAt={100_000} now={() => 70_000} />);
  expect(html).toContain('Time left: 0:30');
  const pause = <TimeLeft label="Next round in" endsAt={100_000} now={() => 70_000} />;
  expect(renderToStaticMarkup(pause)).toContain('Next round in: 0:30');
});

test('the sign stands out when the viewer has to act', () => {
  const sign = (act: boolean, endsAt: number | null) =>
    renderToStaticMarkup(
      <TurnSign icon="🦦" color="#ffffff" act={act} endsAt={endsAt} now={() => 0}>
        {'<b>Bob</b>'}
      </TurnSign>,
    );
  expect(sign(true, 5000)).toContain('class="turn-sign act"');
  expect(sign(true, 5000)).toContain('Time left: 0:05');
  // The picture is only for the eye, and names are text.
  expect(sign(false, null)).toMatch(/<span class="turn-sign-icon"[^>]* aria-hidden="true">🦦</);
  expect(sign(false, null)).toContain('<div aria-live="polite">&lt;b&gt;Bob&lt;/b&gt;</div>');
  expect(sign(false, null)).not.toMatch(/ act|timer/);
});
