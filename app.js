'use strict';
const $ = id => document.getElementById(id);
let state = null; // {table, rack} as read, possibly corrected by the player
let readTime = 0;

// Reading and solving run off the page's thread. Only the latest request is answered.
let worker = null, request = 0, onReply = null;

function ask(message, reply) {
  if (!worker) {
    worker = new Worker('worker.js');
    worker.onmessage = event => { if (event.data.id === request) onReply(event.data); };
    worker.onerror = () => {
      worker = null;
      $('status').textContent = '계산에 실패했어요. 다시 붙여넣어 주세요.';
    };
  }
  onReply = reply;
  worker.postMessage({ ...message, id: ++request });
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function tileNode(tile, mark = '', tag = 'span') {
  const kind = tile === 'J' ? 'joker' : tile === '?' ? 'unread' : tile[0];
  return el(tag, `tile ${kind} ${mark}`, tile === 'J' ? '조커' : tile === '?' ? '?' : tile.slice(1));
}

function rowNode(items) {
  const row = el('div', 'row');
  row.append(...items.map(([tile, mark]) => tileNode(tile, mark)));
  return row;
}

/** Marks as many of each tile as `left` holds, using them up. */
function marked(set, left, mark, other = '') {
  return set.map(t => {
    if (!(left.get(t) > 0)) return [t, other];
    left.set(t, left.get(t) - 1);
    return [t, mark];
  });
}

function showAnswer(solution, meld, first) {
  const out = $('answer');
  const title = (text, className) => out.append(el('h2', className, text));
  if (solution) {
    const all = solution.played.length === state.rack.length;
    out.append(el('h1', '', all ? `랙을 모두 비워요! (${solution.played.length}장)` : `${solution.played.length}장 내기`));
    out.append(rowNode(solution.played.map(t => [t, 'mine'])));
    const plan = Solver.plan(state.table, solution.table);
    const mine = Solver.counts(solution.played);
    // Extensions take their marks first: those tiles go onto sets that stay.
    let moved = false;
    const extensions = plan.extended.map(e => {
      const added = Solver.counts(e.added);
      return e.result.map(t => {
        if (!(added.get(t) > 0)) return [t, ''];
        added.set(t, added.get(t) - 1);
        if (mine.get(t) > 0) { mine.set(t, mine.get(t) - 1); return [t, 'mine']; }
        moved = true;
        return [t, 'moved'];
      });
    });
    let step = 0;
    if (plan.trimmed.length) {
      title(`${++step}. 빨간 타일 떼기`, 'warn');
      for (const t of plan.trimmed) out.append(rowNode(marked(t.old, Solver.counts(t.removed), 'remove')));
    }
    if (plan.takenApart.length) {
      title(`${++step}. 이 묶음 풀기`, 'warn');
      for (const set of plan.takenApart) out.append(rowNode(set.map(t => [t, ''])));
    }
    if (plan.created.length) {
      title(`${++step}. 새로 만들기`);
      for (const set of plan.created) out.append(rowNode(marked(set, mine, 'mine')));
    }
    if (extensions.length) {
      title(`${++step}. 붙여서 완성`);
      for (const set of extensions) out.append(rowNode(set));
    }
    out.append(el('p', 'legend', '노랑 = 내 타일' + (moved ? ' · 하늘색 = 옮겨 온 타일' : '')));
    const rest = state.rack.slice();
    for (const t of solution.played) rest.splice(rest.indexOf(t), 1);
    if (rest.length) {
      title(`남는 타일 ${rest.length}장`);
      out.append(rowNode(rest.map(t => [t, ''])));
    }
  } else {
    out.append(el('h1', '', first ? '30점이 안 돼요' : '낼 타일이 없어요'), el('p', '', '+ 를 눌러 한 장 가져가세요'));
  }
  if (!first) {
    title('첫 등록(30점) 전이라면', 'meld');
    if (meld) for (const set of meld.table.slice(state.table.length)) out.append(rowNode(set.map(t => [t, 'mine'])));
    else out.append(el('p', '', '아직 30점이 안 돼요. 한 장 가져가세요.'));
  }
}

/** Solves only when every tile is read and every set is legal. */
function update() {
  $('answer').replaceChildren();
  if (!state) return;
  renderBoard();
  const unread = state.table.flat().concat(state.rack).filter(t => t === '?').length;
  const bad = state.table.filter(set => Solver.value(set) === null).length;
  if (!state.rack.length || unread || bad) {
    $('status').textContent = !state.rack.length
      ? '내 타일을 찾지 못했어요. 게임 화면 전체가 보이는 스크린샷인지 확인하거나 아래에서 직접 넣어 주세요.'
      : `확실히 읽지 못해 답을 내지 않았어요. 아래에서 ${unread ? '? 타일' : '빨간 테두리 묶음'}을 고쳐 주세요.`;
    $('edit').open = true;
    return;
  }
  const started = performance.now();
  const first = $('first').checked;
  $('status').textContent = '푸는 중…';
  ask({ type: 'solve', state, first }, reply => {
    $('answer').replaceChildren();
    showAnswer(reply.solution, reply.meld, first);
    const seconds = ((readTime + performance.now() - started) / 1000).toFixed(2);
    $('status').textContent = `걸린 시간 ${seconds}초` + (reply.done ? '' : ' · 덜 옮기는 방법을 찾는 중…');
  });
}

/** `set` is a table index, `state.table.length` for a new set, or -1 for the rack. */
function renderBoard() {
  const board = $('board');
  board.replaceChildren();
  const addRow = (set, tiles) => {
    const row = el('div', 'row' + (set >= 0 && tiles.length && Solver.value(tiles) === null ? ' bad' : ''));
    tiles.forEach((tile, i) => {
      const button = tileNode(tile, '', 'button');
      button.onclick = () => pick(set, i);
      row.append(button);
    });
    const add = el('button', 'tile add', '+');
    add.onclick = () => pick(set, tiles.length);
    row.append(add);
    board.append(row);
  };
  board.append(el('h2', '', '내 타일'));
  addRow(-1, state.rack);
  board.append(el('h2', '', '테이블'));
  state.table.forEach((tiles, set) => addRow(set, tiles));
  board.append(el('p', 'hint', '새 묶음 추가'));
  addRow(state.table.length, []);
}

function pick(set, index) {
  const dialog = $('picker');
  dialog.replaceChildren();
  const tiles = set < 0 ? state.rack : state.table[set] || [];
  const choose = tile => {
    if (set >= 0 && !state.table[set]) state.table[set] = [];
    const target = set < 0 ? state.rack : state.table[set];
    if (tile === null) target.splice(index, 1); else target[index] = tile;
    state.table = state.table.filter(s => s.length);
    dialog.close();
    update();
  };
  const option = (tile, grid) => {
    const button = tileNode(tile, '', 'button');
    button.onclick = () => choose(tile);
    grid.append(button);
  };
  for (const color of Solver.COLORS) {
    const grid = el('div', 'grid');
    for (let n = 1; n <= 13; n++) option(color + n, grid);
    if (color === 'k') option('J', grid);
    dialog.append(grid);
  }
  const plain = (text, action) => {
    const button = el('button', 'plain', text);
    button.onclick = action;
    dialog.append(button);
  };
  if (index < tiles.length) plain('이 타일 지우기', () => choose(null));
  plain('닫기', () => dialog.close());
  dialog.showModal();
}

/** Reads a picture and shows the answer. Nothing is uploaded. */
async function load(blob) {
  state = null;
  request++; // drop answers for the previous picture
  $('answer').replaceChildren();
  $('edit').hidden = true;
  $('status').textContent = '읽는 중…';
  const started = performance.now();
  let pixels;
  try {
    const image = await createImageBitmap(blob);
    const place = Recognizer.placement(image.width, image.height);
    if (place.height > 2000) throw new Error('portrait');
    const canvas = document.createElement('canvas');
    canvas.width = place.width;
    canvas.height = place.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.fillStyle = '#000';
    context.fillRect(0, 0, place.width, place.height);
    context.drawImage(image, place.x, place.y, place.w, place.h);
    image.close();
    pixels = context.getImageData(0, 0, place.width, place.height);
  } catch {
    $('status').textContent = '사진을 읽지 못했어요. 가로 게임 화면 스크린샷인지 확인해 주세요.';
    return;
  }
  ask({ type: 'read', data: pixels.data, width: pixels.width, height: pixels.height }, reply => {
    state = reply.state;
    readTime = performance.now() - started;
    $('edit').hidden = false;
    $('edit').open = false;
    update();
  });
}

$('paste').onclick = async () => {
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find(t => t.startsWith('image/'));
      if (type) return load(await item.getType(type));
    }
    $('status').textContent = '클립보드에 사진이 없어요. 뒷면을 두 번 두드려 스크린샷을 먼저 복사해 주세요.';
  } catch {
    $('status').textContent = '붙여넣기가 허용되지 않았어요. 버튼을 누른 뒤 뜨는 "붙여넣기"를 눌러 주세요.';
  }
};
document.addEventListener('paste', event => {
  const file = [...event.clipboardData.files].find(f => f.type.startsWith('image/'));
  if (file) load(file);
});
$('file').onchange = event => {
  if (event.target.files[0]) load(event.target.files[0]);
  event.target.value = '';
};
$('first').onchange = update;

/** Solves a picture the Shortcut put in the address, then takes it out of the history. */
function loadFromAddress() {
  if (!location.hash.startsWith('#img=')) return;
  let bytes = null;
  try { bytes = Link.imageFromHash(location.hash); } catch { /* reported below */ }
  history.replaceState(null, '', location.pathname + location.search);
  if (bytes) load(new Blob([bytes], { type: bytes[0] === 0xff ? 'image/jpeg' : 'image/png' }));
  else $('status').textContent = '주소의 사진이 깨졌어요. 다시 두 번 두드리거나 붙여넣어 주세요.';
}
addEventListener('hashchange', loadFromAddress);
loadFromAddress();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
