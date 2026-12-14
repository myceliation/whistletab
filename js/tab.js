/* WhistleTab: tab.js
   Instruments and tunings, choosing a string and fret for every note, chord shapes,
   and plain-text tab.
   Released under the Viral Public License. */
(function (root) {
  'use strict';
  var WT = root.WT = root.WT || {};
  var M = WT.music, C = WT.chords;

  /* strings: open-string MIDI pitches, from the string drawn on the bottom tab line to the top one.
     written: how many semitones higher the staff is written than the instrument sounds.
     shapes: which chord-shape table fits this tuning (if any). */
  var INSTRUMENTS = [
    { id: 'guitar', name: 'Guitar, standard (E A D G B E)', strings: [40, 45, 50, 55, 59, 64], frets: 20, clef: 'treble', written: 12, shapes: 'guitar' },
    { id: 'guitar-dropd', name: 'Guitar, drop D (D A D G B E)', strings: [38, 45, 50, 55, 59, 64], frets: 20, clef: 'treble', written: 12 },
    { id: 'guitar-dadgad', name: 'Guitar, DADGAD', strings: [38, 45, 50, 55, 57, 62], frets: 20, clef: 'treble', written: 12 },
    { id: 'guitar-openg', name: 'Guitar, open G (D G D G B D)', strings: [38, 43, 50, 55, 59, 62], frets: 20, clef: 'treble', written: 12 },
    { id: 'guitar-opend', name: 'Guitar, open D (D A D F♯ A D)', strings: [38, 45, 50, 54, 57, 62], frets: 20, clef: 'treble', written: 12 },
    { id: 'guitar-eb', name: 'Guitar, half step down (E♭)', strings: [39, 44, 49, 54, 58, 63], frets: 20, clef: 'treble', written: 12 },
    { id: 'guitar7', name: 'Guitar, 7 strings (B E A D G B E)', strings: [35, 40, 45, 50, 55, 59, 64], frets: 22, clef: 'treble', written: 12 },
    { id: 'bass', name: 'Bass guitar (E A D G)', strings: [28, 33, 38, 43], frets: 20, clef: 'bass', written: 12 },
    { id: 'bass5', name: 'Bass guitar, 5 strings (B E A D G)', strings: [23, 28, 33, 38, 43], frets: 20, clef: 'bass', written: 12 },
    { id: 'ukulele', name: 'Ukulele (G C E A, high G)', strings: [67, 60, 64, 69], frets: 15, clef: 'treble', written: 0, shapes: 'ukulele' },
    { id: 'ukulele-lowg', name: 'Ukulele, low G', strings: [55, 60, 64, 69], frets: 15, clef: 'treble', written: 0, shapes: 'ukulele' },
    { id: 'baritone-uke', name: 'Baritone ukulele (D G B E)', strings: [50, 55, 59, 64], frets: 18, clef: 'treble', written: 12 },
    { id: 'mandolin', name: 'Mandolin or fiddle (G D A E)', strings: [55, 62, 69, 76], frets: 17, clef: 'treble', written: 0 },
    { id: 'banjo', name: 'Tenor banjo (C G D A)', strings: [48, 55, 62, 69], frets: 19, clef: 'treble', written: 12 }
  ];

  function instrument(id) {
    for (var i = 0; i < INSTRUMENTS.length; i++) if (INSTRUMENTS[i].id === id) return INSTRUMENTS[i];
    return INSTRUMENTS[0];
  }

  function setup(opts) {
    var instr = opts.instrument || INSTRUMENTS[0];
    var capo = Math.max(0, Math.min(12, opts.capo || 0));
    return {
      instr: instr, capo: capo,
      strings: instr.strings.map(function (s) { return s + capo; }),
      maxFret: instr.frets - capo,
      position: opts.position || 0,
      open: opts.openStrings !== false
    };
  }

  /* Every way to play a set of sounding pitches at once: [ [ {s,f,pitch}, ... ], ... ] */
  function fingerings(pitches, cfg) {
    var out = [];
    var sorted = pitches.slice().sort(function (a, b) { return a - b; });
    function rec(i, used, cur, lo, hi) {
      if (out.length > 400) return;
      if (i === sorted.length) { out.push(cur.slice()); return; }
      var p = sorted[i];
      for (var s = 0; s < cfg.strings.length; s++) {
        if (used[s]) continue;
        var f = p - cfg.strings[s];
        if (f < 0 || f > cfg.maxFret) continue;
        var nlo = lo, nhi = hi;
        if (f > 0) {
          nlo = Math.min(lo, f); nhi = Math.max(hi, f);
          if (nhi - nlo > 4) continue;
        }
        used[s] = true; cur.push({ s: s, f: f, pitch: p });
        rec(i + 1, used, cur, nlo, nhi);
        cur.pop(); used[s] = false;
      }
    }
    rec(0, {}, [], 99, 0);
    return out;
  }

  /* Candidates for one event. If a chord cannot be played, inner notes are dropped
     until it can (the top note, the melody, is kept). */
  function candidates(pitches, cfg) {
    var ps = pitches.slice().sort(function (a, b) { return a - b; });
    if (ps.length > cfg.strings.length) ps = ps.slice(0, 1).concat(ps.slice(ps.length - cfg.strings.length + 1));
    var reduced = false;
    while (ps.length) {
      var fs = fingerings(ps, cfg);
      if (fs.length) return { list: fs, reduced: reduced };
      if (ps.length === 1) break;
      ps.splice(ps.length > 2 ? 1 : 0, 1);
      reduced = true;
    }
    return { list: [], reduced: reduced };
  }

  /* Choose a string and fret for every event by finding the path with the least hand movement.
     opts: { instrument, capo, position (preferred fret, 0 = lowest), openStrings }
     Returns { positions: [ null | [ {s,f,pitch} ] ], cost, missing, reduced }
     positions is parallel to score.events; pitch is the written pitch. */
  function assign(score, opts) {
    var cfg = setup(opts || {});
    var written = cfg.instr.written;
    var n = score.events.length;
    var positions = new Array(n), missing = 0, reducedCount = 0;
    var layers = [], layerEv = [];
    var MAXP = Math.max(1, cfg.maxFret - 2);

    for (var i = 0; i < n; i++) {
      var e = score.events[i];
      positions[i] = null;
      if (!e.pitches.length) continue;
      var prev = score.events[i - 1];
      if (prev && prev.tie && prev.pitches.join() === e.pitches.join()) { positions[i] = 'tied'; continue; }
      var c = candidates(e.pitches.map(function (p) { return p - written; }), cfg);
      if (!c.list.length) { missing++; continue; }
      if (c.reduced) reducedCount++;
      var states = [];
      c.list.forEach(function (cand) {
        var lo = 99, hi = 0, opens = 0, sum = 0;
        cand.forEach(function (x) { if (x.f > 0) { lo = Math.min(lo, x.f); hi = Math.max(hi, x.f); sum += x.f; } else opens++; });
        var base = sum * 0.02 + (cfg.open ? (cfg.position ? opens * 0.3 : -opens * 0.1) : opens * 3);
        // a single-note tune down on the two thickest strings sounds muddy: prefer it higher up
        if (cand.length === 1 && cfg.strings.length >= 5 && cfg.instr.clef !== 'bass' && cand[0].pitch < cfg.strings[0] + 10) base += 0.3;
        if (hi === 0) {
          for (var P = 1; P <= MAXP; P++) states.push({ cand: cand, P: P, cost: base, free: true });
        } else {
          for (var P2 = Math.max(1, hi - 4); P2 <= lo; P2++) {
            var cost = base + (hi - P2 === 4 ? 1.5 : 0);
            cost += cfg.position ? 0.4 * Math.abs(P2 - cfg.position) : 0.12 * (P2 - 1);
            states.push({ cand: cand, P: P2, cost: cost, free: false });
          }
        }
      });
      layers.push(states); layerEv.push(i);
    }

    function trans(a, b) {
      var shift = Math.abs(a.P - b.P);
      var cst = shift ? 1.2 + 0.5 * shift : 0;
      if (a.cand.length === 1 && b.cand.length === 1) {
        var x = a.cand[0], y = b.cand[0];
        var ds = Math.abs(x.s - y.s);
        if (ds > 1) cst += 0.15 * (ds - 1);
        if (x.pitch === y.pitch && (x.s !== y.s || x.f !== y.f)) cst += 1;
      }
      return cst;
    }

    var total = 0;
    if (layers.length) {
      var best = [], back = [], L, k, j;
      best[0] = layers[0].map(function (s) { return s.cost + (s.free && !cfg.position ? 0.12 * (s.P - 1) : 0); });
      back[0] = layers[0].map(function () { return -1; });
      for (L = 1; L < layers.length; L++) {
        best[L] = []; back[L] = [];
        for (k = 0; k < layers[L].length; k++) {
          var bv = 1e18, bj = -1;
          for (j = 0; j < layers[L - 1].length; j++) {
            var v = best[L - 1][j] + trans(layers[L - 1][j], layers[L][k]);
            if (v < bv) { bv = v; bj = j; }
          }
          best[L][k] = bv + layers[L][k].cost; back[L][k] = bj;
        }
      }
      var last = layers.length - 1, bk = 0;
      for (k = 1; k < layers[last].length; k++) if (best[last][k] < best[last][bk]) bk = k;
      total = best[last][bk];
      for (L = last; L >= 0; L--) {
        positions[layerEv[L]] = layers[L][bk].cand.map(function (x) {
          return { s: x.s, f: x.f, pitch: x.pitch + written };
        });
        bk = back[L][bk];
      }
    }
    for (i = 0; i < n; i++) if (positions[i] === 'tied') positions[i] = positions[i - 1] ? positions[i - 1].map(function (x) {
      return { s: x.s, f: x.f, pitch: x.pitch, tied: true };
    }) : null;
    return { positions: positions, cost: total + missing * 50, missing: missing, reduced: reducedCount };
  }

  /* Best whole-octave shift for a score on an instrument: the one that keeps every note
     on the neck and needs the least movement. Returns the shift in octaves. */
  function autoOctave(score, opts) {
    var best = 0, bestCost = Infinity;
    for (var sh = -4; sh <= 4; sh++) {
      var r = assign(M.transpose(score, sh * 12), opts);
      var cost = r.cost + Math.abs(sh) * 0.01 + r.reduced * 5;
      if (cost < bestCost - 1e-9) { bestCost = cost; best = sh; }
    }
    return best;
  }

  /* ---------- chord shapes ---------- */

  /* How easy a shape is to play (lower cost = easier), and whether it meets the rules
     for a good shape: enough strings, no muted string in the middle, every needed note,
     root in the bass on 5- and 6-string instruments, a 4-fret stretch at most, 4 fingers at most. */
  function rateShape(frets, strings, chord) {
    var tones = C.tones(chord), nStr = strings.length, i;
    var need = tones.slice();
    if (tones.length >= 4) need.splice(2, 1);                       // the fifth may be left out
    var bassPc = chord.bass !== null && chord.bass !== undefined ? chord.bass : chord.root;
    var minSound = Math.min(nStr, Math.max(3, Math.min(4, tones.length + 1)));
    var ok = true, sounding = [], firstSound = -1, lastSound = -1;
    for (i = 0; i < nStr; i++) if (frets[i] >= 0) { sounding.push(i); if (firstSound < 0) firstSound = i; lastSound = i; }
    if (sounding.length < minSound) ok = false;
    if (lastSound !== nStr - 1 && nStr <= 4) ok = false;
    for (i = firstSound; i <= lastSound; i++) if (frets[i] < 0) ok = false;
    var have = {}, lowPitch = Infinity, lowPc = -1;
    sounding.forEach(function (st) {
      var p = strings[st] + frets[st];
      have[M.mod(p, 12)] = 1;
      if (tones.indexOf(M.mod(p, 12)) < 0) ok = false;
      if (p < lowPitch) { lowPitch = p; lowPc = M.mod(p, 12); }
    });
    for (i = 0; i < need.length; i++) if (!have[need[i]]) ok = false;
    if (nStr >= 5 && lowPc !== bassPc) ok = false;
    var fretted = frets.filter(function (f) { return f > 0; });
    var minF = fretted.length ? Math.min.apply(null, fretted) : 0;
    var maxF = fretted.length ? Math.max.apply(null, fretted) : 0;
    if (maxF - minF > 3) ok = false;
    // fingers needed: one finger can bar the lowest fret if no open string rings above it
    var fingers = fretted.length, atMin = [], canBar = true;
    for (i = 0; i < nStr; i++) if (frets[i] === minF && minF > 0) atMin.push(i);
    if (atMin.length >= 2) {
      for (i = atMin[0]; i < nStr; i++) if (frets[i] === 0) canBar = false;
      if (canBar) fingers = 1 + fretted.filter(function (f) { return f > minF; }).length;
    }
    if (fingers > 4) ok = false;
    var hasFifth = tones.length < 3 || have[tones[2]];
    // open strings ringing between fretted ones are harder to keep clear
    var firstFret = -1, lastFret = -1, innerOpen = 0;
    for (i = 0; i < nStr; i++) if (frets[i] > 0) { if (firstFret < 0) firstFret = i; lastFret = i; }
    for (i = firstFret + 1; i < lastFret; i++) if (frets[i] === 0) innerOpen++;
    var span = maxF - minF;
    var cost = minF * 0.9 + fingers * 0.25 - sounding.length * 0.7 + (hasFifth ? 0 : 0.6) +
      span * 0.2 + (span >= 3 ? 1 : 0) + innerOpen * 0.15 + (lowPc === bassPc ? 0 : 1.2) +
      (nStr >= 6 && frets[nStr - 1] < 0 ? 0.3 : 0);      // a muted top string is awkward on guitar
    return { ok: ok, cost: cost, base: minF };
  }

  /* Build playable shapes for a chord on any tuning. Returns [ { frets: [..], base, cost } ],
     frets per string in the instrument's string order, -1 = not played. */
  function generateShapes(name, cfg, limit) {
    var chord = C.parse(name);
    if (!chord) return [];
    var tones = C.tones(chord);
    var nStr = cfg.strings.length;
    var found = {}, out = [], options;
    for (var base = 0; base <= Math.min(12, cfg.maxFret - 3); base++) {
      var lo = base === 0 ? 1 : base, hi = lo + 3;
      options = [];
      for (var s = 0; s < nStr; s++) {
        var o = [-1];
        if (tones.indexOf(M.mod(cfg.strings[s], 12)) >= 0 && base <= 5) o.push(0);
        for (var f = lo; f <= hi; f++) if (tones.indexOf(M.mod(cfg.strings[s] + f, 12)) >= 0) o.push(f);
        options.push(o);
      }
      walk(0, []);
    }
    function walk(s, frets) {
      if (s === nStr) {
        var key = frets.join(',');
        if (found[key]) return;
        found[key] = 1;
        var r = rateShape(frets, cfg.strings, chord);
        if (r.ok) out.push({ frets: frets.slice(), base: r.base, cost: r.cost });
        return;
      }
      for (var i = 0; i < options[s].length; i++) { frets.push(options[s][i]); walk(s + 1, frets); frets.pop(); }
    }
    out.sort(function (a, b) { return a.cost - b.cost; });
    // keep shapes that differ in where they sit on the neck
    var kept = [];
    out.forEach(function (sh) {
      if (kept.length >= (limit || 4)) return;
      if (kept.some(function (k) { return Math.abs(k.base - sh.base) < 2 && k.frets.filter(function (f, i) { return f !== sh.frets[i]; }).length <= 1; })) return;
      kept.push(sh);
    });
    return kept;
  }
  /* Do the frets of a shape sound only notes of the chord, and all the needed ones? */
  function checkShape(name, frets, strings) {
    var chord = C.parse(name);
    if (!chord || frets.length !== strings.length) return false;
    var tones = C.tones(chord), have = {}, ok = true, fretted = [];
    frets.forEach(function (f, i) {
      if (f < 0) return;
      var pc = M.mod(strings[i] + f, 12);
      if (tones.indexOf(pc) < 0) ok = false;
      have[pc] = 1;
      if (f > 0) fretted.push(f);
    });
    if (!ok) return false;
    var need = tones.slice();
    if (tones.length >= 4) need.splice(2, 1);
    if (tones.length >= 5) need = [tones[0], tones[1], tones[3], tones[4]].filter(function (x) { return x !== undefined; }).slice(1);
    for (var i = 0; i < need.length; i++) if (!have[need[i]]) return false;
    if (fretted.length && Math.max.apply(null, fretted) - Math.min.apply(null, fretted) > 4) return false;
    return true;
  }

  /* Shapes for a chord symbol on the chosen instrument and capo, easiest first.
     The table of standard shapes and the built shapes are ranked together by rateShape.
     Returns { name (as asked), shapeName (the shape to finger, allowing for the capo), shapes } */
  function chordShapes(name, opts, limit) {
    var cfg = setup(opts || {});
    var chord = C.parse(name);
    if (!chord) return { name: name, shapeName: name, shapes: [] };
    var shapeRoot = M.mod(chord.root - cfg.capo, 12);
    var q = chord.quality, shapes = [], table = (WT.CHORD_SHAPES || {})[cfg.instr.shapes || ''];
    var strings = cfg.instr.strings, guard = 0, shapeName;
    while (guard++ < 4) {
      shapeName = C.ROOT_NAMES[shapeRoot] + q;
      var shapeChord = C.parse(shapeName);
      var pool = generateShapes(shapeName, { strings: strings, maxFret: cfg.maxFret, instr: cfg.instr }, (limit || 3) + 2);
      if (table && table[shapeName]) table[shapeName].forEach(function (fr) {
        if (pool.some(function (p) { return p.frets.join() === fr.join(); })) return;
        var r = rateShape(fr, strings, shapeChord);
        pool.push({ frets: fr.slice(), base: r.base, cost: r.cost + (r.ok ? 0 : 1.5) });
      });
      pool.sort(function (a, b) { return a.cost - b.cost; });
      shapes = pool.map(function (p) { return { frets: p.frets, base: p.base }; });
      if (shapes.length || !(q in C.SIMPLER)) break;
      q = C.SIMPLER[q];
    }
    return { name: name, shapeName: shapeName, shapes: shapes.slice(0, limit || 3) };
  }
  /* ---------- plain-text tab ---------- */

  function stringLabel(midi) {
    return M.noteLabel(midi, M.makeKey(0, 'major'), false).replace('♯', '#').replace('♭', 'b');
  }

  /* Monospaced tab, four bars to a line, chord names above. */
  function asciiTab(score, positions, opts) {
    var cfg = setup(opts || {});
    var nStr = cfg.strings.length;
    var showNotes = !opts || opts.noteRows !== false;
    var bars = M.measures(score);
    var smallest = 1;
    score.events.forEach(function (e) { if (e.d < smallest) smallest = e.d; });
    var unit = smallest < 0.4 ? 0.25 : 0.5;
    var colsPer = function (d) { return Math.max(1, Math.round(d / unit)) * 2 + 1; };
    var head = [];
    head.push((score.title || 'Untitled') + (score.composer ? ' (' + score.composer + ')' : ''));
    head.push(cfg.instr.name + (cfg.capo ? ', capo ' + cfg.capo : '') + '. Key: ' + M.keyName(score.key) +
      '. ' + score.time.num + '/' + score.time.den + ', ' + Math.round(score.tempo) + ' beats a minute.');
    if (showNotes) head.push('Under each tab line: first the note (or chord) played, then its length: w whole, h half, q quarter, e eighth, s sixteenth, . dotted, r rest, 3 triplet.');
    head.push('');
    var labels = cfg.instr.strings.map(stringLabel);
    var width = Math.max.apply(null, labels.map(function (l) { return l.length; }));
    var out = head.slice(), rows = null, chordRow = '', noteRow = '', lenRow = '', count = 0;
    function start() {
      rows = [];
      for (var s = 0; s < nStr; s++) rows.push(labels[s] + new Array(width - labels[s].length + 1).join(' ') + '|');
      chordRow = new Array(width + 2).join(' ');
      noteRow = new Array(width + 2).join(' ');
      lenRow = new Array(width + 2).join(' ');
    }
    /* write text at a column of a helper row, padding with spaces; skip it if it would overlap */
    function put(row, col, text) {
      if (row.length > col) return row;
      while (row.length < col) row += ' ';
      return row + text;
    }
    var LEN = { whole: 'w', half: 'h', quarter: 'q', eighth: 'e', '16th': 's', '32nd': 't' };
    function noteText(pitches) {
      if (!pitches.length) return '';
      if (pitches.length === 1) return M.noteLabel(pitches[0], score.key, false).replace('♯', '#').replace('♭', 'b');
      var c = WT.chords && WT.chords.identify(pitches, score.key);
      if (c && c.score > 0.7) return c.name;
      var low = Math.min.apply(null, pitches);
      return M.noteLabel(low, score.key, false).replace('♯', '#').replace('♭', 'b') + '+';
    }
    function flush() {
      if (!rows) return;
      if (chordRow.trim()) out.push(chordRow.replace(/\s+$/, ''));
      for (var s = nStr - 1; s >= 0; s--) out.push(rows[s]);
      if (showNotes) {
        if (noteRow.trim()) out.push(noteRow.replace(/\s+$/, ''));
        if (lenRow.trim()) out.push(lenRow.replace(/\s+$/, ''));
      }
      out.push('');
      rows = null;
    }
    bars.forEach(function (bar) {
      if (!rows) start();
      bar.items.forEach(function (it) {
        var w = colsPer(it.d);
        var pos = (it.first && positions[it.ev]) ? positions[it.ev] : null;
        if (pos && pos[0] && pos[0].tied) pos = null;
        var twoDigit = pos && pos.some(function (x) { return x.f > 9; });
        if (twoDigit) w = Math.max(w, 3);
        if (it.chord) {
          while (chordRow.length < rows[0].length) chordRow += ' ';
          chordRow += it.chord;
          w = Math.max(w, it.chord.length + 1);
        }
        if (showNotes) {
          var col = rows[0].length + 1;
          if (pos) noteRow = put(noteRow, col, noteText(it.pitches));
          if (it.first || !it.pitches.length) {
            var lt = (it.pitches.length ? '' : 'r') + (LEN[it.type] || '') + (it.dots ? '.' : '') + (it.tuplet ? '3' : '');
            lenRow = put(lenRow, col, lt);
          }
        }
        for (var s = 0; s < nStr; s++) {
          var cell = '';
          if (pos) pos.forEach(function (x) { if (x.s === s) cell = String(x.f); });
          rows[s] += '-' + cell + new Array(Math.max(0, w - 1 - cell.length) + 1).join('-');
        }
      });
      for (var s2 = 0; s2 < nStr; s2++) rows[s2] += '|';
      if (++count % 4 === 0) flush();
    });
    flush();
    return out.join('\n').replace(/\n+$/, '\n');
  }

  WT.tab = { INSTRUMENTS: INSTRUMENTS, instrument: instrument, setup: setup, fingerings: fingerings,
    assign: assign, autoOctave: autoOctave, rateShape: rateShape, generateShapes: generateShapes, checkShape: checkShape,
    chordShapes: chordShapes, asciiTab: asciiTab, stringLabel: stringLabel };
})(typeof window !== 'undefined' ? window : globalThis);
