'use strict';
// Chromium regression tests.  Run: node --test tests/web.test.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { seeded, shortest } = require('./helpers');

const SRC = process.env.SRC_DIR || path.join(__dirname, '..');
const PAGE = pathToFileURL(path.join(SRC, 'web', 'index.html')).href;
let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => { await browser?.close(); });

async function withPage(options, body) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, ...options });
  // Fonts are cosmetic; blocking them keeps the tests offline and repeatable.
  await context.route(/^https?:/, route => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(PAGE);
  try {
    await body(page, context);
    assert.deepStrictEqual(errors, []);
  } finally {
    await context.close();
  }
}

// Screen coordinates of the centre of cell (r, c).
async function point(page, r, c) {
  const box = await page.locator('#gridCanvas').boundingBox();
  return { x: box.x + (c + 0.5) * box.width / 31, y: box.y + (r + 0.5) * box.height / 19 };
}
async function clickCell(page, r, c, options) {
  const p = await point(page, r, c);
  await page.mouse.click(p.x, p.y, options);
}
async function drag(page, r, from, to) {
  const a = await point(page, r, from);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let c = from + 1; c <= to; c++) {
    const p = await point(page, r, c);
    await page.mouse.move(p.x, p.y);
  }
  await page.mouse.up();
}
const animation = page => page.evaluate(() => ({
  visited: visitedCells.length,
  unique: new Set(visitedCells.map(p => `${p.r},${p.c}`)).size,
  path: pathCells.length
}));

test('clicking Plan route twice runs only one animation', () => withPage({}, async page => {
  await page.click('#btnRun');
  await page.waitForTimeout(100);
  await page.click('#btnRun');
  await page.waitForFunction(() => pathCells.length === 41, null, { timeout: 30000 });
  await page.waitForTimeout(500);
  const a = await animation(page);
  assert.strictEqual(a.visited, a.unique);
  assert.strictEqual(a.path, 41);
}));

const edits = {
  'Clear obstacles': page => page.click('#btnClearObstacles'),
  'Reset grid': page => page.click('#btnReset'),
  'Generate maze': page => page.click('#btnMaze'),
  'drawing an obstacle': page => clickCell(page, 9, 15),
  'moving the drone': async page => { await page.click('#btnStart'); await clickCell(page, 5, 5); },
  'moving the destination': async page => { await page.click('#btnEnd'); await clickCell(page, 5, 5); }
};
for (const [label, edit] of Object.entries(edits)) {
  test(`${label} cancels the animation`, () => withPage({}, async page => {
    await page.click('#btnRun');
    await page.waitForTimeout(100);
    await edit(page);
    await page.waitForTimeout(400);
    assert.deepStrictEqual(await animation(page), { visited: 0, unique: 0, path: 0 });
  }));
  test(`${label} removes the old comparison chart`, () => withPage({}, async page => {
    await page.click('#btnCompare');
    assert.ok(await page.isVisible('#chartBlock'));
    await edit(page);
    assert.ok(!(await page.isVisible('#chartBlock')));
  }));
}

test('unreachable destination: no path length in stats or chart', () => withPage({}, async page => {
  await page.evaluate(() => { for (let r = 0; r < ROWS; r++) grid[r][15] = 1; draw(); });
  await page.click('#btnRun');
  assert.strictEqual(await page.textContent('#statFound'), 'No');
  assert.strictEqual(await page.textContent('#statLength'), '—');
  await page.click('#btnCompare');
  assert.deepStrictEqual(await page.evaluate(() => compareChartInstance.data.datasets[1].data),
    [null, null, null, null]);
  assert.match(await page.textContent('#statusText'), /unreachable/);
}));

test('drone and destination cannot share a cell', () => withPage({}, async page => {
  await page.click('#btnStart');
  await clickCell(page, 16, 28);
  assert.deepStrictEqual(await page.evaluate(() => [start, end]), [{ r: 2, c: 2 }, { r: 16, c: 28 }]);
  await page.click('#btnEnd');
  await clickCell(page, 2, 2);
  assert.deepStrictEqual(await page.evaluate(() => [start, end]), [{ r: 2, c: 2 }, { r: 16, c: 28 }]);
}));

