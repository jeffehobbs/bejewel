/*
 * bejewel — engine.js
 * Pure match-3 logic for a Bejeweled 3 style game. No DOM, no timers.
 *
 * Special gem rules follow https://en.wikipedia.org/wiki/Bejeweled_3 :
 *   - 4 in a row             -> Flame Gem     (explodes in a 3x3 area)
 *   - L / T / + shape        -> Star Gem      (destroys its row and column)
 *   - 5 in a row             -> Hyper Cube    (swapping it clears one color)
 *   - 6+ in a row            -> Supernova Gem (row + column + 3x3 area)
 *
 * Special gems are colorless: they cannot be color-matched. They activate
 * by being swapped with any adjacent gem, or by being caught in another
 * special gem's blast (chain reactions).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.BejewelEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STAR = 'star', FLAME = 'flame', HYPER = 'hyper', SUPERNOVA = 'supernova';

  var GEM_POINTS = 20;        // per gem destroyed
  var CASCADE_CAP = 10;       // cascade multiplier cap
  var BONUS_FLAME = 150;      // creation bonuses
  var BONUS_STAR = 250;
  var BONUS_HYPER = 400;
  var BONUS_SUPERNOVA = 600;
  var BONUS_ACTIVATION = 100; // per chained special activation

  // mulberry32 seeded RNG — deterministic boards & refills per seed.
  function makeRng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function key(r, c) { return r * 1000 + c; }

  function Engine(opts) {
    opts = opts || {};
    this.seed = (opts.seed != null) ? (opts.seed >>> 0) : (Date.now() >>> 0);
    this.rng = makeRng(this.seed);
    this.rows = opts.rows || 8;
    this.cols = opts.cols || 8;
    this.numColors = opts.numColors || 7;
    this.grid = [];
    for (var r = 0; r < this.rows; r++) {
      var row = [];
      for (var c = 0; c < this.cols; c++) row.push(null);
      this.grid.push(row);
    }
    this.nextId = 1;
    this.fillBoard();
  }

  Engine.prototype.makeGem = function (color, special) {
    return { id: this.nextId++, color: color, special: special || null };
  };

  Engine.prototype.inBounds = function (r, c) {
    return r >= 0 && r < this.rows && c >= 0 && c < this.cols;
  };

  Engine.prototype.gemAt = function (r, c) {
    return this.inBounds(r, c) ? this.grid[r][c] : null;
  };

  Engine.prototype.swapCells = function (r1, c1, r2, c2) {
    var t = this.grid[r1][c1];
    this.grid[r1][c1] = this.grid[r2][c2];
    this.grid[r2][c2] = t;
  };
  // ---------- board construction ----------

  // Fill greedily so no horizontal/vertical run of 3 exists.
  Engine.prototype.fillBoard = function () {
    var ok = false;
    for (var attempt = 0; attempt < 60 && !ok; attempt++) {
      for (var r = 0; r < this.rows; r++) {
        for (var c = 0; c < this.cols; c++) {
          var safe = [];
          for (var col = 0; col < this.numColors; col++) {
            if (this._createsRun(r, c, col)) continue;
            safe.push(col);
          }
          if (!safe.length) safe = [0]; // practically unreachable with >=3 colors
          this.grid[r][c] = this.makeGem(safe[Math.floor(this.rng() * safe.length)], null);
        }
      }
      ok = this.findMoves().length > 0;
    }
    return ok;
  };

  // Would placing `color` at (r,c) complete a run of 3 with already-placed cells?
  Engine.prototype._createsRun = function (r, c, color) {
    var g = this.grid, n = 1, i;
    for (i = c - 1; i >= 0 && g[r][i] && g[r][i].color === color; i--) n++;
    if (n >= 3) return true;
    for (i = c + 1; i < this.cols && g[r][i] && g[r][i].color === color; i++) n++;
    if (n >= 3) return true;
    n = 1;
    for (i = r - 1; i >= 0 && g[i][c] && g[i][c].color === color; i--) n++;
    if (n >= 3) return true;
    for (i = r + 1; i < this.rows && g[i][c] && g[i][c].color === color; i++) n++;
    return n >= 3;
  };

  // All straight runs of 3+ same-colored (non-special) gems.
  // Returns [{ cells:[{r,c},...], dir:'h'|'v', color }]
  Engine.prototype.findRuns = function () {
    var runs = [], r, c, g = this.grid, run, len, gem;
    for (r = 0; r < this.rows; r++) {
      c = 0;
      while (c < this.cols) {
        gem = g[r][c];
        if (!gem || gem.special || gem.color < 0) { c++; continue; }
        len = 1;
        while (c + len < this.cols && g[r][c + len] && !g[r][c + len].special && g[r][c + len].color === gem.color) len++;
        if (len >= 3) {
          run = { cells: [], dir: 'h', color: gem.color };
          for (var i = 0; i < len; i++) run.cells.push({ r: r, c: c + i });
          runs.push(run);
        }
        c += len;
      }
    }
    for (c = 0; c < this.cols; c++) {
      r = 0;
      while (r < this.rows) {
        gem = g[r][c];
        if (!gem || gem.special || gem.color < 0) { r++; continue; }
        len = 1;
        while (r + len < this.rows && g[r + len][c] && !g[r + len][c].special && g[r + len][c].color === gem.color) len++;
        if (len >= 3) {
          run = { cells: [], dir: 'v', color: gem.color };
          for (var j = 0; j < len; j++) run.cells.push({ r: r + j, c: c });
          runs.push(run);
        }
        r += len;
      }
    }
    return runs;
  };

  // ---------- special-gem classification (Wikipedia / Bejeweled 3 rules) ----------
  // Runs that share a cell form one connected component (same color).
  //   longest run >= 6      -> Supernova
  //   longest run == 5      -> Hyper Cube
  //   component has 2+ runs -> Star Gem (L / T / + shape)
  //   longest run == 4      -> Flame Gem
  //   otherwise             -> nothing
  function classifyComponent(runs) {
    var maxLen = 0;
    for (var i = 0; i < runs.length; i++) maxLen = Math.max(maxLen, runs[i].cells.length);
    if (maxLen >= 6) return SUPERNOVA;
    if (maxLen === 5) return HYPER;
    if (runs.length >= 2) return STAR;
    if (maxLen === 4) return FLAME;
    return null;
  }

  Engine.prototype.buildComponents = function (runs) {
    var parent = [], i, j;
    for (i = 0; i < runs.length; i++) parent.push(i);
    function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    function union(a, b) { var ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; }
    var cellRuns = {};
    for (i = 0; i < runs.length; i++) {
      for (j = 0; j < runs[i].cells.length; j++) {
        var k = key(runs[i].cells[j].r, runs[i].cells[j].c);
        if (!cellRuns[k]) cellRuns[k] = [];
        cellRuns[k].push(i);
      }
    }
    for (var kk in cellRuns) {
      var list = cellRuns[kk];
      for (j = 1; j < list.length; j++) union(list[0], list[j]);
    }
    var groups = {};
    for (i = 0; i < runs.length; i++) {
      var root = find(i);
      if (!groups[root]) groups[root] = [];
      groups[root].push(runs[i]);
    }
    var out = [];
    for (var gk in groups) out.push(groups[gk]);
    return out;
  };

  // Choose where the new special gem appears: preferred swap cell first,
  // then an intersection cell (shared by 2+ runs), then the middle of the
  // longest run. Skips cells already claimed by another component.
  Engine.prototype.pickPivot = function (compRuns, preferred, claimed) {
    var cellCount = {}, i, j, cell, k;
    for (i = 0; i < compRuns.length; i++) {
      for (j = 0; j < compRuns[i].cells.length; j++) {
        cell = compRuns[i].cells[j];
        k = key(cell.r, cell.c);
        cellCount[k] = (cellCount[k] || 0) + 1;
      }
    }
    function usable(p) {
      return p && cellCount[key(p.r, p.c)] && !claimed[key(p.r, p.c)];
    }
    if (preferred) {
      for (i = 0; i < preferred.length; i++) if (usable(preferred[i])) return preferred[i];
    }
    var best = null, bestRuns = 0;
    for (var ck in cellCount) {
      if (claimed[ck]) continue;
      if (cellCount[ck] >= 2 && cellCount[ck] > bestRuns) { bestRuns = cellCount[ck]; best = ck; }
    }
    if (best != null) return { r: Math.floor(best / 1000), c: best % 1000 };
    var longest = compRuns[0];
    for (i = 1; i < compRuns.length; i++) if (compRuns[i].cells.length > longest.cells.length) longest = compRuns[i];
    var mid = longest.cells[Math.floor(longest.cells.length / 2)];
    if (!claimed[key(mid.r, mid.c)]) return mid;
    for (i = 0; i < longest.cells.length; i++) {
      cell = longest.cells[i];
      if (!claimed[key(cell.r, cell.c)]) return cell;
    }
    return null;
  };

  // ---------- moves / hints / reshuffle ----------

  // Every legal swap: any swap involving a special gem is always legal;
  // plain swaps (any colors) are legal only if they create a run.
  Engine.prototype.findMoves = function () {
    var moves = [], r, c, gem, neighbor;
    var dirs = [[0, 1], [1, 0]];
    for (r = 0; r < this.rows; r++) {
      for (c = 0; c < this.cols; c++) {
        gem = this.grid[r][c];
        if (!gem) continue;
        for (var d = 0; d < 2; d++) {
          var nr = r + dirs[d][0], nc = c + dirs[d][1];
          if (!this.inBounds(nr, nc)) continue;
          neighbor = this.grid[nr][nc];
          if (!neighbor) continue;
          if (gem.special || neighbor.special) {
            moves.push({ r1: r, c1: c, r2: nr, c2: nc });
            continue;
          }
          this.swapCells(r, c, nr, nc);
          var ok = this.findRuns().length > 0;
          this.swapCells(r, c, nr, nc);
          if (ok) moves.push({ r1: r, c1: c, r2: nr, c2: nc });
        }
      }
    }
    return moves;
  };

  Engine.prototype.hint = function () {
    var moves = this.findMoves();
    if (!moves.length) return null;
    return moves[Math.floor(this.rng() * moves.length)];
  };

  // Reshuffle all gems in place (keeping specials) until the board is clean
  // and has at least one move. Falls back to a fresh board.
  Engine.prototype.reshuffle = function () {
    var gems = [], origin = [], r, c, i, j, tmp;
    for (r = 0; r < this.rows; r++) {
      for (c = 0; c < this.cols; c++) {
        gems.push(this.grid[r][c]);
        origin.push({ r: r, c: c });
      }
    }
    for (var attempt = 0; attempt < 200; attempt++) {
      for (i = gems.length - 1; i > 0; i--) {
        j = Math.floor(this.rng() * (i + 1));
        tmp = gems[i]; gems[i] = gems[j]; gems[j] = tmp;
      }
      i = 0;
      for (r = 0; r < this.rows; r++) for (c = 0; c < this.cols; c++) this.grid[r][c] = gems[i++];
      if (!this.findRuns().length && this.findMoves().length > 0) {
        var moves = [];
        i = 0;
        for (r = 0; r < this.rows; r++) {
          for (c = 0; c < this.cols; c++) {
            var o = origin[i++];
            if (o.r !== r || o.c !== c) {
              moves.push({ fromR: o.r, fromC: o.c, toR: r, toC: c, gem: this.grid[r][c] });
            }
          }
        }
        return { type: 'shuffle', moves: moves };
      }
    }
    this.fillBoard();
    return { type: 'reset' };
  };

  // ---------- special gem blasts ----------

  // Cells destroyed by a special gem at (r,c). Hyper cubes are handled
  // separately (they clear a whole color, not an area).
  Engine.prototype.blastArea = function (r, c, kind) {
    var cells = [], seen = {}, rr, cc;
    function add(rr, cc) {
      if (!this.inBounds(rr, cc)) return;
      var k = key(rr, cc);
      if (seen[k]) return;
      seen[k] = true;
      cells.push({ r: rr, c: cc });
    }
    if (kind === FLAME) {
      for (rr = r - 1; rr <= r + 1; rr++) for (cc = c - 1; cc <= c + 1; cc++) add.call(this, rr, cc);
    } else if (kind === STAR || kind === SUPERNOVA) {
      for (cc = 0; cc < this.cols; cc++) add.call(this, r, cc);
      for (rr = 0; rr < this.rows; rr++) add.call(this, rr, c);
      if (kind === SUPERNOVA) {
        for (rr = r - 1; rr <= r + 1; rr++) for (cc = c - 1; cc <= c + 1; cc++) add.call(this, rr, cc);
      }
    }
    return cells;
  };

  // Given an initial set of doomed cells (keys), chain-detonate any special
  // gems caught in the blasts. Mutates clearSet; appends activation records
  // ({r,c,kind,color?}) to `chains`. `opts.protect` keys are never destroyed
  // or detonated (freshly created specials); `opts.activated` seeds the
  // already-fired set (for manually triggered swaps).
  Engine.prototype.expandChains = function (clearSet, chains, opts) {
    opts = opts || {};
    var protect = opts.protect || {};
    var activated = opts.activated || {};
    var self = this;
    var queue = [];
    clearSet.forEach(function (k) { queue.push([Math.floor(k / 1000), k % 1000]); });
    function addCell(rr, cc) {
      if (!self.inBounds(rr, cc)) return;
      if (!self.grid[rr][cc]) return;
      if (protect[key(rr, cc)]) return;
      clearSet.add(key(rr, cc));
      queue.push([rr, cc]);
    }
    while (queue.length) {
      var rc = queue.shift(), r = rc[0], c = rc[1], k = key(r, c);
      var gem = this.gemAt(r, c);
      if (!gem || !gem.special || protect[k] || activated[k]) continue;
      activated[k] = true;
      var act = { r: r, c: c, kind: gem.special };
      if (gem.special === HYPER) {
        // Hyper cube caught in a blast: detonates all gems of a random color.
        var color = Math.floor(this.rng() * this.numColors);
        act.color = color;
        for (var rr = 0; rr < this.rows; rr++) {
          for (var cc = 0; cc < this.cols; cc++) {
            var g2 = this.gemAt(rr, cc);
            if (g2 && g2.color === color) addCell(rr, cc);
          }
        }
      } else {
        var area = this.blastArea(r, c, gem.special);
        for (var i = 0; i < area.length; i++) addCell(area[i].r, area[i].c);
      }
      chains.push(act);
    }
    return chains;
  };

  // ---------- cascade resolution ----------

  // Resolve all cascades from the current board state. `preferred` is an
  // optional array of {r,c} cells (the swap cells of the triggering move)
  // where new special gems should be born. Returns {steps, score}.
  Engine.prototype.resolveSteps = function (preferred, startCascade) {
    var steps = [], totalScore = 0;
    var cascade = startCascade || 0;
    var pref = preferred || null;
    for (;;) {
      var runs = this.findRuns();
      if (!runs.length) break;
      cascade++;
      var comps = this.buildComponents(runs);
      var matchSet = {}, created = [], claimed = {};
      var self = this;
      comps.forEach(function (comp) {
        comp.forEach(function (run) {
          run.cells.forEach(function (cell) { matchSet[key(cell.r, cell.c)] = true; });
        });
        var kind = classifyComponent(comp);
        if (!kind) return;
        var pivot = self.pickPivot(comp, pref, claimed);
        if (!pivot) return;
        claimed[key(pivot.r, pivot.c)] = true;
        var gem = self.makeGem(-1, kind);
        created.push({ r: pivot.r, c: pivot.c, gem: gem });
      });
      // Doomed cells = matched cells minus the pivots that become specials.
      var clearSet = new Set();
      for (var mk in matchSet) if (!claimed[mk]) clearSet.add(Number(mk));
      var protect = {};
      created.forEach(function (cr) { protect[key(cr.r, cr.c)] = true; });
      var chains = [];
      this.expandChains(clearSet, chains, { protect: protect, activated: {} });
      // Remove doomed cells, then place the new special gems.
      var cells = [];
      clearSet.forEach(function (k) {
        var r = Math.floor(k / 1000), c = k % 1000;
        if (self.grid[r][c]) cells.push({ r: r, c: c, gem: self.grid[r][c] });
        self.grid[r][c] = null;
      });
      cells.sort(function (a, b) { return (a.r - b.r) || (a.c - b.c); });
      created.forEach(function (cr) { self.grid[cr.r][cr.c] = cr.gem; });
      var cascadeMult = Math.min(cascade, CASCADE_CAP);
      var bonus = 0;
      created.forEach(function (cr) {
        if (cr.gem.special === FLAME) bonus += BONUS_FLAME;
        else if (cr.gem.special === STAR) bonus += BONUS_STAR;
        else if (cr.gem.special === HYPER) bonus += BONUS_HYPER;
        else if (cr.gem.special === SUPERNOVA) bonus += BONUS_SUPERNOVA;
      });
      var waveScore = clearSet.size * GEM_POINTS * cascadeMult + bonus + chains.length * BONUS_ACTIVATION;
      totalScore += waveScore;
      steps.push({ type: 'clear', cells: cells, created: created, chains: chains, score: waveScore, cascade: cascade });
      steps.push(this.applyGravity());
      pref = null; // only the triggering swap places specials at its cells
    }
    return { steps: steps, score: totalScore };
  };

  // Drop survivors, refill from above. Returns a 'fall' step.
  Engine.prototype.applyGravity = function () {
    var moves = [], spawns = [];
    for (var c = 0; c < this.cols; c++) {
      var write = this.rows - 1, r;
      for (r = this.rows - 1; r >= 0; r--) {
        var gem = this.grid[r][c];
        if (!gem) continue;
        if (write !== r) {
          this.grid[write][c] = gem;
          this.grid[r][c] = null;
          moves.push({ fromR: r, fromC: c, toR: write, toC: c, gem: gem });
        }
        write--;
      }
      var spawnCount = write + 1;
      for (r = write; r >= 0; r--) {
        var g = this.makeGem(Math.floor(this.rng() * this.numColors), null);
        this.grid[r][c] = g;
        spawns.push({ r: r, c: c, gem: g, fromRow: r - spawnCount });
      }
    }
    return { type: 'fall', moves: moves, spawns: spawns };
  };

  // ---------- player moves ----------

  // Attempt to swap (r1,c1) with (r2,c2). Special gems may be swapped with
  // any adjacent gem (the swap always succeeds and fires the special).
  // Returns {ok:false, reason} or {ok:true, swap, steps, scoreGained}.
  Engine.prototype.trySwap = function (r1, c1, r2, c2) {
    if (!this.inBounds(r1, c1) || !this.inBounds(r2, c2)) return { ok: false, reason: 'bounds' };
    if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return { ok: false, reason: 'adjacency' };
    var a = this.gemAt(r1, c1), b = this.gemAt(r2, c2);
    if (!a || !b) return { ok: false, reason: 'empty' };
    var swapInfo = { a: { r: r1, c: c1 }, b: { r: r2, c: c2 } };
    var ga = a.special, gb = b.special;

    if (!ga && !gb) {
      this.swapCells(r1, c1, r2, c2);
      if (!this.findRuns().length) {
        this.swapCells(r1, c1, r2, c2);
        return { ok: false, reason: 'nomatch' };
      }
      var res = this.resolveSteps([swapInfo.a, swapInfo.b], 0);
      return { ok: true, swap: swapInfo, steps: res.steps, scoreGained: res.score };
    }

    // Special-gem swap: always legal. After the swap, gem `a` sits at
    // (r2,c2) and gem `b` at (r1,c1) — effects radiate from the NEW positions.
    this.swapCells(r1, c1, r2, c2);
    var chains = [];
    var clearSet = new Set();
    var activated = {};
    var self = this;
    function addCell(r, c) {
      if (self.inBounds(r, c) && self.grid[r][c]) clearSet.add(key(r, c));
    }
    function pushAct(r, c, kind, color) {
      var act = { r: r, c: c, kind: kind };
      if (color != null) act.color = color;
      chains.push(act);
      activated[key(r, c)] = true;
    }
    function fireArea(kind, r, c) {
      var area = self.blastArea(r, c, kind);
      for (var i = 0; i < area.length; i++) addCell(area[i].r, area[i].c);
    }

    if (ga === HYPER && gb === HYPER) {
      // Two hyper cubes: destroy the whole board.
      pushAct(r2, c2, HYPER);
      pushAct(r1, c1, HYPER);
      for (var rr = 0; rr < this.rows; rr++) for (var cc = 0; cc < this.cols; cc++) addCell(rr, cc);
    } else if (ga === HYPER || gb === HYPER) {
      var hyperIsA = ga === HYPER;
      var hr = hyperIsA ? r2 : r1, hc = hyperIsA ? c2 : c1; // hyper's new cell
      var partnerSpecial = hyperIsA ? gb : ga;
      var pr = hyperIsA ? r1 : r2, pc = hyperIsA ? c1 : c2; // partner's new cell
      pushAct(hr, hc, HYPER);
      addCell(hr, hc);
      if (partnerSpecial) {
        // Hyper swapped onto another special: that special fires here.
        pushAct(pr, pc, partnerSpecial);
        addCell(pr, pc);
        fireArea(partnerSpecial, pr, pc);
      } else {
        // Hyper swapped onto a colored gem: clear every gem of that color.
        var partner = hyperIsA ? this.gemAt(r1, c1) : this.gemAt(r2, c2);
        var targetColor = partner ? partner.color : -1;
        for (var r3 = 0; r3 < this.rows; r3++) {
          for (var c3 = 0; c3 < this.cols; c3++) {
            var g3 = this.gemAt(r3, c3);
            if (g3 && g3.color === targetColor) addCell(r3, c3);
          }
        }
      }
    } else {
      // Star / Flame / Supernova (one or both) with any gem: each special
      // fires from its new position; a plain partner gem is consumed too.
      if (ga) { pushAct(r2, c2, ga); fireArea(ga, r2, c2); }
      addCell(r2, c2);
      if (gb) { pushAct(r1, c1, gb); fireArea(gb, r1, c1); }
      addCell(r1, c1);
    }
    this.expandChains(clearSet, chains, { protect: {}, activated: activated });

    var steps = [];
    if (chains.length) steps.push({ type: 'activate', activations: chains });
    var cells = [];
    clearSet.forEach(function (k) {
      var r = Math.floor(k / 1000), c = k % 1000;
      if (self.grid[r][c]) cells.push({ r: r, c: c, gem: self.grid[r][c] });
      self.grid[r][c] = null;
    });
    cells.sort(function (x, y) { return (x.r - y.r) || (x.c - y.c); });
    var waveScore = clearSet.size * GEM_POINTS + chains.length * BONUS_ACTIVATION;
    steps.push({ type: 'clear', cells: cells, created: [], chains: chains, score: waveScore, cascade: 1 });
    steps.push(this.applyGravity());
    // Falls may create new matches: keep cascading.
    var more = this.resolveSteps(null, 1);
    for (var si = 0; si < more.steps.length; si++) steps.push(more.steps[si]);
    waveScore += more.score;
    return { ok: true, swap: swapInfo, steps: steps, scoreGained: waveScore };
  };

  // ---------- debug helpers ----------

  Engine.prototype.colorMatrix = function () {
    var out = [];
    for (var r = 0; r < this.rows; r++) {
      var row = [];
      for (var c = 0; c < this.cols; c++) {
        var gem = this.grid[r][c];
        row.push(!gem ? null : (gem.special ? 'S:' + gem.special : gem.color));
      }
      out.push(row);
    }
    return out;
  };

  Engine.prototype.debugSet = function (r, c, color, special) {
    this.grid[r][c] = this.makeGem(color, special || null);
  };

  return {
    Engine: Engine,
    STAR: STAR, FLAME: FLAME, HYPER: HYPER, SUPERNOVA: SUPERNOVA,
    GEM_POINTS: GEM_POINTS, CASCADE_CAP: CASCADE_CAP,
    BONUS_FLAME: BONUS_FLAME, BONUS_STAR: BONUS_STAR,
    BONUS_HYPER: BONUS_HYPER, BONUS_SUPERNOVA: BONUS_SUPERNOVA,
    BONUS_ACTIVATION: BONUS_ACTIVATION,
    makeRng: makeRng, key: key
  };
});
