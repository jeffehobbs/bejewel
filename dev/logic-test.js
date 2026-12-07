/*
 * bejewel — dev/logic-test.js
 * Headless engine tests. Run: node dev/logic-test.js
 */
'use strict';
var E = require('../engine.js');

var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

// Filler board: colors 2..6 via (r+2c)%5+2 — no runs, and never 0/1 so
// crafted cells (colors 0 and 1) stand out cleanly.
function baseBoard(seed) {
  var e = new E.Engine({ seed: seed == null ? 1234 : seed });
  for (var r = 0; r < e.rows; r++) {
    for (var c = 0; c < e.cols; c++) {
      e.debugSet(r, c, 2 + ((r + 2 * c) % 5), null);
    }
  }
  return e;
}
function isFull(e) {
  for (var r = 0; r < e.rows; r++) for (var c = 0; c < e.cols; c++) if (!e.gemAt(r, c)) return false;
  return true;
}
function isClean(e) { return e.findRuns().length === 0; }
function matrixStr(e) { return JSON.stringify(e.colorMatrix()); }
function clearKeys(step) {
  var s = {};
  (step.cells || []).forEach(function (cell) { s[cell.r + ',' + cell.c] = true; });
  return s;
}
function countColor(e, color) {
  var n = 0;
  for (var r = 0; r < e.rows; r++) for (var c = 0; c < e.cols; c++) {
    var g = e.gemAt(r, c);
    if (g && !g.special && g.color === color) n++;
  }
  return n;
}

console.log('--- bejewel engine tests ---');

// 1. Generation: full, clean, has moves (many seeds)
(function () {
  var bad = '';
  for (var s = 1; s <= 25; s++) {
    var e = new E.Engine({ seed: s });
    if (!isFull(e)) bad += 'seed ' + s + ' not full; ';
    if (!isClean(e)) bad += 'seed ' + s + ' has runs; ';
    if (!e.findMoves().length) bad += 'seed ' + s + ' no moves; ';
  }
  check('generated boards are full, clean, and playable', !bad, bad);
})();

// 2. Determinism: same seed + same moves => same boards
(function () {
  var a = new E.Engine({ seed: 777 }), b = new E.Engine({ seed: 777 });
  var same = matrixStr(a) === matrixStr(b);
  for (var i = 0; i < 10 && same; i++) {
    var mv = a.findMoves()[0];
    var ra = a.trySwap(mv.r1, mv.c1, mv.r2, mv.c2);
    var rb = b.trySwap(mv.r1, mv.c1, mv.r2, mv.c2);
    if (!ra.ok || !rb.ok || matrixStr(a) !== matrixStr(b)) { same = false; break; }
  }
  check('deterministic for a fixed seed', same);
})();

// 3. Invalid swap: rejected, board reverted
(function () {
  var e = baseBoard();
  // find an adjacent plain pair whose swap creates no run
  var pair = null;
  outer:
  for (var r = 0; r < 8; r++) for (var c = 0; c < 7; c++) {
    e.swapCells(r, c, r, c + 1);
    var bad = e.findRuns().length > 0;
    e.swapCells(r, c, r, c + 1);
    if (!bad) { pair = [r, c]; break outer; }
  }
  var before = matrixStr(e);
  var res = e.trySwap(pair[0], pair[1], pair[0], pair[1] + 1);
  check('non-matching swap rejected with reason nomatch', !res.ok && res.reason === 'nomatch', JSON.stringify(res.reason));
  check('board reverted after rejected swap', matrixStr(e) === before);
})();

// 4. Swap validation: adjacency + bounds
(function () {
  var e = baseBoard();
  check('non-adjacent swap rejected', e.trySwap(0, 0, 2, 1).reason === 'adjacency');
  check('out-of-bounds swap rejected', e.trySwap(-1, 0, 0, 0).reason === 'bounds');
  check('out-of-bounds swap rejected (other side)', e.trySwap(0, 7, 0, 8).reason === 'bounds');
})();

// 5. Valid match-3: scores, produces clear+fall steps, board stays sound
(function () {
  var e = baseBoard();
  e.debugSet(5, 1, 0, null); e.debugSet(5, 2, 0, null);
  e.debugSet(4, 3, 0, null); e.debugSet(5, 3, 1, null);
  check('setup board has no runs', isClean(e));
  var res = e.trySwap(4, 3, 5, 3);
  check('match-3 swap accepted', res.ok, JSON.stringify(res.reason));
  check('match-3 scores at least 3 gems', res.scoreGained >= 3 * E.GEM_POINTS, 'score=' + res.scoreGained);
  check('first step is clear', res.steps[0].type === 'clear' && res.steps[0].cells.length === 3);
  var fall = res.steps.filter(function (s) { return s.type === 'fall'; })[0];
  check('fall step present with moves/spawns', !!fall && fall.moves.length > 0 && fall.spawns.length > 0);
  check('board full after resolve', isFull(e));
  check('board clean after resolve', isClean(e));
})();

