/* WhistleTab: chordpop.js
   The chord pop-up: every playable way to finger a chord, one at a time, with a drawn hand.
   Also the fingering rules and the reach check, which work without a page (see tests/chordpop.test.js).
   Released under the Viral Public License. */
(function (root) {
  'use strict';
  var WT = root.WT = root.WT || {};

  /* ---------- fingering ---------- */

  /* Which finger goes on which string.
     frets: one number per string, lowest string first. -1 = not played, 0 = open.
     Returns { ok, fingers: [0 | 1..4 | 'T' per string], barre: null | { finger: 1, fret, from, to }, count }.
     Rules: the lowest fret gets finger 1. Three or more strings on the lowest fret, with nothing lower
     or open between them, are barred by finger 1. Other fingers go in fret order, one finger to a
     string. Never more than 4 fingers. The thumb is used only when a fifth finger would be needed
     and the lowest string is fretted. */
  function fingering(frets) {
    var n = frets.length, i, fingers = [], fretted = [];
    for (i = 0; i < n; i++) { fingers.push(0); if (frets[i] > 0) fretted.push(i); }
    var res = { ok: true, fingers: fingers, barre: null, count: 0 };
    if (!fretted.length) return res;
    var minF = Infinity;
    fretted.forEach(function (s) { if (frets[s] < minF) minF = frets[s]; });
    var atMin = fretted.filter(function (s) { return frets[s] === minF; });
    var lo = atMin[0], hi = atMin[atMin.length - 1];
    var barreOk = atMin.length >= 2;
    for (i = lo; i <= hi && barreOk; i++) if (frets[i] === 0) barreOk = false;
    var useBarre = barreOk && (atMin.length >= 3 || fretted.length > 4);
    var thumb = -1, rest = fretted.slice();
    if (useBarre) {
      res.barre = { finger: 1, fret: minF, from: lo, to: hi };
      atMin.forEach(function (s) { fingers[s] = 1; });
      rest = fretted.filter(function (s) { return frets[s] !== minF; });
    }
    var used = (useBarre ? 1 : 0) + rest.length;
    if (used > 4) {
      if (fretted[0] === 0 && rest.indexOf(0) >= 0 && used - 1 <= 4) {
        thumb = 0;
        rest = rest.filter(function (s) { return s !== 0; });
        fingers[0] = 'T';
        used--;
      } else { res.ok = false; res.count = used; return res; }
    }
    rest.sort(function (a, b) { return frets[a] - frets[b] || a - b; });
    var next = useBarre ? 2 : 1;
    rest.forEach(function (s) { fingers[s] = next++; });
    res.count = used;
    res.ok = next - 1 <= 4;
    return res;
  }

  /* ---------- reach ---------- */

  var SCALE_MM = 648;
  var SIZES = { small: 70, medium: 85, large: 100 };
  var FLEX_MM = 15;
  function fretPos(n) { return SCALE_MM * (1 - Math.pow(2, -n / 12)); }
  /* Distance in mm between the lowest and the highest fretted note (finger 1 to finger 4). */
  function spanMm(frets) {
    var f = frets.filter(function (x) { return x > 0; });
    if (f.length < 2) return 0;
    return fretPos(Math.max.apply(null, f)) - fretPos(Math.min.apply(null, f));
  }
  function reachMm(size, stretch) { return (SIZES[size] || SIZES.medium) + (stretch === 'flexible' ? FLEX_MM : 0); }

  WT.chordpop = WT.chordpop || {};
  WT.chordpop.fingering = fingering;
  WT.chordpop.spanMm = spanMm;
  WT.chordpop.fretPos = fretPos;
  WT.chordpop.reachMm = reachMm;
  WT.chordpop.SIZES = SIZES;
  if (typeof module !== 'undefined' && module.exports) module.exports = WT.chordpop;
  if (typeof document === 'undefined') return;

  /* ---------- the pop-up ---------- */

  var NS = 'http://www.w3.org/2000/svg';
  function $(id) { return document.getElementById(id); }
  function make(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function svgEl(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) if (attrs.hasOwnProperty(k)) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function pretty(s) { return String(s).replace(/#/g, '♯').replace(/([A-G])b/g, '$1♭'); }

  var FINGER_NAME = { 1: 'index finger', 2: 'middle finger', 3: 'ring finger', 4: 'little finger', T: 'thumb' };
  var HAND_KEY = 'wt.hand';
  var hand = { size: 'medium', stretch: 'normal' };
  try {
    var saved = JSON.parse(localStorage.getItem(HAND_KEY) || '{}');
    if (SIZES[saved.size]) hand.size = saved.size;
    if (saved.stretch === 'flexible' || saved.stretch === 'normal') hand.stretch = saved.stretch;
  } catch (e) { /* no storage */ }
  function saveHand() { try { localStorage.setItem(HAND_KEY, JSON.stringify(hand)); } catch (e) { /* private mode */ } }

  var S = null;        // state while open: { name, cfg, all, list, hidden, index, showAll, opener }
  var ui = null;       // the elements

  function currentOptions() {
    var sel = $('sel-instr'), capo = $('sel-capo');
    return { instrument: WT.tab.instrument(sel ? sel.value : 'guitar'), capo: capo ? +capo.value : 0, openStrings: true };
  }
  function isLefty() { var c = $('chk-lefty'); return !!(c && c.checked); }

  /* Build the shape list for a chord: every shape, with its fingers and reach. */
  function collect(name) {
    var opts = currentOptions();
    var cs = WT.tab.chordShapes(name, opts, 40);
    var cfg = WT.tab.setup(opts);
    var limit = reachMm(hand.size, hand.stretch);
    var all = [];
    cs.shapes.forEach(function (sh) {
      var f = fingering(sh.frets);
      if (!f.ok) return;
      all.push({ frets: sh.frets, base: sh.base, fing: f, span: spanMm(sh.frets) });
    });
    return { opts: opts, cfg: cfg, shapeName: cs.shapeName, all: all, limit: limit };
  }
  function visibleList() {
    var limit = reachMm(hand.size, hand.stretch);
    var ok = [], hidden = 0;
    S.all.forEach(function (sh) { if (sh.span <= limit + 0.001) ok.push(sh); else hidden++; });
    S.hidden = hidden;
    S.list = S.showAll ? S.all : ok;
  }

  /* ---------- the drawing: board + hand ---------- */

  var FH = 42, ROWS = 5, PAD_T = 50, PAD_X = 46;
  var LEN = [[104, 68, 52], [112, 72, 54], [104, 68, 52], [86, 55, 42]];       // finger segment lengths
  var THUMB_LEN = [70, 50, 38];
  var WID = [14, 13, 12];
  var BEND = 0.97;                                                            // how far the last two segments reach, as a share of their length

  function geometry(nStr) {
    var SW = nStr > 6 ? 30 : 34;
    var W = PAD_X * 2 + (nStr - 1) * SW;
    return { SW: SW, W: Math.max(W, 270), H: 400, n: nStr, bx: (Math.max(W, 270) - (nStr - 1) * SW) / 2 };
  }
  function layoutShape(shape) {
    var fretted = shape.frets.filter(function (f) { return f > 0; });
    var minF = fretted.length ? Math.min.apply(null, fretted) : 1;
    var maxF = fretted.length ? Math.max.apply(null, fretted) : 1;
    return { base: maxF <= 5 ? 1 : minF, minF: minF, maxF: maxF };
  }

  /* Two-bone solve for a finger, then split the far bone into two segments.
     Returns the three segment angles (radians). */
  function solve(bx, by, tx, ty, L, sgn) {
    var L1 = L[0], L23 = (L[1] + L[2]) * BEND;
    var dx = tx - bx, dy = ty - by, d = Math.sqrt(dx * dx + dy * dy) || 1;
    var lo = Math.abs(L1 - L23) + 2, hi = L1 + L23 - 1;
    var dd = Math.max(lo, Math.min(hi, d));
    var ux = dx / d, uy = dy / d, px = -uy, py = ux;                         // px,py: to the right of the direction of travel
    var a = (L1 * L1 - L23 * L23 + dd * dd) / (2 * dd);
    var h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    var kx = bx + ux * a + px * h * sgn, ky = by + uy * a + py * h * sgn;    // the first joint
    var ex = bx + ux * dd, ey = by + uy * dd;                                // the fingertip (clamped to reach)
    var ddx = ex - kx, ddy = ey - ky, d2 = Math.sqrt(ddx * ddx + ddy * ddy) || 1;
    var vx = ddx / d2, vy = ddy / d2, qx = -vy, qy = vx;
    var a2 = (L[1] * L[1] - L[2] * L[2] + d2 * d2) / (2 * d2);
    var h2 = Math.sqrt(Math.max(0, L[1] * L[1] - a2 * a2));
    var jx = kx + vx * a2 + qx * h2 * sgn, jy = ky + vy * a2 + qy * h2 * sgn;  // the second joint
    return [Math.atan2(ky - by, kx - bx), Math.atan2(jy - ky, jx - kx), Math.atan2(ey - jy, ex - jx)];
  }
  function angleLerp(a, b, t) {
    var d = b - a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return a + d * t;
  }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  /* The hand as plain numbers. Digits 0..3 are fingers 1..4, digit 4 is the thumb. */
  function newHand(g) {
    var cx = g.W / 2, ds = [], i;
    for (i = 0; i < 5; i++) ds.push({ a: [-1.4, -1.0, -0.6], op: 0.5, front: i < 4, show: true });
    return { cx: cx, palmY: 250, digits: ds };
  }
  function baseOf(h, i) {
    if (i === 4) return { x: h.cx - 78, y: h.palmY + 52 };
    var dy = [6, 0, 4, 14][i];
    return { x: h.cx + (i - 1.5) * 38, y: h.palmY + dy };
  }
  function lenOf(i) { return i === 4 ? THUMB_LEN : LEN[i]; }

  /* Where each digit should end up for one shape. */
  function targetsFor(shape, g) {
    var lay = layoutShape(shape), n = shape.frets.length, tg = [];
    function X(s) { return g.bx + s * g.SW; }
    function Y(f) { return PAD_T + (f - lay.base + 0.5) * FH; }
    var f = shape.fing, i, bottom = 0;
    for (i = 0; i < n; i++) if (shape.frets[i] > 0) bottom = Math.max(bottom, Y(shape.frets[i]));
    var palmY = (bottom || PAD_T + 2 * FH) + 70;
    var h = { cx: g.W / 2, palmY: palmY };
    var digits = [];
    for (i = 0; i < 5; i++) digits.push(null);
    for (i = 0; i < n; i++) {
      var fg = f.fingers[i];
      if (!fg) continue;
      var d = fg === 'T' ? 4 : fg - 1;
      if (digits[d]) continue;                 // a barre: the finger sits on its first string
      digits[d] = { x: X(i), y: Y(shape.frets[i]) };
    }
    for (i = 0; i < 5; i++) {
      var b = baseOf(h, i);
      if (digits[i]) { tg.push({ x: digits[i].x, y: digits[i].y, op: 0.92, rest: false }); }
      else if (i === 4) tg.push({ x: b.x + 10, y: b.y - 40, op: 0.5, rest: true });
      else tg.push({ x: b.x + 2, y: b.y - 54, op: 0.5, rest: true });
    }
    return { palmY: palmY, tips: tg };
  }

  /* One drawing in the pop-up, with its animation. */
  function Board(container) {
    this.container = container;
    this.svg = null; this.h = null; this.raf = 0; this.parts = null; this.sig = '';
  }
  Board.prototype.build = function (nStr) {
    var g = this.g = geometry(nStr);
    this.container.textContent = '';
    var svg = this.svg = svgEl('svg', { xmlns: NS, viewBox: '0 0 ' + g.W + ' ' + g.H, 'class': 'cp-svg', role: 'img', 'aria-label': 'Chord diagram with a hand' }, this.container);
    this.layers = {
      palm: svgEl('g', {}, svg), thumbBack: svgEl('g', {}, svg), board: svgEl('g', {}, svg),
      fingers: svgEl('g', {}, svg), tips: svgEl('g', {}, svg)
    };
    this.h = newHand(g);
    var self = this;
    this.palm = svgEl('rect', { rx: 44, ry: 44, width: 176, height: 150, fill: '#ecd2b4', stroke: '#8a6a4a', 'stroke-width': 2, opacity: 0.8 }, this.layers.palm);
    this.parts = [];
    for (var i = 0; i < 5; i++) {
      var grp = svgEl('g', {}, this.layers.fingers), segs = [], k;
      var outline = [], fill = [];
      for (k = 0; k < 3; k++) outline.push(svgEl('line', { stroke: '#6b4a2e', 'stroke-linecap': 'round', 'stroke-width': WID[k] * (i === 4 ? 1.1 : 1) + 3 }, grp));
      for (k = 0; k < 3; k++) fill.push(svgEl('line', { stroke: '#f1cfa8', 'stroke-linecap': 'round', 'stroke-width': WID[k] * (i === 4 ? 1.1 : 1) }, grp));
      var tip = svgEl('g', {}, this.layers.tips);
      var circ = svgEl('circle', { r: 9.5, fill: '#fff6e8', stroke: '#6b4a2e', 'stroke-width': 1.5 }, tip);
      var txt = svgEl('text', { 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 'bold', 'font-family': 'Verdana,sans-serif', fill: '#1a1a1a', dy: 4 }, tip);
      this.parts.push({ grp: grp, outline: outline, fill: fill, tip: tip, txt: txt, circ: circ });
    }
    this.boardG = this.layers.board;
    this.drawHand();
  };
  Board.prototype.drawBoard = function (shape, cfg) {
    var g = this.g, n = g.n, lay = layoutShape(shape), lefty = isLefty(), self = this;
    var B = this.layers.board;
    B.textContent = '';
    function X(s) { var x = g.bx + s * g.SW; return lefty ? g.W - x : x; }
    var top = PAD_T, bot = PAD_T + ROWS * FH, i, r;
    svgEl('rect', { x: Math.min(X(0), X(n - 1)) - 8, y: top, width: (n - 1) * g.SW + 16, height: ROWS * FH, fill: '#fff', opacity: 0.55 }, B);
    for (i = 0; i < n; i++) svgEl('line', { x1: X(i), y1: top, x2: X(i), y2: bot, stroke: '#1a1a1a', 'stroke-width': 1.5 }, B);
    for (r = 0; r <= ROWS; r++) svgEl('line', { x1: Math.min(X(0), X(n - 1)), y1: top + r * FH, x2: Math.max(X(0), X(n - 1)), y2: top + r * FH,
      stroke: '#1a1a1a', 'stroke-width': (r === 0 && lay.base === 1) ? 5 : 1.5 }, B);
    var lblX = lefty ? Math.max(X(0), X(n - 1)) + 12 : Math.min(X(0), X(n - 1)) - 12;
    svgEl('text', { x: lblX, y: top + FH * 0.62, 'text-anchor': lefty ? 'start' : 'end', 'font-size': 13, 'font-family': 'Verdana,sans-serif', 'font-weight': 'bold', fill: '#1a1a1a' }, B).textContent = lay.base > 1 ? lay.base + 'fr' : '';
    for (i = 0; i < n; i++) {
      var f = shape.frets[i];
      var name = WT.tab.stringLabel(cfg.strings[i] - cfg.capo);
      svgEl('text', { x: X(i), y: bot + 18, 'text-anchor': 'middle', 'font-size': 10, 'font-family': 'Verdana,sans-serif', fill: '#555' }, B).textContent = name;
      if (f < 0) svgEl('text', { x: X(i), y: top - 9, 'text-anchor': 'middle', 'font-size': 16, 'font-family': 'Verdana,sans-serif', fill: '#1a1a1a' }, B).textContent = '×';
      else if (f === 0) svgEl('circle', { cx: X(i), cy: top - 14, r: 6, fill: 'none', stroke: '#1a1a1a', 'stroke-width': 2 }, B);
      else svgEl('circle', { cx: X(i), cy: top + (f - lay.base + 0.5) * FH, r: 6, fill: '#1a1a1a' }, B);
    }
    var b = shape.fing.barre;
    if (b) {
      var xa = Math.min(X(b.from), X(b.to)), xb = Math.max(X(b.from), X(b.to)), by = top + (b.fret - lay.base + 0.5) * FH;
      svgEl('rect', { x: xa - 8, y: by - 8, width: xb - xa + 16, height: 16, rx: 8, fill: '#1a1a1a', opacity: 0.85 }, B);
    }
    this.mirror = lefty;
  };
  Board.prototype.mx = function (x) { return this.mirror ? this.g.W - x : x; };
  /* Draw the hand from its current numbers. */
  Board.prototype.drawHand = function () {
    var h = this.h, g = this.g, i, k;
    this.palm.setAttribute('x', this.mx(h.cx) - 88);
    this.palm.setAttribute('y', h.palmY - 30);
    for (i = 0; i < 5; i++) {
      var d = h.digits[i], p = this.parts[i], b = baseOf(h, i), L = lenOf(i);
      var x = b.x, y = b.y, pts = [[x, y]];
      for (k = 0; k < 3; k++) { x += Math.cos(d.a[k]) * L[k]; y += Math.sin(d.a[k]) * L[k]; pts.push([x, y]); }
      for (k = 0; k < 3; k++) {
        var o = p.outline[k], f = p.fill[k];
        [o, f].forEach(function (ln) {
          ln.setAttribute('x1', this.mx(pts[k][0])); ln.setAttribute('y1', pts[k][1]);
          ln.setAttribute('x2', this.mx(pts[k + 1][0])); ln.setAttribute('y2', pts[k + 1][1]);
        }, this);
      }
      p.grp.setAttribute('opacity', d.op);
      p.tip.setAttribute('transform', 'translate(' + this.mx(pts[3][0]) + ',' + pts[3][1] + ')');
      p.tip.setAttribute('opacity', d.label ? Math.min(1, d.op + 0.05) : 0);
      p.txt.textContent = d.label || '';
      // the thumb rests behind the neck unless it is fretting a note
      var layer = (i === 4 && !d.label) ? this.layers.thumbBack : this.layers.fingers;
      if (p.grp.parentNode !== layer) layer.appendChild(p.grp);
    }
  };
  /* Move the hand to a shape. animate: tween over about 300 ms. */
  Board.prototype.show = function (shape, cfg, animate) {
    var g = this.g, tg = targetsFor(shape, g), h = this.h, self = this, i;
    this.drawBoard(shape, cfg);
    var from = { palmY: h.palmY, a: h.digits.map(function (d) { return d.a.slice(); }), op: h.digits.map(function (d) { return d.op; }) };
    var to = { palmY: tg.palmY, a: [], op: [], label: [] };
    var hh = { cx: h.cx, palmY: tg.palmY };
    for (i = 0; i < 5; i++) {
      var b = baseOf(hh, i);
      to.a.push(solve(b.x, b.y, tg.tips[i].x, tg.tips[i].y, lenOf(i), i < 2 || i === 4 ? -1 : 1));
      to.op.push(tg.tips[i].op);
      var fg = i === 4 ? 'T' : i + 1, lab = '';
      for (var s = 0; s < shape.fing.fingers.length; s++) if (shape.fing.fingers[s] === fg) lab = String(fg);
      to.label.push(lab);
    }
    if (this.raf) cancelAnimationFrame(this.raf);
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (i = 0; i < 5; i++) h.digits[i].label = to.label[i];
    function apply(t) {
      h.palmY = from.palmY + (to.palmY - from.palmY) * t;
      for (var j = 0; j < 5; j++) {
        var d = h.digits[j];
        for (var k = 0; k < 3; k++) d.a[k] = angleLerp(from.a[j][k], to.a[j][k], t);
        d.op = from.op[j] + (to.op[j] - from.op[j]) * t;
      }
      self.drawHand();
    }
    if (!animate || reduce) { apply(1); return; }
    var t0 = null;
    function frame(ts) {
      if (t0 === null) t0 = ts;
      var t = Math.min(1, (ts - t0) / 300);
      apply(ease(t));
      if (t < 1) self.raf = requestAnimationFrame(frame); else self.raf = 0;
    }
    this.raf = requestAnimationFrame(frame);
  };

  /* ---------- the dialog ---------- */

  function build() {
    var overlay = make('div', 'cp-overlay');
    overlay.hidden = true;
    var dlg = make('div', 'cp-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-labelledby', 'cp-title');
    dlg.tabIndex = -1;
    var head = make('div', 'cp-head');
    var title = make('h2', 'cp-title'); title.id = 'cp-title';
    var close = make('button', 'cp-close', 'Close'); close.type = 'button';
    head.appendChild(title); head.appendChild(close);

    var nav = make('div', 'cp-nav');
    var prev = make('button', '', '◀ Back'); prev.type = 'button'; prev.setAttribute('aria-label', 'Previous shape');
    var count = make('p', 'cp-count'); count.setAttribute('aria-live', 'polite');
    var next = make('button', '', 'Next ▶'); next.type = 'button'; next.setAttribute('aria-label', 'Next shape');
    nav.appendChild(prev); nav.appendChild(count); nav.appendChild(next);

    var stage = make('div', 'cp-stage');
    var empty = make('p', 'cp-empty'); empty.hidden = true;
    var info = make('p', 'cp-info');
    var thumbs = make('div', 'cp-thumbs'); thumbs.setAttribute('role', 'group'); thumbs.setAttribute('aria-label', 'All shapes of this chord');
    var notes = make('ol', 'cp-notes'); notes.setAttribute('aria-label', 'Strings of this shape');

    var set = make('fieldset', 'cp-set');
    var lg = make('legend', '', 'Your hand');
    var l1 = make('label'); l1.appendChild(document.createTextNode('Hand size '));
    var selSize = make('select'); [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']].forEach(function (o) { selSize.appendChild(new Option(o[1], o[0])); });
    l1.appendChild(selSize);
    var l2 = make('label'); l2.appendChild(document.createTextNode('Stretch '));
    var selStr = make('select'); [['normal', 'Normal'], ['flexible', 'Flexible']].forEach(function (o) { selStr.appendChild(new Option(o[1], o[0])); });
    l2.appendChild(selStr);
    var l3 = make('label', 'cp-check'); var chk = document.createElement('input'); chk.type = 'checkbox';
    l3.appendChild(chk); l3.appendChild(document.createTextNode(' Show shapes I can’t reach yet'));
    var hid = make('p', 'cp-hidden small'); hid.setAttribute('aria-live', 'polite');
    set.appendChild(lg); set.appendChild(l1); set.appendChild(l2); set.appendChild(l3); set.appendChild(hid);

    dlg.appendChild(head); dlg.appendChild(nav); dlg.appendChild(stage); dlg.appendChild(empty);
    dlg.appendChild(info); dlg.appendChild(thumbs); dlg.appendChild(notes); dlg.appendChild(set);
    overlay.appendChild(dlg);
    document.body.appendChild(overlay);

    ui = { overlay: overlay, dlg: dlg, title: title, close: close, prev: prev, next: next, count: count, stage: stage, empty: empty,
      info: info, thumbs: thumbs, notes: notes, selSize: selSize, selStr: selStr, chk: chk, hid: hid, board: new Board(stage) };

    close.addEventListener('click', closeIt);
    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) closeIt(); });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeIt(); });
    prev.addEventListener('click', function () { step(-1); });
    next.addEventListener('click', function () { step(1); });
    selSize.addEventListener('change', function () { hand.size = selSize.value; saveHand(); refreshList(); });
    selStr.addEventListener('change', function () { hand.stretch = selStr.value; saveHand(); refreshList(); });
    chk.addEventListener('change', function () { S.showAll = chk.checked; refreshList(); });
    dlg.addEventListener('keydown', onKey);
    // swipe
    var sx = 0, sy = 0, tracking = false;
    stage.addEventListener('touchstart', function (e) { if (e.touches.length !== 1) { tracking = false; return; } tracking = true; sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    stage.addEventListener('touchend', function (e) {
      if (!tracking || !e.changedTouches.length) return;
      tracking = false;
      var dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeIt(); return; }
    var tag = e.target && e.target.tagName;
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && tag !== 'SELECT' && tag !== 'INPUT') {
      e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1); return;
    }
    if (e.key === 'Tab') {
      var items = Array.prototype.filter.call(ui.dlg.querySelectorAll('button, select, input, [tabindex="0"]'), function (x) { return !x.disabled && x.offsetParent !== null; });
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ui.dlg)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  function step(d) {
    if (!S || !S.list.length) return;
    var n = S.list.length;
    go((S.index + d + n) % n, true);
  }

  function go(i, animate) {
    S.index = i;
    var sh = S.list[i], n = S.list.length;
    ui.count.textContent = 'Shape ' + (i + 1) + ' of ' + n;
    ui.prev.disabled = ui.next.disabled = n < 2;
    ui.board.show(sh, S.cfg, animate);
    var fr = sh.frets.filter(function (f) { return f > 0; });
    var lo = fr.length ? Math.min.apply(null, fr) : 0;
    var posText = !fr.length ? 'Open strings only.' : (lo <= 1 && Math.max.apply(null, fr) <= 4 ? 'Near the top of the neck, by the nut.' : 'Lowest finger on fret ' + lo + '.');
    if (S.opts.capo) posText += ' Frets count from the capo.';
    var limit = reachMm(hand.size, hand.stretch), reach = '';
    if (sh.span > 0) reach = ' The stretch is ' + Math.round(sh.span) + ' mm' + (sh.span > limit + 0.001 ? ', more than your ' + limit + ' mm. This shape is hard for your hand.' : ', and your hand reaches ' + limit + ' mm.');
    ui.info.textContent = posText + reach;
    var m = WT.music, key = m.makeKey(0, 'major');
    ui.notes.textContent = '';
    var nStr = sh.frets.length;
    for (var s = nStr - 1; s >= 0; s--) {
      var f = sh.frets[s], fg = sh.fing.fingers[s], label = 'String ' + (nStr - s) + ' (' + WT.tab.stringLabel(S.cfg.strings[s] - S.cfg.capo) + '): ';
      if (f < 0) label += 'do not play it.';
      else {
        label += pretty(m.noteLabel(S.cfg.strings[s] + f, key, false)) + ', ';
        label += f === 0 ? 'open string.' : 'fret ' + f + ', ' + (fg === 'T' ? 'thumb' : 'finger ' + fg + ' (' + FINGER_NAME[fg] + ')') + (sh.fing.barre && fg === 1 && sh.fing.barre.fret === f ? ', as a barre.' : '.');
      }
      ui.notes.appendChild(make('li', '', label));
    }
    Array.prototype.forEach.call(ui.thumbs.children, function (b, k) {
      b.classList.toggle('on', k === i);
      b.setAttribute('aria-current', k === i ? 'true' : 'false');
    });
    var cur = ui.thumbs.children[i];
    if (cur && cur.scrollIntoView && ui.thumbs.scrollWidth > ui.thumbs.clientWidth) {
      var left = cur.offsetLeft - (ui.thumbs.clientWidth - cur.offsetWidth) / 2;
      ui.thumbs.scrollLeft = Math.max(0, left);
    }
  }

  /* Redraw the list after the hand settings or the toggle change. */
  function refreshList() {
    var keep = S.list[S.index];
    visibleList();
    ui.selSize.value = hand.size; ui.selStr.value = hand.stretch; ui.chk.checked = S.showAll;
    ui.hid.textContent = S.hidden
      ? (S.showAll ? S.hidden + (S.hidden === 1 ? ' shape is' : ' shapes are') + ' shown that your hand may not reach.'
        : S.hidden + (S.hidden === 1 ? ' shape is' : ' shapes are') + ' hidden because they stretch too far for your hand.')
      : 'Every shape is within your reach.';
    ui.thumbs.textContent = '';
    S.list.forEach(function (sh, i) {
      var b = make('button', 'cp-thumb'); b.type = 'button';
      b.setAttribute('aria-label', 'Shape ' + (i + 1) + ': ' + sh.frets.map(function (f) { return f < 0 ? 'x' : f; }).join(' '));
      b.appendChild(WT.render.chordBox('', { frets: sh.frets }, { lefty: isLefty(), label: ' ' }));
      b.addEventListener('click', function () { go(i, true); });
      ui.thumbs.appendChild(b);
    });
    var has = S.list.length > 0;
    ui.stage.hidden = !has; ui.info.hidden = !has; ui.notes.hidden = !has; ui.thumbs.hidden = !has;
    ui.prev.disabled = ui.next.disabled = S.list.length < 2;
    ui.empty.hidden = has;
    if (!has) {
      ui.count.textContent = '';
      ui.empty.textContent = S.all.length ? 'No shape fits your hand yet. Turn on “Show shapes I can’t reach yet”, or pick a bigger hand size.' :
        'No easy shape was found for this chord on this instrument.';
      return;
    }
    if (!ui.board.svg || ui.board.g.n !== S.list[0].frets.length) ui.board.build(S.list[0].frets.length);
    var at = keep ? S.list.indexOf(keep) : -1;
    go(at >= 0 ? at : 0, false);
  }

  function open(name, opener) {
    if (!name || !WT.tab || !WT.chords.parse(name)) return;
    if (!ui) build();
    var c = collect(name);
    S = { name: name, opts: c.opts, cfg: c.cfg, all: c.all, list: [], hidden: 0, index: 0, showAll: false,
      opener: opener || document.activeElement };
    ui.title.textContent = pretty(name) + ' chord' + (c.opts.capo ? ' (capo ' + c.opts.capo + ', finger the ' + pretty(c.shapeName) + ' shape)' : '');
    ui.board.svg = null;                 // rebuild the drawing for this instrument
    ui.board.mirror = isLefty();
    ui.overlay.hidden = false;
    document.body.classList.add('cp-open');
    refreshList();
    ui.dlg.scrollTop = 0;
    ui.close.focus();
  }

  function closeIt() {
    if (!S) return;
    if (ui.board.raf) cancelAnimationFrame(ui.board.raf);
    ui.overlay.hidden = true;
    document.body.classList.remove('cp-open');
    var back = S.opener;
    S = null;
    if (back && document.body.contains(back) && back.focus) back.focus();
    else if ($('score')) $('score').focus();
  }

  WT.chordpop.open = open;
  WT.chordpop.close = closeIt;

  /* Tap or click any chord name or box that carries a data-chord. */
  function target(e) {
    return e.target && e.target.closest ? e.target.closest('[data-chord]') : null;
  }
  document.addEventListener('click', function (e) {
    var t = target(e);
    if (!t || (ui && ui.overlay.contains(t))) return;
    var name = t.getAttribute('data-chord');
    if (name) open(name, t.tagName.toLowerCase() === 'rect' ? (t.nextSibling || t) : t);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var t = target(e);
    if (!t || t !== document.activeElement) return;
    e.preventDefault();
    open(t.getAttribute('data-chord'), t);
  });
})(typeof window !== 'undefined' ? window : globalThis);
