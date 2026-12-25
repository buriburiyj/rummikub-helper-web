'use strict';
importScripts('glyphs.js', 'solver.js', 'recognize.js');

onmessage = event => {
  const { id, type } = event.data;
  if (type === 'read') {
    const { data, width, height } = event.data;
    postMessage({ id, state: Recognizer.read(data, width, height, Solver.value) });
    return;
  }
  const { state, first } = event.data;
  // Whether the initial meld is done cannot be seen on screen, so that case is solved too.
  // It only uses the rack, so it is quick.
  const meld = first ? null : Solver.solve(state, true);
  const solution = Solver.solve(state, first, 300, best => postMessage({ id, solution: best, meld, done: false }));
  postMessage({ id, solution, meld, done: true });
};
