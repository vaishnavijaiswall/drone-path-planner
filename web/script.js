// ===== Grid configuration =====
const COLS = 31;
const ROWS = 19;
const CELL = 26;

const canvas = document.getElementById('gridCanvas');
const ctx = canvas.getContext('2d');
canvas.width = COLS * CELL;
canvas.height = ROWS * CELL;

// grid[row][col] = 0 empty, 1 obstacle
let grid = createEmptyGrid();
let start = { r: 2, c: 2 };
let end = { r: ROWS - 3, c: COLS - 3 };
let visitedCells = [];
let pathCells = [];
let mode = 'obstacle';
let isPointerDown = false;
let paintValue = 1;        // what a drag writes: 1 draws obstacles, 0 erases
let animationTimer = null; // the one pending animation step, if any

const algoDescriptions = {
  bfs: "Explores layer by layer outward from the drone. Guarantees the shortest path on an unweighted grid, but explores broadly in all directions.",
  dfs: "Dives deep along one direction before backtracking. Fast to code, but does not guarantee the shortest path — included here for comparison.",
  dijkstra: "Explores by cumulative distance from the drone. On a uniform-cost grid it behaves like BFS, but generalizes to weighted terrain.",
  astar: "Like Dijkstra, but guided by a heuristic estimate of remaining distance to the destination — usually explores far fewer cells."
};

function createEmptyGrid() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(0));
}

// ===== Rendering =====
function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = c * CELL, y = r * CELL;
      ctx.fillStyle = getCellColor(r, c);
      ctx.fillRect(x, y, CELL - 1, CELL - 1);
      if (grid[r][c] === 1) { // building outline
        ctx.strokeStyle = '#55555D';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 3.5, y + 3.5, CELL - 8, CELL - 8);
      }
    }
  }
  drawDrone(pathCells.length ? pathCells[pathCells.length - 1] : start);
}

// Quadcopter marker. It follows the route as the path animates.
function drawDrone({ r, c }) {
  const x = (c + 0.5) * CELL, y = (r + 0.5) * CELL, a = CELL * 0.32;
  ctx.fillStyle = '#121214';
  ctx.fillRect(c * CELL, r * CELL, CELL - 1, CELL - 1);
  ctx.strokeStyle = '#FF6A3D';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - a, y - a); ctx.lineTo(x + a, y + a);
  ctx.moveTo(x + a, y - a); ctx.lineTo(x - a, y + a);
  ctx.stroke();
  for (const [dx, dy] of [[-a, -a], [a, -a], [-a, a], [a, a]]) {
    ctx.beginPath();
    ctx.arc(x + dx, y + dy, CELL * 0.16, 0, 2 * Math.PI);
    ctx.stroke();
  }
}

function getCellColor(r, c) {
  if (r === start.r && c === start.c) return '#FF6A3D';
  if (r === end.r && c === end.c) return '#F5F5F5';
  if (grid[r][c] === 1) return '#34343A';
  if (pathCells.some(p => p.r === r && p.c === c)) return '#FF6A3D';
  if (visitedCells.some(p => p.r === r && p.c === c)) return '#5A5A62';
  // Road shading is scenery only: it has no effect on routing.
  return r === 5 || r === 12 || c === 8 || c === 21 ? '#1D1D20' : '#121214';
}

// ===== Pointer interaction (mouse, touch and pen) =====
function cellFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const x = (e.clientX - rect.left) * scaleX;
  const y = (e.clientY - rect.top) * scaleY;
  const c = Math.floor(x / CELL);
  const r = Math.floor(y / CELL);
  return { r, c };
}

function inBounds(r, c) {
  return r >= 0 && r < ROWS && c >= 0 && c < COLS;
}

function isEndpoint(r, c) {
  return (r === start.r && c === start.c) || (r === end.r && c === end.c);
}

function paintCell(r, c) {
  if (!inBounds(r, c) || isEndpoint(r, c) || grid[r][c] === paintValue) return;
  grid[r][c] = paintValue;
  invalidateResults('Grid changed — plan the route again.');
}

function applyModeAt(r, c) {
  if (!inBounds(r, c)) return;
  if (mode === 'obstacle') {
    // The first cell decides whether this stroke draws or erases.
    paintValue = grid[r][c] === 1 ? 0 : 1;
    paintCell(r, c);
  } else if (mode === 'start' || mode === 'end') {
    // The drone and the destination may not share a cell or sit on an obstacle.
    if (grid[r][c] === 1 || isEndpoint(r, c)) return;
    if (mode === 'start') start = { r, c };
    else end = { r, c };
    invalidateResults(mode === 'start' ? 'Drone moved.' : 'Destination moved.');
  }
}

canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || e.button !== 0 || mode === 'pan') return;
  isPointerDown = true;
  const { r, c } = cellFromEvent(e);
  applyModeAt(r, c);
});
canvas.addEventListener('pointermove', (e) => {
  if (!isPointerDown || !e.isPrimary || mode !== 'obstacle') return;
  const { r, c } = cellFromEvent(e);
  paintCell(r, c);
});
window.addEventListener('pointerup', () => { isPointerDown = false; });
window.addEventListener('pointercancel', () => { isPointerDown = false; });

// ===== Mode buttons =====
document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    mode = btn.dataset.mode;
    canvas.classList.toggle('pan-mode', mode === 'pan');
  });
});

// ===== Algorithms =====
function neighbors(r, c) {
  const dirs = [[-1,0],[1,0],[0,-1],[0,1]];
  const out = [];
  for (const [dr, dc] of dirs) {
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && grid[nr][nc] !== 1) {
      out.push({ r: nr, c: nc });
    }
  }
  return out;
}

function reconstructPath(cameFrom, endKey) {
  const path = [];
  let cur = endKey;
  while (cur) {
    const [r, c] = cur.split(',').map(Number);
    path.push({ r, c });
    cur = cameFrom[cur];
  }
  return path.reverse();
}

// Binary min-heap ordered by key, then tie, then insertion order.
// The same ordering as cli/min_heap.h, so both versions pick the same paths.
class MinHeap {
  constructor() {
    this.items = [];
    this.nextSeq = 0;
  }

  get size() {
    return this.items.length;
  }

  static less(a, b) {
    return (a.key - b.key || a.tie - b.tie || a.seq - b.seq) < 0;
  }

  push(key, tie, value) { // O(log n)
    const items = this.items;
    const node = { key, tie, seq: this.nextSeq++, value };
    let i = items.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!MinHeap.less(node, items[parent])) break;
      items[i] = items[parent];
      i = parent;
    }
    items[i] = node;
  }

  pop() { // O(log n); returns undefined when empty
    const items = this.items;
    if (!items.length) return undefined;
    const top = items[0];
    const last = items.pop();
    if (items.length) {
      let i = 0;
      for (let child = 1; child < items.length; child = 2 * i + 1) {
        if (child + 1 < items.length && MinHeap.less(items[child + 1], items[child])) child++;
        if (!MinHeap.less(items[child], last)) break;
        items[i] = items[child];
        i = child;
      }
      items[i] = last;
    }
    return top.value;
  }
}

function bfs() {
  const startKey = `${start.r},${start.c}`;
  const endKey = `${end.r},${end.c}`;
  const queue = [start];
  const visited = new Set([startKey]);
  const cameFrom = {};
  const order = [];

  // "head" walks forward instead of shift(), which re-indexes the whole array.
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const curKey = `${cur.r},${cur.c}`;
    order.push(cur);
    if (curKey === endKey) return { path: reconstructPath(cameFrom, endKey), visited: order };
    for (const n of neighbors(cur.r, cur.c)) {
      const key = `${n.r},${n.c}`;
      if (!visited.has(key)) {
        visited.add(key);
        cameFrom[key] = curKey;
        queue.push(n);
      }
    }
  }
  return { path: null, visited: order };
}

// Preorder depth-first search, trying up, down, left, right. A cell counts as
// visited when it is taken off the stack, not when it is first seen.
function dfs() {
  const endKey = `${end.r},${end.c}`;
  const stack = [{ r: start.r, c: start.c, from: null }];
  const visited = new Set();
  const cameFrom = {};
  const order = [];

  while (stack.length) {
    const { r, c, from } = stack.pop();
    const curKey = `${r},${c}`;
    if (visited.has(curKey)) continue;
    visited.add(curKey);
    if (from) cameFrom[curKey] = from;
    order.push({ r, c });
    if (curKey === endKey) return { path: reconstructPath(cameFrom, endKey), visited: order };
    // Push in reverse so the first neighbour is explored first.
    const next = neighbors(r, c);
    for (let i = next.length - 1; i >= 0; i--) {
      if (!visited.has(`${next[i].r},${next[i].c}`)) stack.push({ ...next[i], from: curKey });
    }
  }
  return { path: null, visited: order };
}