// 6. Gravity invariants
(function () {
  var e = baseBoard();
  e.debugSet(5, 1, 0, null); e.debugSet(5, 2, 0, null);
  e.debugSet(4, 3, 0, null); e.debugSet(5, 3, 1, null);
  var res = e.trySwap(4, 3, 5, 3);
  var fall = res.steps.filter(function (s) { return s.type === 'fall'; })[0];
  var okMove = fall.moves.every(function (m) { return m.toR > m.fromR && m.fromC === m.toC; });
  var okSpawn = fall.spawns.every(function (sp) { return sp.fromRow < 0; });
  check('falls move gems downward in-column', okMove);
  check('spawns enter from above the board', okSpawn);
})();

// 7. Match of 4 -> Flame Gem at the swap position (Wikipedia rule)
(function () {
  var e = baseBoard();
  e.debugSet(5, 1, 0, null); e.debugSet(5, 2, 0, null);
  e.debugSet(5, 4, 0, null); e.debugSet(5, 3, 1, null);
  e.debugSet(4, 3, 0, null);
  check('4-match setup clean before swap', isClean(e));
  var res = e.trySwap(4, 3, 5, 3);
  var clearStep = res.steps[0];
  var made = clearStep.created.filter(function (cr) { return cr.gem.special === E.FLAME; });
  check('4 in a row creates a Flame Gem', made.length === 1, JSON.stringify(clearStep.created));
  check('Flame Gem born at the swapped-into cell (5,3)', made[0] && made[0].r === 5 && made[0].c === 3);
  check('other 3 matched gems cleared', clearStep.cells.length === 3);
  check('board sound after flame cascade', isFull(e) && isClean(e));
})();

// 8. L / T / + shape -> Star Gem (Wikipedia rule)
(function () {
  var e = baseBoard();
  // horizontal (5,1..3) + vertical (3..5,3) intersecting at (5,3)
  e.debugSet(5, 1, 0, null); e.debugSet(5, 2, 0, null);
  e.debugSet(3, 3, 0, null); e.debugSet(4, 3, 0, null);
  e.debugSet(6, 3, 0, null); e.debugSet(5, 3, 1, null);
  check('L-shape setup clean before swap', isClean(e));
  var res = e.trySwap(6, 3, 5, 3);
  var clearStep = res.steps[0];
  var made = clearStep.created.filter(function (cr) { return cr.gem.special === E.STAR; });
  check('L/T/+ shape creates a Star Gem', made.length === 1, JSON.stringify(clearStep.created));
  check('Star Gem born at intersection (5,3)', made[0] && made[0].r === 5 && made[0].c === 3);
  check('4 non-pivot match cells cleared', clearStep.cells.length === 4);
  check('board sound after star cascade', isFull(e) && isClean(e));
})();

// 9. Match of 5 -> Hyper Cube (Wikipedia rule)
(function () {
  var e = baseBoard();
  // run (5,2..6) completed by swapping a gem into (5,4)
  e.debugSet(5, 2, 0, null); e.debugSet(5, 3, 0, null);
  e.debugSet(5, 5, 0, null); e.debugSet(5, 6, 0, null);
  e.debugSet(4, 4, 0, null); e.debugSet(5, 4, 1, null);
  check('5-match setup clean before swap', isClean(e));
  var res = e.trySwap(4, 4, 5, 4);
  var clearStep = res.steps[0];
  var made = clearStep.created.filter(function (cr) { return cr.gem.special === E.HYPER; });
  check('5 in a row creates a Hyper Cube', made.length === 1, JSON.stringify(clearStep.created));
  check('Hyper Cube born at the swapped-into cell (5,4)', made[0] && made[0].r === 5 && made[0].c === 4);
  check('4 non-pivot match cells cleared', clearStep.cells.length === 4);
  check('board sound after hyper cascade', isFull(e) && isClean(e));
})();

// 10. Blast areas per Wikipedia
(function () {
  var e = baseBoard();
  check('Flame blast = 3x3 (9 cells)', e.blastArea(3, 3, E.FLAME).length === 9);
  check('Flame blast clamps at edges (4 cells)', e.blastArea(0, 0, E.FLAME).length === 4);
  check('Star blast = full row + column (15 cells)', e.blastArea(3, 3, E.STAR).length === 15);
  check('Supernova blast = row + column + 3x3 (19 cells)', e.blastArea(3, 3, E.SUPERNOVA).length === 19);
  check('Supernova blast clamps at corner (16 cells)', e.blastArea(0, 0, E.SUPERNOVA).length === 16);
})();

