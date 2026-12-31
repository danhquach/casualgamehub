import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import moduleBoundaries from './tools/eslint/module-boundaries.js';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**', '**/test-results/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    plugins: { hub: { rules: { 'module-boundaries': moduleBoundaries } } },
    rules: { 'hub/module-boundaries': 'error' },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
  },
);