function dijkstra() {
  const startKey = `${start.r},${start.c}`;
  const endKey = `${end.r},${end.c}`;
  const dist = { [startKey]: 0 };
  const cameFrom = {};
  const visited = new Set();
  const order = [];
  const open = new MinHeap();
  open.push(0, 0, { key: startKey, r: start.r, c: start.c });

  while (open.size) {
    const cur = open.pop();
    if (visited.has(cur.key)) continue;
    visited.add(cur.key);
    order.push({ r: cur.r, c: cur.c });
    if (cur.key === endKey) return { path: reconstructPath(cameFrom, endKey), visited: order };
    for (const n of neighbors(cur.r, cur.c)) {
      const key = `${n.r},${n.c}`;
      const nd = dist[cur.key] + 1;
      if (dist[key] === undefined || nd < dist[key]) {
        dist[key] = nd;
        cameFrom[key] = cur.key;
        open.push(nd, 0, { key, r: n.r, c: n.c });
      }
    }
  }
  return { path: null, visited: order };
}

function astar() {
  const startKey = `${start.r},${start.c}`;
  const endKey = `${end.r},${end.c}`;
  const h = (r, c) => Math.abs(r - end.r) + Math.abs(c - end.c);
  const g = { [startKey]: 0 };
  const cameFrom = {};
  const visited = new Set();
  const order = [];
  const open = new MinHeap();
  open.push(h(start.r, start.c), h(start.r, start.c), { key: startKey, r: start.r, c: start.c });

  while (open.size) {
    const cur = open.pop();
    if (visited.has(cur.key)) continue;
    visited.add(cur.key);
    order.push({ r: cur.r, c: cur.c });
    if (cur.key === endKey) return { path: reconstructPath(cameFrom, endKey), visited: order };
    for (const n of neighbors(cur.r, cur.c)) {
      const key = `${n.r},${n.c}`;
      const tentativeG = g[cur.key] + 1;
      if (g[key] === undefined || tentativeG < g[key]) {
        cameFrom[key] = cur.key;
        g[key] = tentativeG;
        // Ties on f go to the smaller h, i.e. the cell nearer the goal.
        const hn = h(n.r, n.c);
        open.push(tentativeG + hn, hn, { key, r: n.r, c: n.c });
      }
    }
  }
  return { path: null, visited: order };
}

const algorithms = { bfs, dfs, dijkstra, astar };
const algoNames = { bfs: 'BFS', dfs: 'DFS', dijkstra: "Dijkstra's", astar: 'A*' };

// ===== Run / animate =====
function stopAnimation() {
  clearTimeout(animationTimer);
  animationTimer = null;
}

function hideChart() {
  if (compareChartInstance) {
    compareChartInstance.destroy();
    compareChartInstance = null;
  }
  document.getElementById('chartBlock').classList.add('hidden');
}

// Call after ANY change to the grid, drone or destination.
function invalidateResults(message) {
  clearResults();
  hideChart();
  document.getElementById('statusText').textContent = message;
  draw();
}

function clearResults() {
  stopAnimation();
  visitedCells = [];
  pathCells = [];
  document.getElementById('statExplored').textContent = '—';
  document.getElementById('statLength').textContent = '—';
  document.getElementById('statTime').textContent = '—';
  document.getElementById('statFound').textContent = '—';
}

function runAlgorithm(showAnimation = true) {
  stopAnimation();
  visitedCells = [];
  pathCells = [];
  const algo = document.getElementById('algoSelect').value;
  const t0 = performance.now();
  const result = algorithms[algo]();
  const t1 = performance.now();

  document.getElementById('statExplored').textContent = result.visited.length;
  document.getElementById('statTime').textContent = (t1 - t0).toFixed(2) + ' ms';
  document.getElementById('statFound').textContent = result.path ? 'Yes' : 'No';
  document.getElementById('statLength').textContent = result.path ? (result.path.length - 1) : '—';

  const statusEl = document.getElementById('statusText');
  if (!result.path) {
    statusEl.textContent = `${algoNames[algo]}: no route found — the destination is unreachable from here.`;
    visitedCells = result.visited;
    pathCells = [];
    draw();
    return;
  }

  statusEl.textContent = `${algoNames[algo]}: route found — ${result.path.length - 1} steps, ${result.visited.length} cells explored.`;

  if (!showAnimation) {
    visitedCells = result.visited;
    pathCells = result.path;
    draw();
    return;
  }

  animateResult(result);
}

function animateResult(result) {
  stopAnimation();
  visitedCells = [];
  pathCells = [];
  const speed = 101 - Number(document.getElementById('speedRange').value);
  const delay = Math.max(1, speed / 4);
  let i = 0;

  function stepVisited() {
    if (i < result.visited.length) {
      visitedCells.push(result.visited[i]);
      i++;
      draw();
      animationTimer = setTimeout(stepVisited, delay);
    } else {
      let j = 0;
      function stepPath() {
        if (j < result.path.length) {
          pathCells.push(result.path[j]);
          j++;
          draw();
          animationTimer = setTimeout(stepPath, delay * 2);
        }
      }
      stepPath();
    }
  }
  stepVisited();
}