test('drag draws, then dragging from an obstacle erases', () => withPage({}, async page => {
  const row = () => page.evaluate(() => grid[9].slice(10, 15));
  await drag(page, 9, 10, 14);
  assert.deepStrictEqual(await row(), [1, 1, 1, 1, 1]);
  await drag(page, 9, 10, 14);
  assert.deepStrictEqual(await row(), [0, 0, 0, 0, 0]);
}));

test('right click does not draw', () => withPage({}, async page => {
  await clickCell(page, 9, 10, { button: 'right' });
  assert.strictEqual(await page.evaluate(() => grid[9][10]), 0);
}));

test('phone: 24px cells, 44px buttons, touch draws, scroll mode does not', () =>
  withPage({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true }, async (page, context) => {
    const size = await page.evaluate(() => ({
      cell: canvas.getBoundingClientRect().width / COLS,
      pageWidth: document.documentElement.scrollWidth,
      buttons: [...document.querySelectorAll('button')].map(b => b.getBoundingClientRect().height)
    }));
    assert.ok(size.cell >= 24, `cell is ${size.cell}px`);
    assert.strictEqual(size.pageWidth, 375);
    assert.ok(Math.min(...size.buttons) >= 44, `smallest button ${Math.min(...size.buttons)}px`);

    await page.locator('#gridCanvas').scrollIntoViewIfNeeded();
    const cdp = await context.newCDPSession(page);
    const touchDrag = async (r, from, to) => {
      const send = async (type, c) => cdp.send('Input.dispatchTouchEvent',
        { type, touchPoints: c === null ? [] : [await point(page, r, c)] });
      await send('touchStart', from);
      const step = Math.sign(to - from) / 2; // half a cell, in either direction
      for (let c = from + step; step > 0 ? c <= to : c >= to; c += step) {
        await send('touchMove', c);
        await page.waitForTimeout(16);
      }
      await send('touchEnd', null);
      await page.waitForTimeout(200);
    };
    await touchDrag(9, 3, 7);
    assert.deepStrictEqual(await page.evaluate(() => grid[9].slice(3, 8)), [1, 1, 1, 1, 1]);
    await page.click('#btnPan');
    await touchDrag(11, 8, 3);
    assert.strictEqual(await page.evaluate(() => grid[11].reduce((a, b) => a + b, 0)), 0);
    assert.ok(await page.evaluate(() => document.querySelector('.canvas-scroll').scrollLeft > 0),
      'grid did not scroll');
  }));

test('algorithms stay correct on 300 random grids', () => withPage({}, async page => {
  const random = seeded(2026);
  const grids = Array.from({ length: 300 }, () =>
    Array.from({ length: 19 }, () => Array.from({ length: 31 }, () => +(random() < 0.28))));
  for (const g of grids) g[2][2] = g[16][28] = 0;
  const results = await page.evaluate(all => all.map(g => {
    grid = g;
    return Object.fromEntries(Object.entries(algorithms).map(([k, f]) => [k, f().path]));
  }), grids);
  results.forEach((result, i) => {
    const want = shortest(grids[i], [2, 2], [16, 28]);
    for (const [name, p] of Object.entries(result)) {
      if (want === null) { assert.strictEqual(p, null, name); continue; }
      p.forEach((cell, n) => {
        assert.strictEqual(grids[i][cell.r][cell.c], 0, `${name} crosses an obstacle`);
        if (n) assert.strictEqual(Math.abs(cell.r - p[n - 1].r) + Math.abs(cell.c - p[n - 1].c), 1, name);
      });
      assert.deepStrictEqual([p[0], p.at(-1)], [{ r: 2, c: 2 }, { r: 16, c: 28 }], name);
      if (name !== 'dfs') assert.strictEqual(p.length - 1, want, name);
    }
  });
}));
