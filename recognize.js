// Port of Sources/rummikub/Recognizer.swift. Works on RGBA pixels of a picture WIDTH wide.
(function (root) {
  'use strict';
  const WIDTH = 1974;
  const templates = typeof module !== 'undefined' ? require('./glyphs.js') : root.GLYPHS;

  /** Where to draw a source picture: canvas height and the destination rectangle. */
  function placement(w, h) {
    // A phone screenshot is wider in shape than the mirroring window: it is the window
    // without its top bar and border.
    if (w / h > 2.1) return { width: WIDTH, height: 988, x: 16, y: 76, w: 1942, h: 896 };
    const height = Math.floor(h * WIDTH / w);
    return { width: WIDTH, height, x: 0, y: 0, w: WIDTH, h: height };
  }

  function popcount(v) {
    v -= v >>> 1 & 0x55555555;
    v = (v & 0x33333333) + (v >>> 2 & 0x33333333);
    return Math.imul(v + (v >>> 4) & 0x0f0f0f0f, 0x01010101) >>> 24;
  }

  function numberFor(shape) {
    // The glyph as it is decides first. Highlights and resampling can move the ink box
    // by a cell, so an unclear one is compared again nudged.
    const nudged = [];
    for (let dy = -1; dy <= 1; dy++) {
      const rows = dy < 0 ? shape.slice(1).concat(0) : dy > 0 ? [0].concat(shape.slice(0, -1)) : shape;
      nudged.push(rows, rows.map(r => r << 1), rows.map(r => r >>> 1));
    }
    return match([shape]) ?? match(nudged);
  }

  function match(shapes) {
    const scored = templates.map(([number, rows]) => [number, Math.min(...shapes.map(s => {
      let d = 0;
      for (let i = 0; i < 16; i++) d += popcount(s[i] ^ rows[i]);
      return d;
    }))]);
    let best = scored[0];
    for (const s of scored) if (s[1] < best[1]) best = s;
    const other = Math.min(...scored.filter(s => s[0] !== best[0]).map(s => s[1]));
    // When two numbers look almost equally likely, leave the tile for the user. A shape
    // far from every template is accepted only when nothing else comes close.
    const clear = best[1] <= 40 ? other >= best[1] + 4 : best[1] <= 46 && other >= best[1] + 10;
    return clear ? best[0] : null;
  }

  /** Returns {table, rack}; a tile that could not be read is "?". */
  function recognize(data, width, height) {
    const isFace = (x, y) => {
      const i = (y * width + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
      const min = Math.min(r, g, b);
      return min > 188 && Math.max(r, g, b) - min < 40;
    };
    const div = (a, b) => Math.floor(a / b);

    // Cuts a band of face pixels into tiles.
    function split(x0, x1, y0, y1) {
      const boxes = [], h = y1 - y0 + 1;
      let from = null;
      for (let x = x0; x <= x1 + 1; x++) {
        let face = 0;
        if (x <= x1) for (let y = y0; y <= y1; y++) if (isFace(x, y)) face++;
        if (x <= x1 && face > div(h * 2, 5)) {
          if (from === null) from = x;
        } else if (from !== null) {
          const start = from, span = x - start;
          from = null;
          if (span < div(width, 45)) continue;
          const n = Math.max(1, Math.round(span / (h * 0.69)));
          for (let i = 0; i < n; i++) boxes.push({ x: start + div(i * span, n), y: y0, w: div(span, n), h });
        }
      }
      return boxes;
    }

    // Bounding boxes of the cream tile faces, adjacent tiles split apart.
    function tileBoxes() {
      const seen = new Uint8Array(width * height), stack = new Int32Array(width * height), boxes = [];
      for (let start = 0; start < width * height; start++) {
        if (seen[start] || !isFace(start % width, div(start, width))) continue;
        let size = 1, x0 = width, x1 = 0, y0 = height, y1 = 0;
        stack[0] = start;
        seen[start] = 1;
        const visit = (x, y) => {
          const p = y * width + x;
          if (!seen[p] && isFace(x, y)) { seen[p] = 1; stack[size++] = p; }
        };
        while (size) {
          const p = stack[--size], x = p % width, y = div(p, width);
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
          if (x > 0) visit(x - 1, y);
          if (x < width - 1) visit(x + 1, y);
          if (y > 0) visit(x, y - 1);
          if (y < height - 1) visit(x, y + 1);
        }
        const w = x1 - x0 + 1, h = y1 - y0 + 1;
        if (w < div(width, 45) || h < div(width, 30) || h > div(width, 8)) continue;
        // Rack tiles have a fixed height. Two rack rows overlap slightly and form one
        // blob, so read the top and the bottom band of a tall blob separately.
        const rackTile = div(width * 59, 1000);
        const bands = h > div(rackTile * 7, 5) ? [[y0, y0 + rackTile - 1], [y1 - rackTile + 1, y1]] : [[y0, y1]];
        for (const [top, bottom] of bands) {
          // A wide blob's bounds can cover a neighbor, so skip tiles already found.
          boxes.push(...split(x0, x1, top, bottom).filter(box => !boxes.some(o =>
            Math.abs(o.x + o.w / 2 - box.x - box.w / 2) < box.w / 2
            && Math.abs(o.y + o.h / 2 - box.y - box.h / 2) < box.h / 2)));
        }
      }
      return boxes;
    }

    // Top of the wooden rack: only the narrow margins at both ends are free of tiles.
    function rackTop() {
      const margins = [277, 716].map(m => [div(width * m, 1000), div(width * (m + 5), 1000)]);
      // Orange digits have the color of wood, so wood must go on for longer than a digit.
      const needed = div(width, 40);
      const runs = [0, 0];
      for (let y = div(height, 2); y < height; y++) {
        for (let side = 0; side < 2; side++) {
          const [from, to] = margins[side];
          let wood = 0;
          for (let x = from; x < to; x++) {
            const i = (y * width + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
            if (r > 150 && r - g > 20 && g - b > 20) wood++;
          }
          runs[side] = wood * 5 > (to - from) * 4 ? runs[side] + 1 : 0;
          if (runs[side] === needed) return y - needed + 1;
        }
      }
      return height;
    }

    const dark = (x, y) => {
      const i = (y * width + x) * 4;
      return Math.min(data[i], data[i + 1], data[i + 2]) < 140;
    };

    // The ink bounding box scaled to 16 rows, centered in 24 columns, one bit per cell.
    function glyph(x0, x1, y0, y1) {
      const cell = (y1 - y0 + 1) / 16;
      const left = (x0 + x1 + 1) / 2 - 12 * cell;
      const rows = [];
      for (let row = 0; row < 16; row++) {
        let bits = 0;
        for (let column = 0; column < 24; column++) {
          let ink = 0;
          for (let sample = 0; sample < 16; sample++) {
            const x = Math.trunc(left + (column + (sample % 4 + 0.5) / 4) * cell);
            const y = y0 + Math.trunc((row + (div(sample, 4) + 0.5) / 4) * cell);
            if (x >= x0 && x <= x1 && dark(x, y)) ink++;
          }
          if (ink >= 8) bits |= 1 << column;
        }
        rows.push(bits);
      }
      return rows;
    }

    // Color from the ink pixels, number by glyph template, joker by its tall emblem.
    function read(box) {
      const x0 = Math.trunc(box.x + box.w * 0.12), x1 = Math.trunc(box.x + box.w * 0.88);
      const y0 = Math.trunc(box.y + box.h * 0.06), y1 = Math.trunc(box.y + box.h * 0.68);
      let ix0 = width, ix1 = 0, iy0 = height, iy1 = 0, r = 0, g = 0, b = 0, count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          if (!dark(x, y)) continue;
          const i = (y * width + x) * 4;
          if (x < ix0) ix0 = x;
          if (x > ix1) ix1 = x;
          if (y < iy0) iy0 = y;
          if (y > iy1) iy1 = y;
          r += data[i]; g += data[i + 1]; b += data[i + 2];
          count++;
        }
      }
      if (count <= 15) return null;
      // The joker's emblem is a big round face.
      if (iy1 - iy0 > 0.4 * box.h) {
        const aspect = (ix1 - ix0) / (iy1 - iy0);
        return aspect > 0.8 && aspect < 1.25 ? 'J' : null;
      }
      r = div(r, count); g = div(g, count); b = div(b, count);
      const color = Math.max(r, g, b) - Math.min(r, g, b) < 45 ? 'k'
        : b > r ? 'b' : g - b > 25 && g * 100 > r * 45 ? 'o' : 'r';
      const number = numberFor(glyph(ix0, ix1, iy0, iy1));
      return number === null ? null : color + number;
    }

    const boxes = tileBoxes();
    const top = rackTop();
    const midY = box => box.y + box.h / 2;
    // A much taller blob on the table is a tile being dragged over another one.
    const heights = boxes.filter(b => Math.trunc(midY(b)) <= top).map(b => b.h).sort((a, b) => a - b);
    const usual = heights.length ? heights[heights.length >> 1] : height;
    const rows = [], rack = [], table = [];
    for (const box of boxes.slice().sort((a, b) => midY(a) - midY(b))) {
      const onRack = Math.trunc(midY(box)) > top;
      box.tile = (!onRack && box.h > usual * 1.15 ? null : read(box)) || '?';
      const last = rows.length && rows[rows.length - 1][0];
      if (onRack) rack.push(box.tile);
      else if (last && Math.abs(midY(last) - midY(box)) < box.h / 2) rows[rows.length - 1].push(box);
      else rows.push([box]);
    }
    for (const row of rows) {
      let previous = null;
      for (const box of row.sort((a, b) => a.x - b.x)) {
        if (previous && box.x - previous.x - previous.w < box.w * 0.4) table[table.length - 1].push(box.tile);
        else table.push([box.tile]);
        previous = box;
      }
    }
    const rank = t => (t === '?' ? 999 : t === 'J' ? 400 : 'rbok'.indexOf(t[0]) * 100 + +t.slice(1));
    rack.sort((a, b) => rank(a) - rank(b));
    return { table, rack };
  }

  /** Area-averaged copy of the pixels, `newWidth` wide. */
  function shrink(data, width, height, newWidth) {
    const k = width / newWidth, newHeight = Math.floor(height / k);
    const out = new Uint8ClampedArray(newWidth * newHeight * 4);
    for (let y = 0; y < newHeight; y++) {
      const top = y * k, bottom = Math.min((y + 1) * k, height);
      for (let x = 0; x < newWidth; x++) {
        const left = x * k, right = Math.min((x + 1) * k, width);
        let r = 0, g = 0, b = 0, area = 0;
        for (let sy = Math.floor(top); sy < bottom; sy++) {
          const h = Math.min(sy + 1, bottom) - Math.max(sy, top);
          for (let sx = Math.floor(left); sx < right; sx++) {
            const weight = h * (Math.min(sx + 1, right) - Math.max(sx, left)), i = (sy * width + sx) * 4;
            r += data[i] * weight; g += data[i + 1] * weight; b += data[i + 2] * weight;
            area += weight;
          }
        }
        const o = (y * newWidth + x) * 4;
        out[o] = r / area; out[o + 1] = g / area; out[o + 2] = b / area; out[o + 3] = 255;
      }
    }
    return { data: out, width: newWidth, height: newHeight };
  }

  /** Tiles left unread plus table sets that are not legal. */
  function problems(state, value) {
    return state.table.flat().concat(state.rack).filter(t => t === '?').length
      + state.table.filter(set => value(set) === null).length + (state.rack.length ? 0 : 1);
  }

  /** Fills the unread table tiles of `a` from `b` when both saw the same sets. */
  function merge(a, b) {
    const sameShape = a.table.length === b.table.length && a.table.every((set, i) => set.length === b.table[i].length);
    const unread = rack => rack.filter(t => t === '?').length;
    return {
      table: sameShape ? a.table.map((set, i) => set.map((t, j) => (t === '?' ? b.table[i][j] : t))) : a.table,
      rack: b.rack.length === a.rack.length && unread(b.rack) < unread(a.rack) ? b.rack : a.rack,
    };
  }

  /** Reads the picture, and again at smaller sizes while the read is not clean. */
  function read(data, width, height, value) {
    let state = recognize(data, width, height);
    for (const smaller of [1728, 1480]) {
      if (!problems(state, value)) break;
      const small = shrink(data, width, height, smaller);
      const next = recognize(small.data, small.width, small.height);
      const merged = merge(state, next);
      for (const candidate of [next, merged]) {
        if (problems(candidate, value) < problems(state, value) && candidate.rack.length >= state.rack.length) state = candidate;
      }
    }
    return state;
  }

  const api = { WIDTH, placement, recognize, read };
  if (typeof module !== 'undefined') module.exports = api; else root.Recognizer = api;
})(this);
