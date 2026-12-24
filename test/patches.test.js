// Proves each patch still does something: a patch can apply cleanly and be dead code.
// UPSTREAM is the patched upstream checkout, already compiled to out/.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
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
  commands: {
    registerCommand: (id, run) => { vscode.registered[id] = run; },
    executeCommand: async (id, arg) => { vscode.executed.push([id, arg]); },
  },
  window: {
    createOutputChannel: (name) => ({ appendLine: (line) => vscode.lines.push([name, line]), show: () => vscode.shown.push(name) }),
    withProgress: async (options, task) => task(),
    showInformationMessage: async (text) => { vscode.messages.push(text); },
    showErrorMessage: async (text) => { vscode.messages.push(text); },
  },
  Uri: { file: (fsPath) => ({ fsPath }) },
  registered: {},
  messages: [],
  lines: [],
  shown: [],
  executed: [],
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

test('updating installs a newer release only when its checksum matches', async (t) => {
  const { registerUpdateCommand } = require(path.resolve(process.env.UPSTREAM, 'out/ra/checkForUpdates'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'build-info.json'), JSON.stringify({ release: '1.9.0-abc' }));
  const vsix = Buffer.from('package');
  let tag = '1.9.0-abc';
  let state = 'active';
  let tags = [];
  let sum = crypto.createHash('sha256').update(vsix).digest('hex');
  t.mock.method(global, 'fetch', async (url) => ({
    ok: true,
    json: async () => (url.includes('/tags') ? tags : url.includes('/runs') ? { workflow_runs: [] } : url.includes('/workflows/') ? { state } : {
      tag_name: tag,
      assets: [{ name: 'SHA256SUMS', browser_download_url: 'sums' }, { name: 'x.vsix', browser_download_url: 'vsix' }],
    }),
    text: async () => `${sum}  ./x.vsix\n`,
    arrayBuffer: async () => vsix,
  }));
  registerUpdateCommand({ subscriptions: [], asAbsolutePath: (file) => path.join(dir, file) });
  const run = async () => {
    vscode.executed.length = 0;
    await vscode.registered['gitTreeCompare.checkForUpdates']();
    return vscode.executed.map(([id]) => id);
  };

  assert.deepStrictEqual(await run(), [], 'same release');
  assert.strictEqual(vscode.messages.at(-1), 'git-tree-compare-ra is up to date (1.9.0-abc).');
  state = 'disabled_inactivity';
  tags = [{ name: '1.9.0' }, { name: '1.10.0' }, { name: '1.10.1' }, { name: 'nightly' }];
  await run();
  assert.match(vscode.messages.at(-1), /switched off.*Upstream 1\.10\.1 is not released/);
  state = 'active';
  tags = [];
  tag = '1.9.0-def';
  assert.deepStrictEqual(await run(), ['workbench.extensions.installExtension']);
  sum = '0'.repeat(64);
  assert.deepStrictEqual(await run(), [], 'bad checksum');
  assert.match(vscode.messages.at(-1), /Checksum mismatch/);
  const [channel, line] = vscode.lines.at(-1);
  assert.strictEqual(channel, 'git-tree-compare-ra');
  assert.match(line, /failed: Checksum mismatch/);
  assert.strictEqual(vscode.shown.at(-1), 'git-tree-compare-ra');
});