// 11. 2x2 squares are NOT a match in Bejeweled 3
(function () {
  var e = baseBoard();
  e.debugSet(2, 2, 0, null); e.debugSet(2, 3, 0, null);
  e.debugSet(3, 2, 0, null); e.debugSet(3, 3, 0, null);
  check('2x2 square produces no runs', isClean(e));
  var res = e.trySwap(2, 2, 2, 3);
  check('swapping inside a 2x2 square is not a match', !res.ok && res.reason === 'nomatch');
})();

// 12. Specials are colorless: never color-matched, always swappable
(function () {
  var e = baseBoard();
  e.debugSet(4, 4, -1, E.STAR);
  e.debugSet(4, 2, 0, null); e.debugSet(4, 3, 0, null);
  check('specials do not join color runs', isClean(e));
  var res = e.trySwap(4, 4, 4, 5); // star + plain filler gem
  check('special can be swapped with any neighbor', res.ok, JSON.stringify(res.reason));
  check('special swap fires an activate step', res.steps[0].type === 'activate' && res.steps[0].activations[0].kind === E.STAR);
  var ks = clearKeys(res.steps[1]);
  var rowOk = true, colOk = true;
  for (var c = 0; c < 8; c++) if (!ks['4,' + c]) rowOk = false;   // star fired from (4,5): row 4
  for (var r = 0; r < 8; r++) if (!ks[r + ',5']) colOk = false;   // and column 5
  check('star fired from its NEW position (row 4 + col 5)', rowOk && colOk);
  check('board sound after star swap', isFull(e) && isClean(e));
})();

// 13. Hyper Cube swapped with a colored gem clears every gem of that color
(function () {
  var e = baseBoard();
  e.debugSet(4, 4, -1, E.HYPER);
  var targetColor = e.gemAt(4, 5).color;
  var expected = [];
  for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) {
    var g = e.gemAt(r, c);
    if (g && !g.special && g.color === targetColor) expected.push(r + ',' + c);
  }
  var res = e.trySwap(4, 4, 4, 5);
  check('hyper swap accepted', res.ok);
  check('hyper swap fires activate step', res.steps[0].type === 'activate' && res.steps[0].activations[0].kind === E.HYPER);
  var ks = clearKeys(res.steps[1]);
  var allCleared = expected.every(function (k) { return ks[k]; });
  check('hyper cube cleared all ' + expected.length + ' gems of color ' + targetColor, allCleared);
  check('board sound after hyper swap', isFull(e) && isClean(e));
})();

// 14. Hyper Cube + Hyper Cube destroys the whole board
(function () {
  var e = baseBoard();
  e.debugSet(4, 4, -1, E.HYPER); e.debugSet(4, 5, -1, E.HYPER);
  var res = e.trySwap(4, 4, 4, 5);
  check('double-hyper swap accepted', res.ok);
  var acts = res.steps[0].activations.filter(function (a) { return a.kind === E.HYPER; });
  check('both hyper cubes report activation', acts.length === 2);
  check('whole board (64 cells) cleared', res.steps[1].cells.length === 64, 'got ' + res.steps[1].cells.length);
  check('board full after double hyper', isFull(e));
})();

// 15. Hyper Cube caught in a blast detonates a random color
(function () {
  var e = baseBoard();
  e.debugSet(4, 4, -1, E.FLAME); e.debugSet(4, 6, -1, E.HYPER);
  var pre = {}; // snapshot board state the blast sees
  for (var r0 = 0; r0 < 8; r0++) for (var c0 = 0; c0 < 8; c0++) {
    var g0 = e.gemAt(r0, c0);
    pre[r0 + ',' + c0] = g0.special ? null : g0.color;
  }
  var res = e.trySwap(4, 4, 4, 5); // flame fires from (4,5); 3x3 catches hyper at (4,6)
  var acts = res.steps[0].activations;
  var kinds = acts.map(function (a) { return a.kind; }).sort().join('+');
  check('flame + chained hyper both activate', kinds === 'flame+hyper', kinds);
  var hyperAct = acts.filter(function (a) { return a.kind === E.HYPER; })[0];
  check('chained hyper reports a random color', hyperAct && hyperAct.color >= 0 && hyperAct.color <= 6);
  var ks = clearKeys(res.steps[1]);
  var allOfColor = true;
  for (var k in pre) {
    if (pre[k] === hyperAct.color && !ks[k]) allOfColor = false;
  }
  check('chained hyper cleared every gem of its color', allOfColor);
  check('board sound after chain', isFull(e) && isClean(e));
})();

