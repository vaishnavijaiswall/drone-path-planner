'use strict';
// Seeded random numbers and an independent BFS "oracle" shared by the tests.
function seeded(seed) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

// cells: array of rows, 1 = blocked. Returns the shortest step count, or null.
function shortest(cells, start, end) {
  const seen = new Set([start.join()]);
  let frontier = [start];
  for (let d = 0; frontier.length; d++) {
    const next = [];
    for (const [r, c] of frontier) {
      if (r === end[0] && c === end[1]) return d;
      for (const [y, x] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
        if (cells[y]?.[x] === 0 && !seen.has(`${y},${x}`)) {
          seen.add(`${y},${x}`);
          next.push([y, x]);
        }
      }
    }
    frontier = next;
  }
  return null;
}

module.exports = { seeded, shortest };
