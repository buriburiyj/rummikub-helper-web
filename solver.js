// Port of Sources/RummikubCore (Model, Solver, Plan). Tiles are "r7", "b13" or "J".
(function (root) {
  'use strict';
  const COLORS = ['r', 'b', 'o', 'k'];
  const colorOf = t => COLORS.indexOf(t[0]);
  const numberOf = t => (t === 'J' ? 0 : +t.slice(1));
  const order = (a, b) => ((a === 'J' ? 4 : colorOf(a)) - (b === 'J' ? 4 : colorOf(b))) || numberOf(a) - numberOf(b);

  function counts(tiles) {
    const map = new Map();
    for (const t of tiles) map.set(t, (map.get(t) || 0) + 1);
    return map;
  }
  const contains = (have, need) => [...need].every(([t, n]) => (have.get(t) || 0) >= n);
  const sameTiles = (a, b) => a.length === b.length && contains(counts(a), counts(b));

  /** Value of a valid set (jokers count as the tile they stand for), or null if invalid. */
  function value(set) {
    if (set.length < 3 || set.includes('?')) return null;
    const real = set.map((t, i) => [t, i]).filter(([t]) => t !== 'J');
    if (!real.length) return null;
    const [first, offset] = real[0];
    let best = null;
    if (set.length <= 4 && real.every(([t]) => numberOf(t) === numberOf(first))
        && new Set(real.map(([t]) => t[0])).size === real.length) best = numberOf(first) * set.length;
    const start = numberOf(first) - offset;
    if (start >= 1 && start + set.length - 1 <= 13
        && real.every(([t, i]) => t[0] === first[0] && numberOf(t) === start + i)) {
      best = Math.max(best || 0, (2 * start + set.length - 1) * set.length / 2);
    }
    return best;
  }

  // Unordered pairs of run lengths.
  const pairs = [];
  for (let a = 0; a < 4; a++) for (let b = a; b < 4; b++) pairs.push([a, b]);
  const pairIndex = (a, b) => pairs.findIndex(p => p[0] === Math.min(a, b) && p[1] === Math.max(a, b));
  const bits = m => (m & 1) + (m >> 1 & 1);
  // moves[pair] = [slot mask, tiles used, next pair]
  const moves = pairs.map(([a, b]) => [0, 1, 2, 3].flatMap(mask => {
    // A run that is not extended ends here, so it must be empty or at least 3 long.
    if (!(mask & 1) && (a === 1 || a === 2)) return [];
    if (!(mask & 2) && (b === 1 || b === 2)) return [];
    return [[mask, bits(mask), pairIndex(mask & 1 ? Math.min(a + 1, 3) : 0, mask & 2 ? Math.min(b + 1, 3) : 0)]];
  }));
  // Per-color tile counts in groups of one number that can be split into legal groups.
  const groupVectors = [];
  for (let code = 0; code < 81; code++) {
    const g = [code % 3, Math.floor(code / 3) % 3, Math.floor(code / 9) % 3, Math.floor(code / 27)];
    const sum = g[0] + g[1] + g[2] + g[3];
    if (sum === 0 || (Math.max(...g) <= 1 && (sum === 3 || sum === 4)) || sum >= 6) groupVectors.push(g);
  }

  const pow10 = [1, 10, 100, 1000];
  const NONE = -2147483648;

  function search(table, rack, minValue) {
    const need = COLORS.map(() => new Array(14).fill(0));
    const have = COLORS.map(() => new Array(14).fill(0));
    let needJokers = 0, haveJokers = 0;
    for (const t of table) { if (t === 'J') needJokers++; else need[colorOf(t)][numberOf(t)]++; }
    for (const t of table.concat(rack)) { if (t === 'J') haveJokers++; else have[colorOf(t)][numberOf(t)]++; }
    haveJokers = Math.min(haveJokers, 2);
    for (const row of have) for (let n = 1; n <= 13; n++) row[n] = Math.min(row[n], 2);

    // State index: ((runs * 3 + jokers) * values + value).
    const values = minValue + 1;
    const size = 10000 * 3 * values;
    const score = new Int32Array(size).fill(NONE);
    const prevs = new Int32Array(size), acts = new Int32Array(size);
    let layer = [[0, 0]];
    const history = [];

    for (let n = 1; n <= 13; n++) {
      const best = new Map(); // state -> [score, previous, group, actions]
      groupVectors.forEach((g, gi) => {
        for (let c = 0; c < 4; c++) if (g[c] > have[c][n] + haveJokers) return;
        // Entries are [state, score, previous, actions].
        let current = layer.map(([state, s]) => [state, s, state, 0]);
        for (let c = 0; c < 4; c++) {
          const touched = [];
          for (const [state, s, previous, actions] of current) {
            const val = state % values;
            const jokers = Math.floor(state / values) % 3;
            const runs = Math.floor(state / values / 3);
            const pair = Math.floor(runs / pow10[c]) % 10;
            for (const [mask, count, nextPair] of moves[pair]) {
              const demand = count + g[c];
              for (let k = 0; k <= Math.min(2, demand); k++) {
                const real = demand - k;
                if (real < need[c][n] || real > have[c][n] || jokers + k > haveJokers) continue;
                const played = real - need[c][n];
                const nextRuns = runs + (nextPair - pair) * pow10[c];
                const next = (nextRuns * 3 + jokers + k) * values + Math.min(val + n * demand, minValue);
                // Most tiles first, then most rack points.
                const total = s + played * 10000 + played * n;
                if (total > score[next]) {
                  if (score[next] === NONE) touched.push(next);
                  score[next] = total;
                  prevs[next] = previous;
                  acts[next] = actions | (mask | k << 2) << (4 * c);
                }
              }
            }
          }
          current = touched.map(i => [i, score[i], prevs[i], acts[i]]);
          for (const i of touched) score[i] = NONE;
        }
        for (const [state, s, previous, actions] of current) {
          const old = best.get(state);
          if (!old || s > old[0]) best.set(state, [s, previous, gi, actions]);
        }
      });
      layer = [...best].map(([state, e]) => [state, e[0]]);
      history.push(best);
    }

    // All runs closed, table jokers used, meld points reached.
    let top = null;
    for (const [state, s] of layer) {
      const jokers = Math.floor(state / values) % 3;
      const runs = Math.floor(state / values / 3);
      if (jokers < needJokers || state % values < minValue) continue;
      if (pow10.some(p => pairs[Math.floor(runs / p) % 10].some(len => len === 1 || len === 2))) continue;
      // A rack joker counts as a tile, but keep it when the tile count is equal.
      const total = s + (jokers - needJokers) * 9000;
      if (!top || total > top.total) top = { state, total };
    }
    if (!top) return null;

    const trace = [];
    let cursor = top.state;
    for (let i = history.length - 1; i >= 0; i--) {
      const [, previous, group, actions] = history[i].get(cursor);
      trace.unshift([group, actions]);
      cursor = previous;
    }
    const sets = rebuild(trace);
    const left = counts(sets.flat());
    for (const t of table) left.set(t, (left.get(t) || 0) - 1);
    const played = [...left].flatMap(([t, n]) => new Array(Math.max(n, 0)).fill(t)).sort(order);
    return { sets, played };
  }

  function rebuild(trace) {
    const sets = [];
    const open = COLORS.map(() => [[], []]);
    trace.forEach(([gi, actions], index) => {
      const n = index + 1;
      const group = groupVectors[gi];
      const groupJokers = [0, 0, 0, 0];
      for (let c = 0; c < 4; c++) {
        const action = actions >> (4 * c) & 15;
        let jokers = action >> 2;
        // Same canonical order as the solver: slot 0 is the shorter run.
        open[c].sort((a, b) => Math.min(a.length, 3) - Math.min(b.length, 3));
        for (let slot = 0; slot < 2; slot++) {
          if (action & (1 << slot)) {
            const joker = jokers > 0;
            if (joker) jokers--;
            open[c][slot].push(joker ? 'J' : COLORS[c] + n);
          } else if (open[c][slot].length) {
            sets.push(open[c][slot]);
            open[c][slot] = [];
          }
        }
        groupJokers[c] = jokers;
      }
      const total = group[0] + group[1] + group[2] + group[3];
      if (!total) return;
      const groups = total > 4 ? [[], []] : [[]];
      // Colors used twice go first so they land in both groups.
      for (const c of [0, 1, 2, 3].sort((a, b) => group[b] - group[a])) {
        const targets = group[c] === 2 ? [0, 1]
          : group[c] === 1 ? [groups.length === 1 || groups[0].length <= groups[1].length ? 0 : 1] : [];
        for (const target of targets) {
          const joker = groupJokers[c] > 0;
          if (joker) groupJokers[c]--;
          groups[target].push(joker ? 'J' : COLORS[c] + n);
        }
      }
      sets.push(...groups);
    });
    for (const color of open) for (const run of color) if (run.length) sets.push(run);
    return sets;
  }

  /**
   * The best move as {table, played, minimal}, or null when no legal move plays a tile.
   * `timeLimit` bounds the search for the least disruptive table; `onBest` receives the
   * best move so far, starting with the first one that plays the most tiles.
   */
  function solve(state, initialMeld, timeLimit = 600, onBest) {
    if (initialMeld) {
      const r = search([], state.rack, 30);
      return r && r.played.length ? { table: state.table.concat(r.sets), played: r.played, minimal: true } : null;
    }
    const table = state.table.flat();
    const best = search(table, state.rack, 0);
    if (!best || !best.played.length) return null;

    // Sets that can stay untouched on their own while still playing as many tiles.
    function keep(set, pool, current) {
      const reduced = pool.slice();
      for (const tile of set) {
        const i = reduced.indexOf(tile);
        if (i < 0) return null;
        reduced.splice(i, 1);
      }
      // No new search needed when the current answer already contains the set as it is.
      const i = current.sets.findIndex(s => sameTiles(s, set));
      if (i >= 0) return { pool: reduced, result: { sets: current.sets.filter((_, j) => j !== i), played: current.played } };
      const r = search(reduced, state.rack, 0);
      return r && r.played.length === best.played.length ? { pool: reduced, result: r } : null;
    }
    const answer = (kept, result, minimal) => ({ table: kept.concat(result.sets), played: result.played, minimal });
    let top = { kept: [], result: best };
    if (onBest) onBest(answer([], best, false));

    // Branch and bound for the largest number of sets kept as they are. Sets the first
    // answer already contains cost nothing, so they go first.
    const deadline = Date.now() + timeLimit;
    const free = set => (best.sets.some(s => sameTiles(s, set)) ? 0 : 1);
    const candidates = state.table.filter(s => value(s) !== null).sort((a, b) => free(a) - free(b));
    let minimal = true;
    (function branch(index, kept, pool, current) {
      if (kept.length > top.kept.length) {
        top = { kept, result: current };
        if (onBest && index >= candidates.length) onBest(answer(kept, current, false));
      }
      if (index >= candidates.length || kept.length + candidates.length - index <= top.kept.length) return;
      if (Date.now() > deadline) { minimal = false; return; }
      const next = keep(candidates[index], pool, current);
      if (next) branch(index + 1, kept.concat([candidates[index]]), next.pool, next.result);
      branch(index + 1, kept, pool, current);
    })(0, [], table, best);
    return answer(top.kept, top.result, minimal);
  }

  /** The difference between two tables, as actions for the player. */
  function plan(from, to) {
    const remaining = to.slice();
    const changed = [];
    for (const set of from) {
      const i = remaining.findIndex(s => sameTiles(s, set));
      if (i >= 0) remaining.splice(i, 1); else changed.push(set);
    }
    const without = (set, taken) => {
      const rest = set.slice();
      for (const t of taken) rest.splice(rest.indexOf(t), 1);
      return rest;
    };
    let takenApart = [];
    const extended = [], trimmed = [];
    // Longer sets first, so that the biggest block stays in place.
    for (const set of changed.sort((a, b) => b.length - a.length)) {
      const need = counts(set);
      const i = remaining.findIndex(s => contains(counts(s), need));
      if (i < 0) { takenApart.push(set); continue; }
      const [result] = remaining.splice(i, 1);
      extended.push({ old: set, added: without(result, set), result });
    }
    // A set that stays in place minus a few tiles is not worth rebuilding.
    takenApart = takenApart.filter(set => {
      const have = counts(set);
      let found = -1;
      remaining.forEach((s, i) => {
        if (contains(have, counts(s)) && (found < 0 || s.length > remaining[found].length)) found = i;
      });
      if (found < 0) return true;
      const [result] = remaining.splice(found, 1);
      trimmed.push({ old: set, removed: without(set, result), result });
      return false;
    });
    return { trimmed, takenApart, extended, created: remaining };
  }

  const api = { COLORS, colorOf, numberOf, order, counts, value, solve, plan };
  if (typeof module !== 'undefined') module.exports = api; else root.Solver = api;
})(this);
