import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const GROUPS = ['apps', 'packages', 'games'];
const REGISTRY = 'games/registry';
const GAME_SERVER = 'apps/server';
const GAME_SDK = 'packages/game-sdk';
const GAME_TESTKIT = 'packages/game-testkit';

const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;
const SERVER_ENTRY = /^(src\/)?server(\/|\.[cm]?[jt]sx?$|$)/;

/** Workspace root -> Map of package name -> package directory, e.g. '@hub/web' -> 'apps/web'. */
const workspaces = new Map();

function findRoot(file) {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    if (dir === dirname(dir)) return null;
  }
}

function packageDirs(root) {
  let dirs = workspaces.get(root);
  if (dirs) return dirs;
  dirs = new Map();
  for (const group of GROUPS) {
    if (!existsSync(join(root, group))) continue;
    for (const name of readdirSync(join(root, group))) {
      const manifest = join(root, group, name, 'package.json');
      if (!existsSync(manifest)) continue;
      dirs.set(JSON.parse(readFileSync(manifest, 'utf8')).name, `${group}/${name}`);
    }
  }
  workspaces.set(root, dirs);
  return dirs;
}

/** Splits an absolute path into its package and the path inside it; null outside the workspace. */
function locate(root, path) {
  const [group, name, ...rest] = relative(root, path).split(sep);
  if (!GROUPS.includes(group) || !name) return null;
  return { group, pkg: `${group}/${name}`, inner: rest.join('/') };
}

/** Finds what an import points at; null for third-party packages. */
function resolveImport(root, file, specifier) {
  if (specifier.startsWith('.')) return locate(root, resolve(dirname(file), specifier));
  const name = specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');
  const dir = packageDirs(root).get(name);
  return dir ? locate(root, join(root, dir, specifier.slice(name.length))) : null;
}

/** Returns the broken rule's message id, or null when the import is allowed. */
function check(from, to, isTest) {
  // Shared files are covered too, or client -> shared -> server would slip through.
  const reachesServer =
    to.group === 'games' && SERVER_ENTRY.test(to.inner) && !SERVER_ENTRY.test(from.inner);
  const serverOnly = reachesServer && !isTest && from.pkg !== GAME_SERVER ? 'serverOnly' : null;
  if (from.pkg === to.pkg) return serverOnly;
  if (from.pkg === REGISTRY) {
    return to.pkg === GAME_SDK || to.group === 'games' ? serverOnly : 'registryImports';
  }
  if (from.group === 'games') {
    return to.pkg === GAME_SDK || (isTest && to.pkg === GAME_TESTKIT) ? null : 'gameImports';
  }
  if (from.group === 'apps') {
    return to.group === 'games' && to.pkg !== REGISTRY ? 'appImports' : serverOnly;
  }
  return to.group === 'packages' ? null : 'packageImports';
}

/** The text of a string literal or a template without placeholders; otherwise null. */
function staticText(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
  return null;
}

/** Keeps games separate modules. See docs/ARCHITECTURE.md, section 3. */
export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      gameImports:
        "A game may import only packages/game-sdk (and packages/game-testkit in tests), not '{{to}}'.",
      appImports: "Apps reach games only through games/registry, not '{{to}}'.",
      serverOnly:
        "Only server code may import a game's server code; the client bundle must not contain it.",
      registryImports: "The registry may import only games and packages/game-sdk, not '{{to}}'.",
      packageImports: "Shared packages must not import games or apps, not '{{to}}'.",
      dynamic: 'Import by plain string, so module boundaries can be checked.',
    },
  },
  create(context) {
    const file = context.filename;
    const root = findRoot(file);
    const from = root && locate(root, file);
    if (!from) return {};
    const isTest = TEST_FILE.test(file);

    function visit(node, source) {
      const specifier = staticText(source);
      if (specifier === null) {
        context.report({ node, messageId: 'dynamic' });
        return;
      }
      const to = resolveImport(root, file, specifier);
      const messageId = to && check(from, to, isTest);
      if (messageId) context.report({ node, messageId, data: { to: to.pkg } });
    }

    return {
      ImportDeclaration: (node) => visit(node, node.source),
      ExportAllDeclaration: (node) => visit(node, node.source),
      ExportNamedDeclaration: (node) => node.source && visit(node, node.source),
      ImportExpression: (node) => visit(node, node.source),
      TSImportType: (node) => visit(node, node.source ?? node.argument?.literal),
      TSExternalModuleReference: (node) => visit(node, node.expression),
      "CallExpression[callee.name='require']": (node) => visit(node, node.arguments[0]),
      "MemberExpression[object.type='MetaProperty'][property.name='glob']": (node) =>
        context.report({ node, messageId: 'dynamic' }),
    };
  },
};