// 16. Star blast chains into a caught Flame Gem
(function () {
  var e = baseBoard();
  e.debugSet(4, 4, -1, E.STAR); e.debugSet(4, 6, -1, E.FLAME);
  var res = e.trySwap(4, 4, 4, 5); // star fires from (4,5): row 4 catches flame at (4,6)
  var acts = res.steps[0].activations;
  var kinds = acts.map(function (a) { return a.kind; }).sort().join('+');
  check('star + chained flame both activate', kinds === 'flame+star', kinds);
  var ks = clearKeys(res.steps[1]);
  check('star cleared its row and column', ks['4,0'] && ks['4,7'] && ks['0,5'] && ks['7,5']);
  check('chained flame cleared its 3x3', ks['3,7'] && ks['5,7'] && ks['3,5']);
  check('board sound after chain', isFull(e) && isClean(e));
})();

// 17. Reshuffle keeps the gem pool (incl. specials), yields clean playable board
(function () {
  var e = new E.Engine({ seed: 4242 });
  e.debugSet(4, 4, -1, E.STAR);
  function poolSig() {
    var arr = [];
    for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) {
      var g = e.gemAt(r, c);
      arr.push(g.special ? 'S:' + g.special : 'c' + g.color);
    }
    return arr.sort().join(',');
  }
  var before = poolSig();
  var out = e.reshuffle();
  check('reshuffle returns shuffle or reset', out.type === 'shuffle' || out.type === 'reset', out.type);
  check('reshuffled board is full and clean', isFull(e) && isClean(e));
  check('reshuffled board has moves', e.findMoves().length > 0);
  check('gem pool preserved by reshuffle', poolSig() === before);
})();

// 18. Supernova Gem appears in long play (deterministic replay, seed 2)
(function () {
  var e = new E.Engine({ seed: 2 });
  var rng = E.makeRng(1002);
  var found = null;
  for (var i = 0; i < 400 && !found; i++) {
    var mv = e.findMoves();
    if (!mv.length) { e.reshuffle(); continue; }
    var pick = mv[Math.floor(rng() * mv.length)];
    var res = e.trySwap(pick.r1, pick.c1, pick.r2, pick.c2);
    if (!res.ok) { check('replay swap valid', false, res.reason); break; }
    res.steps.forEach(function (s) {
      (s.created || []).forEach(function (cr) {
        if (cr.gem.special === E.SUPERNOVA && !found) found = { i: i, cascade: s.cascade, r: cr.r, c: cr.c };
      });
    });
    if (!isFull(e) || !isClean(e)) { check('replay invariants', false, 'move ' + i); break; }
  }
  check('6-in-a-row cascade creates a Supernova Gem', !!found, 'not seen in 400 moves');
  if (found) check('supernova born mid-cascade (wave >= 2)', found.cascade >= 2, 'cascade ' + found.cascade);
})();

// 19. Long random simulation: invariants hold every move
(function () {
  var e = new E.Engine({ seed: 20261206 });
  var rng = E.makeRng(7);
  var bad = '', played = 0;
  for (var i = 0; i < 300; i++) {
    var mv = e.findMoves();
    if (!mv.length) { e.reshuffle(); continue; }
    var pick = mv[Math.floor(rng() * mv.length)];
    var res = e.trySwap(pick.r1, pick.c1, pick.r2, pick.c2);
    if (!res.ok) { bad += 'move ' + i + ' rejected (' + res.reason + '); '; break; }
    if (res.scoreGained <= 0) { bad += 'move ' + i + ' scored 0; '; break; }
    var t0 = res.steps[0].type;
    if (t0 !== 'clear' && t0 !== 'activate') { bad += 'move ' + i + ' bad first step ' + t0 + '; '; break; }
    played++;
    if (!isFull(e)) { bad += 'move ' + i + ' left a hole; '; break; }
    if (!isClean(e)) { bad += 'move ' + i + ' left runs unresolved; '; break; }
  }
  check('300-move simulation keeps every invariant', !bad, bad + '(played ' + played + ')');
})();

// 20. First-wave scoring formula + hint validity
(function () {
  var e = baseBoard(99);
  e.debugSet(5, 1, 0, null); e.debugSet(5, 2, 0, null);
  e.debugSet(4, 3, 0, null); e.debugSet(5, 3, 1, null);
  var res = e.trySwap(4, 3, 5, 3);
  check('first wave scores cells x GEM_POINTS (no cascade yet)', res.steps[0].score === 3 * E.GEM_POINTS && res.steps[0].cascade === 1, 'score=' + res.steps[0].score);
  var e2 = new E.Engine({ seed: 5 }); // generated boards always have moves
  var h = e2.hint();
  var moves = e2.findMoves();
  var valid = h && moves.some(function (m) { return m.r1 === h.r1 && m.c1 === h.c1 && m.r2 === h.r2 && m.c2 === h.c2; });
  check('hint returns a legal move', !!valid);
})();

console.log('---');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
