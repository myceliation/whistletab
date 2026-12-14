/* WhistleTab: render.js
   Draws the staff, the tab under it, the fretboard and chord boxes as SVG.
   Released under the Viral Public License. */
(function (root) {
  'use strict';
  var WT = root.WT = root.WT || {};
  var M = WT.music;
  var NS = 'http://www.w3.org/2000/svg';
  var SP = 10;          // distance between staff lines
  var TABSP = 13;       // distance between tab lines
  var STEM = 33;
  var SYMBOL_FONT = '"Segoe UI Symbol","DejaVu Sans","Arial Unicode MS","Noto Sans Symbols2",serif';

  function el(name, attrs, parent, text) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function line(p, x1, y1, x2, y2, w, extra) {
    var a = { x1: x1, y1: y1, x2: x2, y2: y2, stroke: 'currentColor', 'stroke-width': w || 1 };
    if (extra) for (var k in extra) a[k] = extra[k];
    return el('line', a, p);
  }
  function r2(n) { return Math.round(n * 100) / 100; }

  /* ---------- clefs and small symbols ---------- */

  function drawClef(g, kind, x, yTop, octaveMark) {
    var c = el('g', { transform: 'translate(' + x + ',' + yTop + ')', fill: 'none', stroke: 'currentColor',
      'stroke-width': 2.1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
    if (kind === 'bass') {
      el('path', { d: 'M 5 12 C 4 2, 19 0, 19 12 C 19 22, 11 30, 3 35' }, c);
      el('circle', { cx: 6, cy: 12, r: 2.6, fill: 'currentColor', stroke: 'none' }, c);
      el('circle', { cx: 24.5, cy: 5, r: 1.8, fill: 'currentColor', stroke: 'none' }, c);
      el('circle', { cx: 24.5, cy: 15, r: 1.8, fill: 'currentColor', stroke: 'none' }, c);
    } else {
      el('path', { d: 'M 13 32.5 C 10.3 32.5, 9.3 28.6, 12.4 27.2 C 16.6 25.4, 20.3 29, 19.8 33.2 ' +
        'C 19.2 37.8, 13.6 40.8, 9 38.4 C 3.2 35.4, 3.6 27.4, 8.8 21.4 C 12.8 16.8, 18.6 12.4, 18.2 5 ' +
        'C 18 0.2, 15.2 -4.4, 13.4 -2 C 10.8 1.4, 11.4 8, 12.4 14 L 16.2 46 C 17 52, 13 55, 9.8 52.6' }, c);
      el('circle', { cx: 10, cy: 51, r: 2.3, fill: 'currentColor', stroke: 'none' }, c);
    }
    if (octaveMark) el('text', { x: kind === 'bass' ? 8 : 9, y: kind === 'bass' ? 50 : 68, 'font-size': 10,
      'font-style': 'italic', 'font-family': 'Georgia,serif', fill: 'currentColor', stroke: 'none' }, c, '8');
  }

  function accidentalGlyph(g, alter, x, y) {
    var ch = alter === 1 ? '♯' : alter === -1 ? '♭' : alter === 0 ? '♮' : alter === 2 ? '×' : '♭♭';
    return el('text', { x: x, y: y + (alter === -1 ? 4.5 : 6), 'font-size': alter === -1 ? 19 : 17,
      'text-anchor': 'middle', 'font-family': SYMBOL_FONT, fill: 'currentColor' }, g, ch);
  }

  function drawRest(g, type, x, yTop) {
    var mid = yTop + 2 * SP;
    if (type === 'whole') return el('rect', { x: x - 6, y: yTop + SP, width: 12, height: 5, fill: 'currentColor' }, g);
    if (type === 'half') return el('rect', { x: x - 6, y: yTop + 2 * SP - 5, width: 12, height: 5, fill: 'currentColor' }, g);
    var a = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
    if (type === 'quarter') {
      a.d = 'M ' + (x - 3) + ' ' + (mid - 13) + ' L ' + (x + 3) + ' ' + (mid - 5) + ' L ' + (x - 2.5) + ' ' + (mid + 1) +
        ' L ' + (x + 3.5) + ' ' + (mid + 7) + ' C ' + (x - 3) + ' ' + (mid + 4) + ', ' + (x - 6) + ' ' + (mid + 10) + ', ' + x + ' ' + (mid + 14);
      return el('path', a, g);
    }
    var hooks = type === 'eighth' ? 1 : type === '16th' ? 2 : 3;
    var gg = el('g', {}, g);
    a['stroke-width'] = 1.7;
    for (var h = 0; h < hooks; h++) {
      var yy = mid - 5 + h * SP - (hooks > 1 ? 5 : 0);
      el('circle', { cx: x - 4 - h * 1.5, cy: yy, r: 2.5, fill: 'currentColor' }, gg);
      a.d = 'M ' + (x - 4 - h * 1.5) + ' ' + (yy + 1.5) + ' Q ' + (x + 1) + ' ' + (yy + 3) + ' ' + (x + 5 - h * 1.5) + ' ' + (yy - 3);
      el('path', a, gg);
    }
    a.d = 'M ' + (x + 5) + ' ' + (mid - 8 - (hooks > 1 ? 5 : 0)) + ' L ' + (x - 1 - hooks) + ' ' + (mid + 10 + (hooks > 2 ? 8 : 0));
    el('path', a, gg);
    return gg;
  }

  function flag(g, x, y, dir, n) {
    for (var i = 0; i < n; i++) {
      var yy = y + dir * i * 7;
      el('path', { d: dir > 0
        ? 'M ' + x + ' ' + yy + ' c 1 7, 9 9, 7 20 c 0 -7, -6 -9, -7 -12 z'
        : 'M ' + x + ' ' + yy + ' c 1 -7, 9 -9, 7 -20 c 0 7, -6 9, -7 12 z', fill: 'currentColor' }, g);
    }
  }

  /* ---------- the score ---------- */

  var SHARP_POS = [8, 5, 9, 6, 3, 7, 4], FLAT_POS = [4, 7, 3, 6, 2, 5, 1];
  var BEAMS = { eighth: 1, '16th': 2, '32nd': 3 };

  /* Draw a score into container.
     opts: { instrument, staff, tab, chords, letters, width }
     positions: from WT.tab.assign (or null for no tab).
     Every note carries data-ev = its event index, on a group with class "ev". */
  function score(container, sc, positions, opts) {
    opts = opts || {};
    container.textContent = '';
    var instr = opts.instrument || WT.tab.INSTRUMENTS[0];
    var showStaff = opts.staff !== false;
    var showTab = opts.tab !== false && !!positions;
    if (!showStaff && !showTab) showStaff = true;
    var showChords = opts.chords !== false;
    var showLetters = !!opts.letters;
    var nStr = instr.strings.length;
    var width = Math.max(320, Math.floor(opts.width || container.clientWidth || 900));
    var bass = instr.clef === 'bass';
    var ref = bass ? 18 : 30;
    var keyAcc = M.keyAccidentals(sc.key.fifths);
    var bars = M.measures(sc);
    var anyChord = showChords && sc.events.some(function (e) { return !!e.chord; });
    var compound = sc.time.den === 8 && sc.time.num % 3 === 0;
    var beatLen = compound ? 1.5 : (sc.time.den === 2 ? 2 : 1);

    // sizes and accidentals
    bars.forEach(function (bar) {
      var st = {}, w = 12;
      bar.items.forEach(function (it) {
        var anyAcc = false;
        it.notes = it.pitches.map(function (p) {
          var pn = M.pitchName(p, sc.key);
          var id = pn.step + pn.octave;
          var cur = (id in st) ? st[id] : (keyAcc[pn.step] || 0);
          var acc = null;
          if (cur !== pn.alter) { st[id] = pn.alter; if (!it.tiePrev) { acc = pn.alter; anyAcc = true; } }
          return { p: p, pos: pn.octave * 7 + 'CDEFGAB'.indexOf(pn.step) - ref, acc: acc,
            label: pn.step + M.accidentalText(pn.alter) };
        });
        it.w = 14 + 20 * Math.sqrt(it.d) + (anyAcc ? 9 : 0);
        if (showStaff === false) it.w = Math.max(it.w, 22);
        if (anyChord && it.chord) it.w = Math.max(it.w, it.chord.length * 8.5 + 8);
        w += it.w;
      });
      bar.w = w + 4;
      reachOfStems(bar);
    });

    /* Where each stem will end, in staff positions, using the same grouping as drawStems:
       a beamed group shares one direction and one beam height. */
    function reachOfStems(bar) {
      var groups = [], cur = null;
      bar.items.forEach(function (it) {
        if (!it.notes.length) { cur = null; return; }
        var sum = 0;
        it.lo = Infinity; it.hi = -Infinity;
        it.notes.forEach(function (n) { it.lo = Math.min(it.lo, n.pos); it.hi = Math.max(it.hi, n.pos); sum += n.pos; });
        it.avgPos = sum / it.notes.length;
        var beat = Math.floor((it.t + 1e-4) / beatLen);
        if (BEAMS[it.type] && cur && cur.beat === beat) cur.items.push(it);
        else if (BEAMS[it.type]) { cur = { beat: beat, items: [it] }; groups.push(cur); }
        else { cur = null; it.reach = it.avgPos >= 4 ? Math.min(it.lo - 7, 4) : Math.max(it.hi + 7, 4); }
      });
      groups.forEach(function (gr) {
        var avg = gr.items.reduce(function (a, it) { return a + it.avgPos; }, 0) / gr.items.length;
        var down = gr.items.length === 1 ? gr.items[0].avgPos >= 4 : avg >= 4;
        var reach = down ? Math.min.apply(null, gr.items.map(function (it) { return it.lo; })) - 7.6
          : Math.max.apply(null, gr.items.map(function (it) { return it.hi; })) + 7.6;
        if (gr.items.length === 1) reach = down ? Math.min(reach, 4) : Math.max(reach, 4);
        gr.items.forEach(function (it) { it.reach = reach - (down ? 2.8 : -2.8); });   // second and third beams
      });
    }

    // split into systems
    var margin = 8;
    var ksW = Math.abs(sc.key.fifths) * 9 + (sc.key.fifths ? 5 : 0);
    function headW(first) { return showStaff ? 38 + ksW + (first ? 22 : 0) + 4 : 30; }
    var systems = [], curSys = null;
    bars.forEach(function (bar) {
      var avail = width - 2 * margin - headW(systems.length === (curSys ? 1 : 0) && (!curSys || systems.length === 1));
      if (!curSys || (curSys.sum + bar.w > curSys.avail && curSys.bars.length)) {
        curSys = { bars: [], sum: 0, first: systems.length === 0 };
        curSys.avail = width - 2 * margin - headW(curSys.first);
        systems.push(curSys);
      }
      void avail;
      curSys.bars.push(bar); curSys.sum += bar.w;
    });
    if (!systems.length) { systems.push({ bars: [], sum: 0, first: true, avail: width - 2 * margin - headW(true) }); }

    var svg = el('svg', { xmlns: NS, width: width, 'class': 'wt-score', role: 'img',
      'aria-label': (sc.title || 'Score') + ': notes and tab' }, container);
    var y = 4, prevTie = null, lastSys = systems.length - 1;
    var tupletRuns = [];

    systems.forEach(function (sys, si) {
      var scale = sys.sum ? sys.avail / sys.sum : 1;
      if (si === lastSys && scale > 1.35) scale = systems.length > 1 ? 1.15 : Math.min(scale, 1.35);
      var minPos = 0, maxPos = 8, sysChord = false;
      sys.bars.forEach(function (b) { b.items.forEach(function (it) {
        if (it.chord) sysChord = true;
        if (!it.notes.length) return;
        // leave room for the stems as well as the noteheads
        minPos = Math.min(minPos, it.lo, it.reach);
        maxPos = Math.max(maxPos, it.hi, it.reach);
      }); });
      var g = el('g', { 'class': 'system' }, svg);
      var chordY = y + 15;
      var top = (anyChord && sysChord ? 22 : 6);
      var yTop, yBottom, tabTop, bottom, lettersY = 0;
      if (showStaff) {
        yTop = y + top + Math.max(16, (maxPos - 8) * 5 + 14);
        yBottom = yTop + 4 * SP;
        var below = Math.max(22, -minPos * 5 + 14);
        if (showLetters) { lettersY = yBottom + below + 8; below += 18; }
        tabTop = yBottom + below + 16;
        bottom = showTab ? tabTop + (nStr - 1) * TABSP + 24 : yBottom + below + 10;
      } else {
        tabTop = y + top + 8;
        if (showLetters) { lettersY = tabTop + (nStr - 1) * TABSP + 18; }
        bottom = tabTop + (nStr - 1) * TABSP + (showLetters ? 34 : 24);
      }
      var x0 = margin, x1 = x0 + headW(sys.first) + sys.sum * scale;
      var i, s;

      if (showStaff) {
        for (i = 0; i < 5; i++) line(g, x0, yTop + i * SP, x1, yTop + i * SP, 1, { 'class': 'staffline' });
        drawClef(g, bass ? 'bass' : 'treble', x0 + 4, yTop, instr.written === 12 && !bass);
        var kx = x0 + 40;
        for (i = 0; i < Math.abs(sc.key.fifths); i++) {
          var kp = (sc.key.fifths > 0 ? SHARP_POS[i] : FLAT_POS[i]) - (bass ? 2 : 0);
          accidentalGlyph(g, sc.key.fifths > 0 ? 1 : -1, kx + i * 9, yBottom - kp * 5);
        }
        if (sys.first) {
          var tx = x0 + 38 + ksW + 10;
          el('text', { x: tx, y: yTop + 18, 'font-size': 22, 'font-weight': 'bold', 'text-anchor': 'middle',
            'font-family': 'Georgia,"Times New Roman",serif', fill: 'currentColor' }, g, String(sc.time.num));
          el('text', { x: tx, y: yTop + 38, 'font-size': 22, 'font-weight': 'bold', 'text-anchor': 'middle',
            'font-family': 'Georgia,"Times New Roman",serif', fill: 'currentColor' }, g, String(sc.time.den));
        }
        line(g, x0, yTop, x0, showTab ? tabTop + (nStr - 1) * TABSP : yBottom, 1);
      }
      if (showTab) {
        for (s = 0; s < nStr; s++) line(g, x0, tabTop + s * TABSP, x1, tabTop + s * TABSP, 1, { 'class': 'tabline' });
        var th = (nStr - 1) * TABSP;
        ['T', 'A', 'B'].forEach(function (ch, ci) {
          el('text', { x: x0 + 13, y: tabTop + th / 2 + (ci - 1) * Math.min(15, th / 3.2) + 5, 'font-size': Math.min(15, th / 3),
            'font-weight': 'bold', 'text-anchor': 'middle', 'font-family': 'Georgia,serif', fill: 'currentColor' }, g, ch);
        });
        if (!showStaff) line(g, x0, tabTop, x0, tabTop + th, 1);
      }

      var x = x0 + headW(sys.first);
      sys.bars.forEach(function (bar, bi) {
        var bx = x + 12 * scale, laid = [];
        if (bar.index > 0 && bi === 0) el('text', { x: x0 + 2, y: (showStaff ? yTop : tabTop) - 6, 'font-size': 10,
          'font-family': 'Georgia,serif', fill: 'currentColor', opacity: 0.6 }, g, String(bar.index + (bars[0].pickup ? 0 : 1)));
        bar.items.forEach(function (it) {
          var w = it.w * scale;
          var cx = bx + Math.min(w * 0.42, 16) + (it.notes.some(function (n) { return n.acc !== null; }) ? 5 : 0);
          var grp = el('g', { 'class': 'ev' + (it.pitches.length ? '' : ' rest'), 'data-ev': it.ev }, g);
          el('rect', { x: bx, y: y, width: w, height: bottom - y, fill: 'transparent', 'class': 'hit' }, grp);
          var rec = { it: it, x: cx, grp: grp, sys: si };
          laid.push(rec);

          if (anyChord && it.chord) {
            // a bigger invisible target so a thumb can hit the name; the name itself can take the keyboard
            el('rect', { x: cx - 10, y: chordY - 19, width: it.chord.length * 9 + 12, height: 28, fill: 'transparent', 'class': 'chordhit', 'data-chord': it.chord }, g);
            el('text', { x: cx - 6, y: chordY, 'font-size': 14.5, 'font-weight': 'bold',
              'font-family': 'Verdana,Geneva,sans-serif', fill: 'currentColor', 'class': 'chordname', 'data-chord': it.chord,
              tabindex: 0, role: 'button', 'aria-label': it.chord + ' chord. Open all the ways to play it.' }, g,
              it.chord.replace(/#/g, '♯').replace(/([A-G])b/g, '$1♭'));
          }

          if (showStaff) {
            if (!it.notes.length) drawRest(grp, it.type, cx, yTop);
            else {
              var ys = it.notes.map(function (n) { return yBottom - n.pos * 5; });
              var avg = it.notes.reduce(function (a, n) { return a + n.pos; }, 0) / it.notes.length;
              rec.ys = ys; rec.avg = avg; rec.dir = avg >= 4 ? 1 : -1;      // 1 = stem down
              it.notes.forEach(function (n, ni) {
                var ny = ys[ni], lp;
                for (lp = -2; lp >= n.pos; lp -= 2) line(grp, cx - 10, yBottom - lp * 5, cx + 10, yBottom - lp * 5, 1.2);
                for (lp = 10; lp <= n.pos; lp += 2) line(grp, cx - 10, yBottom - lp * 5, cx + 10, yBottom - lp * 5, 1.2);
                if (n.acc !== null) accidentalGlyph(grp, n.acc, cx - 14, ny);
                var hollow = it.type === 'whole' || it.type === 'half';
                el('ellipse', { cx: cx, cy: ny, rx: 6.2, ry: 4.3, transform: 'rotate(-20 ' + cx + ' ' + ny + ')',
                  fill: hollow ? 'none' : 'currentColor', stroke: 'currentColor', 'stroke-width': hollow ? 1.7 : 0.5 }, grp);
                for (var dd = 0; dd < it.dots; dd++) el('circle', { cx: cx + 11 + dd * 5, cy: ny - (n.pos % 2 === 0 ? 4 : 0), r: 1.8, fill: 'currentColor' }, grp);
              });
              rec.yLow = Math.max.apply(null, ys); rec.yHigh = Math.min.apply(null, ys);
            }
            if (showLetters && it.notes.length && !it.tiePrev) el('text', { x: cx, y: lettersY, 'font-size': 11,
              'text-anchor': 'middle', 'font-family': 'Verdana,Geneva,sans-serif', fill: 'currentColor', 'class': 'letter' }, grp,
              it.notes.map(function (n) { return n.label; }).reverse().join(' '));
          } else if (showLetters && it.notes.length && !it.tiePrev) {
            el('text', { x: cx, y: lettersY, 'font-size': 11, 'text-anchor': 'middle',
              'font-family': 'Verdana,Geneva,sans-serif', fill: 'currentColor', 'class': 'letter' }, grp,
              it.notes.map(function (n) { return n.label; }).reverse().join(' '));
          }

          if (showTab && it.first && positions[it.ev]) {
            positions[it.ev].forEach(function (pp) {
              if (pp.tied) return;
              var ty = tabTop + (nStr - 1 - pp.s) * TABSP;
              var txt = String(pp.f);
              el('rect', { x: cx - txt.length * 4 - 1.5, y: ty - 6.5, width: txt.length * 8 + 3, height: 13, 'class': 'tabbg' }, grp);
              el('text', { x: cx, y: ty + 4.5, 'font-size': 13, 'font-weight': 'bold', 'text-anchor': 'middle',
                'font-family': 'Verdana,Geneva,sans-serif', fill: 'currentColor', 'class': 'fret' }, grp, txt);
            });
          } else if (showTab && it.first && it.pitches.length && !positions[it.ev]) {
            el('text', { x: cx, y: tabTop + (nStr - 1) * TABSP / 2 + 4, 'font-size': 12, 'text-anchor': 'middle',
              'font-family': 'Verdana,sans-serif', fill: 'currentColor', opacity: 0.6 }, grp, '?');
          }
          bx += w;
        });

        if (showStaff) drawStems(laid, yTop);
        // ties and triplet marks
        laid.forEach(function (rec) {
          var it = rec.it;
          if (showStaff && prevTie && it.notes.length && prevTie.pitches === it.pitches.join()) {
            rec.ys.forEach(function (ny, ni) {
              var sag = (prevTie.dir === 1 ? -1 : 1) * 7, py = prevTie.ys[ni];
              if (py === undefined) return;
              if (prevTie.sys === rec.sys) tieArc(g, prevTie.x + 8, py, rec.x - 8, ny, sag);
              else { tieArc(prevTie.g, prevTie.x + 8, py, prevTie.x + 24, py, sag); tieArc(g, rec.x - 24, ny, rec.x - 8, ny, sag); }
            });
          }
          prevTie = (it.tieNext && it.notes.length && rec.ys) ? { x: rec.x, ys: rec.ys, sys: rec.sys, dir: rec.dir, g: g, pitches: it.pitches.join() } : null;
          if (it.tuplet && showStaff) {
            var run = tupletRuns[tupletRuns.length - 1];
            if (!run || run.done || run.g !== g) { run = { g: g, recs: [], sum: 0, done: false }; tupletRuns.push(run); }
            run.recs.push(rec); run.sum += it.d;
            var whole = run.sum / (it.d * 3);
            if (Math.abs(whole - Math.round(whole)) < 1e-3 || run.recs.length >= 3 && Math.abs(run.sum - Math.round(run.sum)) < 1e-3) run.done = true;
          }
        });

        x += bar.w * scale;
        var lastBar = bar.index === bars.length - 1;
        if (showStaff) { line(g, x, yTop, x, yBottom, lastBar ? 1 : 1); if (lastBar) line(g, x + 4, yTop, x + 4, yBottom, 3); }
        if (showTab) { line(g, x, tabTop, x, tabTop + (nStr - 1) * TABSP, 1); if (lastBar) line(g, x + 4, tabTop, x + 4, tabTop + (nStr - 1) * TABSP, 3); }
      });
      y = bottom;
    });

    tupletRuns.forEach(function (run) {
      var xs = run.recs.map(function (r) { return r.x; });
      var up = run.recs.every(function (r) { return r.dir === 1 || r.dir === undefined; });
      var yy = up ? Math.min.apply(null, run.recs.map(function (r) { return r.yHigh === undefined ? 1e9 : r.yHigh; })) - 12
        : Math.min.apply(null, run.recs.map(function (r) { return r.stemEnd === undefined ? (r.yHigh || 0) : r.stemEnd; })) - 6;
      if (!isFinite(yy)) return;
      el('text', { x: (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2 + (up ? 0 : 5), y: yy, 'font-size': 12,
        'font-style': 'italic', 'text-anchor': 'middle', 'font-family': 'Georgia,serif', fill: 'currentColor' }, run.g, '3');
    });

    svg.setAttribute('height', Math.ceil(y + 4));
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + Math.ceil(y + 4));
    return svg;

    function tieArc(parent, xa, ya, xb, yb, sag) {
      var mx = (xa + xb) / 2, off = sag > 0 ? 6 : -6;
      el('path', { d: 'M ' + r2(xa) + ' ' + (ya + off) + ' Q ' + r2(mx) + ' ' + ((ya + yb) / 2 + off + sag) + ' ' + r2(xb) + ' ' + (yb + off),
        fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'class': 'tie' }, parent);
    }

    /* stems, flags and beams for the notes of one bar */
    function drawStems(laid, yTop) {
      var groups = [], cur = null;
      laid.forEach(function (rec) {
        var it = rec.it;
        var beamable = it.notes.length && BEAMS[it.type];
        var beat = Math.floor((it.t + 1e-4) / beatLen);
        if (beamable && cur && cur.beat === beat) cur.recs.push(rec);
        else if (beamable) { cur = { beat: beat, recs: [rec] }; groups.push(cur); }
        else cur = null;
        if (it.notes.length && !beamable && it.type !== 'whole') single(rec, 0);
      });
      groups.forEach(function (gr) {
        if (gr.recs.length === 1) { single(gr.recs[0], BEAMS[gr.recs[0].it.type]); return; }
        var avg = gr.recs.reduce(function (a, r) { return a + r.avg; }, 0) / gr.recs.length;
        var dir = avg >= 4 ? 1 : -1;
        var endY = dir === 1
          ? Math.max.apply(null, gr.recs.map(function (r) { return r.yLow; })) + STEM
          : Math.min.apply(null, gr.recs.map(function (r) { return r.yHigh; })) - STEM;
        gr.recs.forEach(function (r) {
          r.dir = dir; r.stemEnd = endY;
          var sx = r.x + (dir === 1 ? -5.6 : 5.6);
          r.sx = sx;
          line(r.grp, sx, dir === 1 ? r.yHigh : r.yLow, sx, endY, 1.3);
        });
        var first = gr.recs[0], last = gr.recs[gr.recs.length - 1];
        var parent = first.grp.parentNode;
        el('rect', { x: first.sx - 0.6, y: dir === 1 ? endY - 5 : endY, width: last.sx - first.sx + 1.2, height: 5, fill: 'currentColor', 'class': 'beam' }, parent);
        for (var lvl = 2; lvl <= 3; lvl++) {
          var by = dir === 1 ? endY - 5 - (lvl - 1) * 7 : endY + (lvl - 1) * 7;
          for (var i = 0; i < gr.recs.length; i++) {
            if (BEAMS[gr.recs[i].it.type] < lvl) continue;
            var j = i;
            while (j + 1 < gr.recs.length && BEAMS[gr.recs[j + 1].it.type] >= lvl) j++;
            var xa = gr.recs[i].sx, xb = gr.recs[j].sx;
            if (i === j) { if (i === 0) xb = xa + 8; else xa = xb - 8; }
            el('rect', { x: xa - 0.6, y: by, width: xb - xa + 1.2, height: 5, fill: 'currentColor', 'class': 'beam' }, parent);
            i = j;
          }
        }
      });
      function single(rec, flags) {
        var dir = rec.dir;
        var sx = rec.x + (dir === 1 ? -5.6 : 5.6);
        var from = dir === 1 ? rec.yHigh : rec.yLow;
        var end = dir === 1 ? rec.yLow + STEM : rec.yHigh - STEM;
        // long stems reach at least to the middle line
        var midY = yTop + 2 * SP;
        if (dir === 1 && end < midY) end = midY;
        if (dir === -1 && end > midY) end = midY;
        rec.stemEnd = end; rec.sx = sx;
        line(rec.grp, sx, from, sx, end, 1.3);
        if (flags) flag(rec.grp, sx, end, dir === 1 ? -1 : 1, flags);
      }
    }
  }

  /* ---------- fretboard ---------- */

  /* opts: { instrument, capo, lefty, frets, marks: [ { s, f, kind: 'now'|'used'|'alt', label } ] }
     f counts from the capo. */
  function fretboard(container, opts) {
    container.textContent = '';
    var instr = opts.instrument, capo = opts.capo || 0;
    var nStr = instr.strings.length;
    var nFrets = opts.frets || Math.min(instr.frets, 15);
    var FW = 48, SH = 24, padL = 46, padR = 14, padT = 16;
    var W = padL + nFrets * FW + padR, H = padT + (nStr - 1) * SH + 34;
    var lefty = !!opts.lefty;
    function X(v) { return lefty ? W - v : v; }
    var svg = el('svg', { xmlns: NS, viewBox: '0 0 ' + W + ' ' + H, width: W, 'class': 'wt-fretboard', role: 'img',
      'aria-label': 'Fretboard' + (lefty ? ', left-handed' : '') }, container);
    var top = padT, bottom = padT + (nStr - 1) * SH;
    el('rect', { x: Math.min(X(padL), X(padL + nFrets * FW)), y: top - 4, width: nFrets * FW, height: bottom - top + 8, 'class': 'neck' }, svg);
    var f, s;
    for (f = 0; f <= nFrets; f++) {
      line(svg, X(padL + f * FW), top - 4, X(padL + f * FW), bottom + 4, f === 0 ? 5 : 1.5, { 'class': f === 0 ? 'nut' : 'fretwire' });
      if (f > 0) el('text', { x: X(padL + (f - 0.5) * FW), y: bottom + 24, 'font-size': 11, 'text-anchor': 'middle',
        'font-family': 'Verdana,sans-serif', fill: 'currentColor', opacity: 0.7 }, svg, String(f));
    }
    [3, 5, 7, 9, 12, 15, 17, 19].forEach(function (m) {
      if (m > nFrets) return;
      var cx = X(padL + (m - 0.5) * FW), cy = (top + bottom) / 2;
      if (m === 12) { el('circle', { cx: cx, cy: cy - SH, r: 5, 'class': 'inlay' }, svg); el('circle', { cx: cx, cy: cy + SH, r: 5, 'class': 'inlay' }, svg); }
      else el('circle', { cx: cx, cy: cy, r: 5, 'class': 'inlay' }, svg);
    });
    for (s = 0; s < nStr; s++) {
      var sy = bottom - s * SH;
      line(svg, X(padL), sy, X(padL + nFrets * FW), sy, 1 + (nStr - 1 - s) * 0.35, { 'class': 'string' });
      el('text', { x: X(padL - 30), y: sy + 4, 'font-size': 12, 'text-anchor': 'middle', 'font-family': 'Verdana,sans-serif',
        fill: 'currentColor' }, svg, M.noteLabel(instr.strings[s] + capo, M.makeKey(0, 'major'), false));
    }
    if (capo > 0 && capo <= nFrets) {
      el('rect', { x: X(padL + (capo - 0.5) * FW) - 6, y: top - 9, width: 12, height: bottom - top + 18, rx: 5, 'class': 'capo' }, svg);
      el('text', { x: X(padL + (capo - 0.5) * FW), y: top - 12 + 9, 'font-size': 0 }, svg, '');
    }
    var order = { used: 0, alt: 1, now: 2 };
    (opts.marks || []).slice().sort(function (a, b) { return order[a.kind] - order[b.kind]; }).forEach(function (mk) {
      var af = mk.f + capo;
      if (af > nFrets || mk.s < 0 || mk.s >= nStr) return;
      var cx = mk.f === 0 ? X(padL - 11 + (capo ? (capo - 0.5) * FW + 11 : 0)) : X(padL + (af - 0.5) * FW);
      var cy = bottom - mk.s * SH;
      el('circle', { cx: cx, cy: cy, r: mk.kind === 'now' ? 10 : 8, 'class': 'mark ' + mk.kind }, svg);
      if (mk.label && mk.kind !== 'used') el('text', { x: cx, y: cy + 3.5, 'font-size': 9.5, 'font-weight': 'bold', 'text-anchor': 'middle',
        'font-family': 'Verdana,sans-serif', 'class': 'marktext ' + mk.kind }, svg, mk.label);
    });
    return svg;
  }

  /* ---------- chord box ---------- */

  /* shape: { frets: [..] } in string order, -1 = not played. opts: { lefty, label } */
  function chordBox(name, shape, opts) {
    opts = opts || {};
    var frets = shape.frets, nStr = frets.length;
    var fretted = frets.filter(function (f) { return f > 0; });
    var minF = fretted.length ? Math.min.apply(null, fretted) : 0;
    var maxF = fretted.length ? Math.max.apply(null, fretted) : 0;
    var base = maxF <= 4 ? 1 : minF;
    var rows = Math.max(4, maxF - base + 1);
    var SW = 15, FH = 19, padX = 16, padT = 42;
    var W = padX * 2 + (nStr - 1) * SW + 14, H = padT + rows * FH + 10;
    var svg = el('svg', { xmlns: NS, viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, 'class': 'wt-chordbox', role: 'img',
      'aria-label': name + ' chord: ' + frets.map(function (f) { return f < 0 ? 'x' : f; }).join(' ') });
    function X(i) { return padX + (opts.lefty ? nStr - 1 - i : i) * SW; }
    el('text', { x: padX + (nStr - 1) * SW / 2, y: 15, 'font-size': 15, 'font-weight': 'bold', 'text-anchor': 'middle',
      'font-family': 'Verdana,Geneva,sans-serif', fill: 'currentColor' }, svg,
      (opts.label || name).replace(/#/g, '♯').replace(/([A-G])b/g, '$1♭'));
    var i, r;
    for (i = 0; i < nStr; i++) line(svg, X(i), padT, X(i), padT + rows * FH, 1);
    for (r = 0; r <= rows; r++) line(svg, padX, padT + r * FH, padX + (nStr - 1) * SW, padT + r * FH, (r === 0 && base === 1) ? 4 : 1);
    if (base > 1) el('text', { x: padX + (nStr - 1) * SW + 7, y: padT + FH * 0.7, 'font-size': 11, 'font-family': 'Verdana,sans-serif',
      fill: 'currentColor' }, svg, base + 'fr');
    // one finger across several strings
    if (minF > 0) {
      var at = [];
      for (i = 0; i < nStr; i++) if (frets[i] === minF) at.push(i);
      var ok = at.length >= 2;
      if (ok) for (i = at[0]; i < nStr; i++) if (frets[i] === 0 || (frets[i] < 0 && i < at[at.length - 1])) ok = false;
      if (ok && fretted.length > 4) {      // only when four fingers are not enough
        var xa = Math.min(X(at[0]), X(at[at.length - 1])), xb = Math.max(X(at[0]), X(at[at.length - 1]));
        el('rect', { x: xa - 5.5, y: padT + (minF - base + 0.5) * FH - 5.5, width: xb - xa + 11, height: 11, rx: 5.5, fill: 'currentColor' }, svg);
      }
    }
    for (i = 0; i < nStr; i++) {
      var f = frets[i];
      if (f < 0) el('text', { x: X(i), y: padT - 7, 'font-size': 12, 'text-anchor': 'middle', 'font-family': 'Verdana,sans-serif', fill: 'currentColor' }, svg, '×');
      else if (f === 0) el('circle', { cx: X(i), cy: padT - 11, r: 4, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3 }, svg);
      else el('circle', { cx: X(i), cy: padT + (f - base + 0.5) * FH, r: 5.5, fill: 'currentColor' }, svg);
    }
    return svg;
  }

  WT.render = { score: score, fretboard: fretboard, chordBox: chordBox };
})(typeof window !== 'undefined' ? window : globalThis);
