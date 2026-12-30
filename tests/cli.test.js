'use strict';
// Regression tests for the C programs.  Run: node --test tests/cli.test.js
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { seeded, shortest } = require('./helpers');

const SRC = process.env.SRC_DIR || path.join(__dirname, '..');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'drone-'));
const STRICT = ['-std=c11', '-g', '-Wall', '-Wextra', '-Wpedantic', '-Werror'];
const SANITIZE = ['-fsanitize=address,undefined', '-fno-sanitize-recover=all'];

// MinGW on Windows usually has no sanitizer libraries, so probe first.
const probe = path.join(OUT, 'probe.c');
fs.writeFileSync(probe, 'int main(void){return 0;}\n');
const sanitizers =
  spawnSync('gcc', [...SANITIZE, probe, '-o', path.join(OUT, 'probe.exe')]).status === 0;
console.log(`# sanitizers: ${sanitizers ? 'ON' : 'NOT AVAILABLE (strict warnings only)'}`);

function build(name) {
  const exe = path.join(OUT, `${name}.exe`);
  const result = spawnSync('gcc', [...STRICT, ...(sanitizers ? SANITIZE : []),
    path.join(SRC, 'cli', `${name}.c`), '-o', exe], { encoding: 'utf8' });
  assert.strictEqual(result.status, 0, `${name}.c failed to compile:\n${result.error || result.stderr}`);
  return exe;
}
const programs = { astar: build('astar'), dijkstra: build('dijkstra') };

function run(name, input) {
  const r = spawnSync(programs[name], { input, encoding: 'utf8', timeout: 10000,
    maxBuffer: 32 * 1024 * 1024 });
  return { status: r.status, timedOut: r.error?.code === 'ETIMEDOUT',
    out: (r.stdout || '').replace(/\r/g, ''), err: r.stderr || '' };
}

// dijkstra asks for a route count after the grid; astar does not.
function input(name, rows, routes = 0) {
  return `${rows.length}\n${rows[0].length}\n${rows.map(r => [...r].join(' ')).join('\n')}\n` +
    (name === 'dijkstra' ? `${routes}\n` : '');
}

function assertRejected(name, text, pattern) {
  const r = run(name, text);
  assert.ok(!r.timedOut, 'program hung');
  assert.strictEqual(r.status, 1, `exit code ${r.status}\n${r.err}`);
  assert.match(r.err, pattern);
}

const open = n => Array.from({ length: n }, (_, r) =>
  Array.from({ length: n }, (_, c) => (r + c === 0 ? 'S' : r === n - 1 && c === n - 1 ? 'D' : '.')).join(''));

for (const name of Object.keys(programs)) {
  test(`${name}: rejects bad dimensions`, () => {
    for (const bad of ['1\n21\n', '21\n1\n', '0\n3\n', '-1\n5\n', 'abc\n', '2.5\n2\n', '3abc\n3\n',
      '99999999999999999999\n2\n', `${'0'.repeat(31)}12\n2\n`]) {
      assertRejected(name, bad, /number of (rows|columns) must be/);
    }
  });

  test(`${name}: rejects incomplete input`, () => {
    assertRejected(name, '', /input ended/);
    assertRejected(name, '3\n', /input ended/);
    assertRejected(name, '3\n3\nS . .\n', /before the grid was complete/);
  });

  test(`${name}: rejects unknown cells and extra cells`, () => {
    assertRejected(name, '1\n3\nS ? D\n', /must be/);
    assertRejected(name, '1\n2\nS D .\n', /more cells/);
  });

  test(`${name}: needs exactly one S and one D`, () => {
    assertRejected(name, input(name, ['..', '..']), /exactly one start/);
    assertRejected(name, input(name, ['.D', '..']), /exactly one start/);
    assertRejected(name, input(name, ['SS', '.D']), /exactly one start/);
    assertRejected(name, input(name, ['S.', '..']), /exactly one destination/);
    assertRejected(name, input(name, ['SD', '.D']), /exactly one destination/);
  });

  test(`${name}: accepts 1x2, lowercase and the 20x20 limit`, () => {
    assert.match(run(name, input(name, ['sd'])).out, /Shortest Distance = 1\n/);
    const big = run(name, input(name, open(20)));
    assert.strictEqual(big.status, 0, big.err);
    assert.match(big.out, /Shortest Distance = 38\n/);
  });

  test(`${name}: reports an unreachable destination`, () => {
    const r = run(name, input(name, ['SXD'], 5));
    assert.strictEqual(r.status, 0, r.err);
    assert.match(r.out, /No Path Found!/);
    assert.doesNotMatch(r.out, /ROUTE|Shortest Distance/);
  });

  test(`${name}: 150 random grids give a shortest, connected path`, () => {
    const random = seeded(12345);
    for (let t = 0; t < 150; t++) {
      const h = 2 + Math.floor(random() * 9), w = 2 + Math.floor(random() * 9);
      const g = Array.from({ length: h }, () => Array.from({ length: w }, () => (random() < 0.25 ? 'X' : '.')));
      g[0][0] = 'S';
      g[h - 1][w - 1] = 'D';
      const want = shortest(g.map(r => r.map(c => +(c === 'X'))), [0, 0], [h - 1, w - 1]);
      const r = run(name, input(name, g.map(row => row.join(''))));
      assert.strictEqual(r.status, 0, r.err);
      if (want === null) { assert.match(r.out, /No Path Found!/); continue; }
      assert.match(r.out, new RegExp(`Shortest Distance = ${want}\\n`));
      const shown = r.out.split(/Path(?: Grid)?:\n\n/)[1].split('\n').slice(0, h).map(l => l.trim().split(' '));
      assert.strictEqual(shown.flat().filter(c => c === '*').length, want - 1);
      // Using only the marked cells must still connect S to D in the same number of steps.
      const marked = shown.map(l => l.map(c => +!'S*D'.includes(c)));
      assert.strictEqual(shortest(marked, [0, 0], [h - 1, w - 1]), want);
    }
  });
}

test('dijkstra: lists each simple route once and honours the limit', () => {
  const all = run('dijkstra', input('dijkstra', ['S.', '.D'], 10)).out;
  assert.strictEqual(all.match(/^ROUTE \d+$/gm).length, 2);
  const three = run('dijkstra', input('dijkstra', open(3), 100)).out;
  assert.strictEqual(three.match(/^ROUTE \d+$/gm).length, 12); // corner-to-corner paths on 3x3
  assert.strictEqual(run('dijkstra', input('dijkstra', open(3), 4)).out.match(/^ROUTE \d+$/gm).length, 4);
  assert.doesNotMatch(run('dijkstra', input('dijkstra', open(3), 0)).out, /^ROUTE/m);
});

test('dijkstra: rejects a bad route count', () => {
  for (const bad of ['-1', '101', 'x']) {
    assertRejected('dijkstra', input('dijkstra', ['SD'], bad), /number of routes must be/);
  }
});

test('dijkstra: route listing stays fast on the worst cases', () => {
  const walled = open(20);
  walled[18] = walled[18].slice(0, 19) + 'X';
  walled[19] = walled[19].slice(0, 18) + 'XD';
  const blocked = run('dijkstra', input('dijkstra', walled, 100));
  assert.ok(!blocked.timedOut, 'walled-off destination hung');
  assert.match(blocked.out, /No Path Found!/);
  const many = run('dijkstra', input('dijkstra', open(20), 100));
  assert.ok(!many.timedOut, 'open grid hung');
  assert.strictEqual(many.out.match(/^ROUTE \d+$/gm).length, 100);
});
