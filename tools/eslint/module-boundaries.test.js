import { join } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, test } from 'vitest';

// Runs the repo's real ESLint config against a small stand-in workspace.
const workspace = join(import.meta.dirname, 'fixtures/workspace');
const eslint = new ESLint({
  cwd: workspace,
  overrideConfigFile: join(import.meta.dirname, '../../eslint.config.js'),
});

async function broken(file, code) {
  const [result] = await eslint.lintText(code, { filePath: join(workspace, file) });
  expect(result, `${file} was not linted`).toBeDefined();
  expect(result.messages.filter((message) => message.fatal)).toEqual([]);
  return result.messages
    .filter((message) => message.ruleId === 'hub/module-boundaries')
    .map((message) => message.messageId);
}

const client = 'games/alpha/src/client/index.tsx';
const server = 'games/alpha/src/server/index.ts';
const shared = 'games/alpha/src/view.ts';
const web = 'apps/web/src/main.tsx';

describe('rejects', () => {
  test.each([
    ['a game importing another game', server, "import '@hub/beta/server';", 'gameImports'],
    ['a game reaching another game by path', server, "import '../../../beta/src/x';", 'gameImports'],
    ['a game importing an app', client, "import '@hub/web';", 'gameImports'],
    ['a game importing the registry', client, "import '@hub/registry';", 'gameImports'],
    ['a game importing the protocol', server, "import '@hub/protocol';", 'gameImports'],
    ['a game using the testkit outside tests', server, "import '@hub/game-testkit';", 'gameImports'],
    ['a game test importing another game', 'games/alpha/src/a.test.ts', "import '@hub/beta';", 'gameImports'],
    ['an app importing a game', web, "import '@hub/alpha/client';", 'appImports'],
    ['an app reaching a game by path', web, "import '../../../games/alpha/src/view';", 'appImports'],
    ['client importing server by path', client, "import { x } from '../server';", 'serverOnly'],
    ['client importing a server file', client, "import { x } from '../server/deck';", 'serverOnly'],
    ['client importing server.ts', 'games/alpha/src/client.tsx', "import './server.js';", 'serverOnly'],
    ['client importing server by package name', client, "import '@hub/alpha/server';", 'serverOnly'],
    ['client importing server through a shared file', shared, "export * from './server';", 'serverOnly'],
    ['the web app importing the rules of games', web, "import '@hub/registry/server';", 'serverOnly'],
    ['the list of games importing their rules', 'games/registry/src/index.ts', "import '@hub/alpha/server';", 'serverOnly'],
    ['the list of games reaching the list of rules', 'games/registry/src/index.ts', "import './server';", 'serverOnly'],
    ['the registry importing an app', 'games/registry/src/index.ts', "import '@hub/server';", 'registryImports'],
    ['a package importing a game', 'packages/protocol/src/index.ts', "import '@hub/alpha';", 'packageImports'],
  ])('%s', async (_name, file, code, messageId) => {
    expect(await broken(file, code)).toEqual([messageId]);
  });

  test.each([
    ['import type', "import type { X } from '@hub/alpha';"],
    ['export from', "export { x } from '@hub/alpha';"],
    ['export all', "export * from '@hub/alpha';"],
    ['dynamic import', "await import('@hub/alpha');"],
    ['template import', 'await import(`@hub/alpha`);'],
    ['import() type', "export type X = import('@hub/alpha').X;"],
    ['import equals', "import x = require('@hub/alpha');"],
    ['require', "require('@hub/alpha');"],
  ])('every import form: %s', async (_name, code) => {
    expect(await broken('apps/web/src/lib.ts', code)).toEqual(['appImports']);
  });

  test.each([
    ['computed import', 'const x = "a"; await import(x);'],
    ['glob import', "import.meta.glob('../../../games/*/src/*');"],
  ])('an import that cannot be checked: %s', async (_name, code) => {
    expect(await broken(web, code)).toEqual(['dynamic']);
  });
});

describe('allows', () => {
  test.each([
    ['a game importing the SDK', server, "import '@hub/game-sdk';"],
    ['a game importing a third-party package', client, "import 'react';"],
    ['a game importing its own files', client, "import '../view'; import './Board';"],
    ['server code importing server code', server, "import './deck';"],
    ['a file whose name only starts with server', client, "import '../serverless';"],
    ['a game test using the testkit and server', 'games/alpha/src/a.test.ts', "import '@hub/game-testkit'; import './server';"],
    ['the registry importing games', 'games/registry/src/index.ts', "import '@hub/alpha/manifest'; import('@hub/beta/client');"],
    ['the list of rules importing games', 'games/registry/src/server.ts', "import '@hub/alpha/server';"],
    ['the server importing the rules of games', 'apps/server/src/main.ts', "import '@hub/registry/server';"],
    ['an app importing the registry', web, "import '@hub/registry'; import '@hub/protocol';"],
  ])('%s', async (_name, file, code) => {
    expect(await broken(file, code)).toEqual([]);
  });
});
