// Proves each patch still does something: a patch can apply cleanly and be dead code.
// UPSTREAM is the patched upstream checkout, already compiled to out/.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const Module = require('module');

// Just enough of the `vscode` module: anything not listed is an inert stand-in.
const inert = () => new Proxy(function () {}, {
  get: (target, name) => (name === 'prototype' ? target.prototype : name === Symbol.toPrimitive ? () => '' : inert()),
  apply: () => inert(),
  construct: () => inert(),
});
const vscode = {
  TreeItem: class { constructor(label, state) { this.label = label; this.collapsibleState = state; } },
  ThemeIcon: class { static Folder = {}; constructor(id) { this.id = id; } },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  commands: { registerCommand: (id, run) => { vscode.registered[id] = run; } },
  window: { createTerminal: (options) => { vscode.terminals.push(options); return { show() {} }; } },
  registered: {},
  terminals: [],
};
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request !== 'vscode') return load.call(this, request, ...rest);
  return new Proxy(vscode, { get: (target, name) => (name in target ? target[name] : inert()) });
};

const { GitTreeCompareProvider } = require(path.resolve(process.env.UPSTREAM, 'out/treeProvider'));
const proto = GitTreeCompareProvider.prototype;

const comparison = { repoRoot: '/x/lab', baseRef: 'origin/main', treeRoot: '/x/lab', filesOutsideTreeRoot: new Map() };
const provider = (roots) => Object.assign(Object.create(proto), {
  multiRepositoryView: true,
  asAbsolutePath: (p) => p,
  parentMap: new Map(),
  elementMap: new Map(),
  updateViewState() {},
  getRepositoryRoots: () => roots,
  displayedRoot: (root) => path.normalize(root),
  loadComparison: async () => comparison,
  hasFiles: () => true,
  getFileSystemEntries: () => [],
  getExistingComparison: () => undefined,
});

test('repositories are sorted by folder name', async () => {
  const rows = await provider(['/x/lab-b', '/x/lab', '/x/lab-a']).getChildren();
  assert.deepStrictEqual(rows.map((row) => row.label), ['lab', 'lab-a', 'lab-b']);
});

test('a repository row is highlighted over its whole name', async () => {
  const p = provider(['/x/lab', '/x/lab-a']);
  const [row] = await p.getChildren();
  assert.deepStrictEqual(p.getTreeItem(row).label, { label: 'lab', highlights: [[0, 3]] });
});

test('a single repository still gets a named row', async () => {
  const rows = await provider(['/x/lab']).getChildren();
  assert.deepStrictEqual(rows.map((row) => row.label), ['lab']);
});

test('files sit directly under the repository, with no base ref row', async () => {
  const file = { label: 'main.tf' };
  const p = provider(['/x/lab']);
  p.getFileSystemEntries = () => [Object.assign(Object.create({}), file, { repositoryRoot: '/x/lab', dstAbsPath: '/x/lab/main.tf' })];
  const [row] = await p.getChildren();
  const children = await p.getChildren(row);
  assert.deepStrictEqual(children.map((child) => child.label), ['main.tf']);
});

test('every repository starts loading when the list is built', async () => {
  const p = provider(['/x/lab-a', '/x/lab']);
  const asked = [];
  // Never resolves: listing must not wait for any load.
  p.loadComparison = (root) => { asked.push(root); return new Promise(() => {}); };
  await p.getChildren();
  assert.deepStrictEqual(asked, ['/x/lab', '/x/lab-a'].map((root) => path.normalize(root)));
});

test('the update command runs the updater shipped with the extension', () => {
  const { registerUpdateCommand } = require(path.resolve(process.env.UPSTREAM, 'out/ra/checkForUpdates'));
  registerUpdateCommand({ subscriptions: [], asAbsolutePath: (file) => path.join('ext', file) });
  vscode.registered['gitTreeCompare.checkForUpdates']();
  assert.strictEqual(vscode.terminals[0].shellPath, 'pwsh.exe'); // bare `pwsh` fails to launch
  assert.strictEqual(vscode.terminals[0].shellArgs.at(-1), path.join('ext', 'update.ps1'));
});
