'use strict';
// Phase 2 regression tests: data structures, search order, and C/JS agreement.
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { seeded, shortest } = require('./helpers');

const SRC = process.env.SRC_DIR || path.join(__dirname, '..');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'drone-alg-'));
const FLAGS = ['-std=c11', '-g', '-Wall', '-Wextra', '-Wpedantic', '-Werror'];
const SANITIZE = ['-fsanitize=address,undefined', '-fno-sanitize-recover=all'];
const probe = path.join(OUT, 'probe.c');
fs.writeFileSync(probe, 'int main(void){return 0;}\n');
const sanitize =
  spawnSync('gcc', [...SANITIZE, probe, '-o', path.join(OUT, 'probe.exe')]).status === 0 ? SANITIZE : [];

function compile(source, name, extra = []) {
  const exe = path.join(OUT, `${name}.exe`);
  const r = spawnSync('gcc', [...FLAGS, ...sanitize, ...extra, source, '-o', exe], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr || String(r.error));
  return exe;
}

let browser, page, programs;
test.before(async () => {
  programs = Object.fromEntries(['astar', 'dijkstra'].map(n =>
    [n, compile(path.join(SRC, 'cli', `${n}.c`), n)]));
  browser = await chromium.launch();
  page = await browser.newPage();
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.join(SRC, 'web', 'index.html')).href);
});
test.after(async () => { await browser?.close(); });

// Run all four web algorithms on an h x w grid placed in the top-left corner;
// everything outside it is walled off, so it matches the same grid in C.
const searchWeb = grids => page.evaluate(list => list.map(({ cells, s, e }) => {
  grid = createEmptyGrid().map((row, r) => row.map((_, c) => cells[r]?.[c] ?? 1));
  start = { r: s[0], c: s[1] };
  end = { r: e[0], c: e[1] };
  return Object.fromEntries(Object.entries(algorithms).map(([k, f]) => [k, f()]));
}), grids);

function randomGrids(count, seed) {
  const random = seeded(seed);
  return Array.from({ length: count }, (_, i) => {
    const h = 2 + Math.floor(random() * 18), w = 2 + Math.floor(random() * 19);
    const density = [0, 0.15, 0.25, 0.35][i % 4];
    const cells = Array.from({ length: h }, () => Array.from({ length: w }, () => +(random() < density)));
    const s = [Math.floor(random() * h), Math.floor(random() * w)];
    let e;
    do { e = [Math.floor(random() * h), Math.floor(random() * w)]; } while (e.join() === s.join());
    cells[s[0]][s[1]] = cells[e[0]][e[1]] = 0;
    return { cells, s, e };
  });
}

// Textbook recursive DFS: the reference for visit order and path.
function recursiveDfs({ cells, s, e }) {
  const seen = new Set(), order = [], trail = [];
  const visit = (r, c) => {
    seen.add(`${r},${c}`);
    order.push(`${r},${c}`);
    trail.push(`${r},${c}`);
    if (r === e[0] && c === e[1]) return true;
    for (const [y, x] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
      if (cells[y]?.[x] === 0 && !seen.has(`${y},${x}`) && visit(y, x)) return true;
    }
    trail.pop();
    return false;
  };
  return { path: visit(...s) ? trail : null, order };
}
const names = list => list && list.map(p => `${p.r},${p.c}`);

test('JS heap pops by key, then tie, then insertion order', async () => {
  const random = seeded(5);
  const items = Array.from({ length: 2000 }, (_, seq) =>
    ({ key: Math.floor(random() * 40), tie: Math.floor(random() * 5), seq }));
  const got = await page.evaluate(list => {
    const heap = new MinHeap();
    for (const i of list) heap.push(i.key, i.tie, i.seq);
    const out = [];
    while (heap.size) out.push(heap.pop());
    return { out, empty: heap.pop() === undefined };
  }, items);
  const want = [...items].sort((a, b) => a.key - b.key || a.tie - b.tie || a.seq - b.seq).map(i => i.seq);
  assert.deepStrictEqual(got.out, want);
  assert.ok(got.empty);
});

