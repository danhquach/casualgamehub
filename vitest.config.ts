import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{apps,packages,games}/*/src/**/*.test.{ts,tsx}', 'tools/**/*.test.js'],
    // The contract tests of games compute a lot, and CI can be several times slower than a laptop.
    testTimeout: 20_000,
  },
});
