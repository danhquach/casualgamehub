import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { TimeLeft, timeText } from './ui';

test('the time left', () => {
  expect([65_000, 60_000, 900, 0, -5000].map(timeText)).toEqual([
    '1:05',
    '1:00',
    '0:01',
    '0:00',
    '0:00',
  ]);
});

test('counts from the clock of the server', () => {
  const html = renderToStaticMarkup(<TimeLeft endsAt={100_000} now={() => 70_000} />);
  expect(html).toContain('Time left: 0:30');
  const pause = <TimeLeft label="Next round in" endsAt={100_000} now={() => 70_000} />;
  expect(renderToStaticMarkup(pause)).toContain('Next round in: 0:30');
});