test('C heap pops by key, then tie, then insertion order', () => {
  const source = path.join(OUT, 'heap_test.c');
  fs.writeFileSync(source, `
#include "min_heap.h"
static MinHeap heap;
int main(void)
{
    HeapNode node, previous = { -1, -1, -1, 0, 0 };
    int i, popped = 0;
    srand(5);
    heapClear(&heap);
    for (i = 0; i < HEAP_CAPACITY; i++)
        heapPush(&heap, rand() % 40, rand() % 5, i, 0);
    while (heapPop(&heap, &node))
    {
        if (!heapLess(&previous, &node) || node.row != node.seq) return 1;
        previous = node;
        popped++;
    }
    return popped == HEAP_CAPACITY ? 0 : 2;
}
`);
  const exe = compile(source, 'heap_test', ['-I', path.join(SRC, 'cli'), '-Wno-unused-function']);
  assert.strictEqual(spawnSync(exe).status, 0);
});

test('searches no longer call shift() or sort()', async () => {
  const calls = await page.evaluate(() => {
    const original = [Array.prototype.shift, Array.prototype.sort];
    let count = 0;
    Array.prototype.shift = function () { count++; return original[0].call(this); };
    Array.prototype.sort = function (f) { count++; return original[1].call(this, f); };
    try {
      grid = createEmptyGrid();
      bfs(); dijkstra(); astar();
    } finally {
      [Array.prototype.shift, Array.prototype.sort] = original;
    }
    return count;
  });
  assert.strictEqual(calls, 0);
});

test('A* tie-break: walks straight to the goal on an empty grid', async () => {
  const cells = Array.from({ length: 19 }, () => Array(31).fill(0));
  const [result] = await searchWeb([{ cells, s: [2, 2], e: [16, 28] }]);
  assert.strictEqual(result.astar.path.length, 41);
  assert.strictEqual(result.astar.visited.length, 41);
});

test('DFS matches recursive preorder; all others stay shortest', async () => {
  const grids = randomGrids(400, 77);
  const results = await searchWeb(grids);
  results.forEach((result, i) => {
    const reference = recursiveDfs(grids[i]);
    assert.deepStrictEqual(names(result.dfs.visited), reference.order, `grid ${i}`);
    assert.deepStrictEqual(names(result.dfs.path), reference.path, `grid ${i}`);
    const want = shortest(grids[i].cells, grids[i].s, grids[i].e);
    for (const k of ['bfs', 'dijkstra', 'astar']) {
      assert.strictEqual(result[k].path && result[k].path.length - 1, want, `${k}, grid ${i}`);
    }
  });
});

test('C and JavaScript choose identical paths, including unreachable', async () => {
  const grids = randomGrids(200, 2027);
  const results = await searchWeb(grids);
  let unreachable = 0;
  grids.forEach(({ cells, s, e }, i) => {
    const text = cells.map((row, r) => row.map((v, c) =>
      (r === s[0] && c === s[1] ? 'S' : r === e[0] && c === e[1] ? 'D' : v ? 'X' : '.')).join(' '));
    const input = `${cells.length}\n${cells[0].length}\n${text.join('\n')}\n`;
    const starred = block => block.split('\n').slice(0, cells.length).flatMap((line, r) =>
      line.trim().split(' ').map((v, c) => (v === '*' ? `${r},${c}` : null)).filter(Boolean));
    const interior = p => names(p).slice(1, -1).sort();

    for (const name of ['astar', 'dijkstra']) {
      const run = spawnSync(programs[name], { input: input + (name === 'dijkstra' ? '1\n' : ''),
        encoding: 'utf8', timeout: 10000 });
      assert.strictEqual(run.status, 0, run.stderr);
      const out = run.stdout.replace(/\r/g, '');
      if (!results[i][name].path) {
        assert.match(out, /No Path Found!/);
        unreachable++;
        continue;
      }
      const shown = out.split(/(?:A\* Shortest Path|Shortest Path Grid):\n\n/)[1];
      assert.deepStrictEqual(starred(shown).sort(), interior(results[i][name].path), `${name}, grid ${i}`);
      if (name === 'dijkstra') {
        const first = out.split(/ROUTE 1\nDistance = \d+\n\n/)[1];
        assert.deepStrictEqual(starred(first).sort(), interior(results[i].dfs.path), `DFS, grid ${i}`);
      }
    }
  });
  assert.ok(unreachable > 0, 'no unreachable case was generated');
});
