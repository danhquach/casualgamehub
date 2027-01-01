import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { App } from './App';

test('renders the hub title', () => {
  expect(renderToStaticMarkup(<App />)).toMatch(/<h1><img [^>]*alt=""[^>]*>Casual Game Hub<\/h1>/);
});