document.getElementById('btnRun').addEventListener('click', () => runAlgorithm(true));

document.getElementById('algoSelect').addEventListener('change', (e) => {
  document.getElementById('algoDesc').textContent = algoDescriptions[e.target.value];
});
document.getElementById('algoDesc').textContent = algoDescriptions['astar'];

// ===== Compare all four =====
let compareChartInstance = null;

document.getElementById('btnCompare').addEventListener('click', () => {
  const labels = [];
  const explored = [];
  const lengths = [];
  const times = [];

  for (const key of ['bfs', 'dfs', 'dijkstra', 'astar']) {
    const t0 = performance.now();
    const result = algorithms[key]();
    const t1 = performance.now();
    labels.push(algoNames[key]);
    explored.push(result.visited.length);
    lengths.push(result.path ? result.path.length - 1 : null); // null = no bar
    times.push(Number((t1 - t0).toFixed(3)));
  }

  document.getElementById('chartBlock').classList.remove('hidden');
  const ctx2 = document.getElementById('compareChart').getContext('2d');
  if (compareChartInstance) compareChartInstance.destroy();

  compareChartInstance = new Chart(ctx2, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Cells explored', data: explored, backgroundColor: '#5A5A62' },
        { label: 'Path length', data: lengths, backgroundColor: '#FF6A3D' }
      ]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: '#F5F5F5', font: { size: 11 } } },
        title: { display: true, text: 'Cells explored vs. path length, by algorithm', color: '#F5F5F5', font: { size: 12 } }
      },
      scales: {
        x: { ticks: { color: '#A1A1A8' }, grid: { color: '#2A2A2E' } },
        y: { ticks: { color: '#A1A1A8' }, grid: { color: '#2A2A2E' }, beginAtZero: true }
      }
    }
  });

  document.getElementById('statusText').textContent = lengths.every(n => n === null)
    ? 'Compared all four: no route exists — the destination is unreachable, so there are no path lengths to show.'
    : 'Compared all four algorithms on the current grid — see the chart for cells explored and path length.';
});

// ===== Maze generation (recursive backtracker) =====
function generateMaze() {
  grid = Array.from({ length: ROWS }, () => Array(COLS).fill(1));

  function carve(r, c) {
    grid[r][c] = 0;
    const dirs = [[-2,0],[2,0],[0,-2],[0,2]];
    for (let i = dirs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
    }
    for (const [dr, dc] of dirs) {
      const nr = r + dr, nc = c + dc;
      if (nr > 0 && nr < ROWS - 1 && nc > 0 && nc < COLS - 1 && grid[nr][nc] === 1) {
        grid[r + dr / 2][c + dc / 2] = 0;
        carve(nr, nc);
      }
    }
  }

  carve(1, 1);

  // ensure start and end are open
  grid[start.r][start.c] = 0;
  grid[end.r][end.c] = 0;
  // clear a small area around each so they're not boxed in
  for (const pt of [start, end]) {
    for (const [dr, dc] of [[0,0],[-1,0],[1,0],[0,-1],[0,1]]) {
      const nr = pt.r + dr, nc = pt.c + dc;
      if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) grid[nr][nc] = 0;
    }
  }

  invalidateResults('Maze generated — pick an algorithm and plan a route.');
}

document.getElementById('btnMaze').addEventListener('click', generateMaze);

document.getElementById('btnClearObstacles').addEventListener('click', () => {
  grid = createEmptyGrid();
  invalidateResults('Obstacles cleared.');
});

document.getElementById('btnReset').addEventListener('click', () => {
  grid = createEmptyGrid();
  start = { r: 2, c: 2 };
  end = { r: ROWS - 3, c: COLS - 3 };
  invalidateResults('Grid reset. Click the grid to place obstacles, then set the drone and destination.');
});

// ===== Init =====
draw();

// ===== Mission panel: simulated distance and time =====
const CELL_METRES = 50;
const DRONE_SPEED = 12; // metres per second
new MutationObserver(() => {
  const steps = parseInt(document.getElementById('statLength').textContent, 10);
  const known = Number.isFinite(steps);
  const seconds = Math.round(steps * CELL_METRES / DRONE_SPEED);
  document.getElementById('statDistance').textContent =
    known ? `${(steps * CELL_METRES / 1000).toFixed(2)} km` : '—';
  document.getElementById('statEta').textContent =
    known ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : '—';
}).observe(document.getElementById('statLength'), { childList: true, characterData: true, subtree: true });
