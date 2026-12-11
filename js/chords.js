/* Whistle to Tab: chords.js
   Chord names: what notes they hold, naming a group of notes, and suggesting
   chords for a melody that has none.
   Released under the Viral Public License. */
(function (root) {
  'use strict';
  var WT = root.WT = root.WT || {};
  var M = WT.music;

  /* Intervals above the root, in semitones. The first 16 are the ones in the chord-shape table. */
  var QUALITIES = {
    '': [0, 4, 7], 'm': [0, 3, 7], '7': [0, 4, 7, 10], 'maj7': [0, 4, 7, 11], 'm7': [0, 3, 7, 10],
    'sus4': [0, 5, 7], 'sus2': [0, 2, 7], 'dim': [0, 3, 6], 'aug': [0, 4, 8], '6': [0, 4, 7, 9],
    'm6': [0, 3, 7, 9], '9': [0, 4, 7, 10, 2], 'add9': [0, 4, 7, 2], '5': [0, 7],
    'dim7': [0, 3, 6, 9], 'm7b5': [0, 3, 6, 10],
    'm9': [0, 3, 7, 10, 2], 'maj9': [0, 4, 7, 11, 2], '7sus4': [0, 5, 7, 10], 'mmaj7': [0, 3, 7, 11],
    '11': [0, 7, 10, 2, 5], '13': [0, 4, 10, 9], '7b9': [0, 4, 7, 10, 1], '7#9': [0, 4, 7, 10, 3],
    'm11': [0, 3, 7, 10, 5], '69': [0, 4, 7, 9, 2], 'madd9': [0, 3, 7, 2]
  };
  /* Simpler chord to fall back on when a shape is not known */
  var SIMPLER = { 'm9': 'm7', 'maj9': 'maj7', '7sus4': 'sus4', 'mmaj7': 'm', '11': '7', '13': '7',
    '7b9': '7', '7#9': '7', 'm11': 'm7', '69': '6', 'madd9': 'm', '9': '7', 'add9': '', '6': '',
    'm6': 'm', 'maj7': '', 'm7': 'm', '7': '', 'sus4': '', 'sus2': '', 'dim7': 'dim', 'm7b5': 'dim',
    'aug': '', '5': '' };
  var ROOT_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

  function normaliseQuality(q) {
    q = q.replace(/\s+/g, '').replace(/♯/g, '#').replace(/♭/g, 'b').replace(/[()]/g, '');
    if (q in QUALITIES) return q;
    var s = q;
    s = s.replace(/^(major|maj|Maj|MAJ|M|Δ|ma)(?=7|9|11|13)/, 'maj').replace(/^Δ$/, 'maj7');
    s = s.replace(/^(minor|min|mi|-)/, 'm');
    s = s.replace(/^(major|maj|M)$/, '');
    s = s.replace(/^(°|o|dim)7$/, 'dim7').replace(/^(°|o)$/, 'dim').replace(/^(ø|ø7|m7-5|min7b5)$/, 'm7b5');
    s = s.replace(/^(\+|aug5|\+5)$/, 'aug').replace(/^sus$/, 'sus4').replace(/^2$/, 'sus2').replace(/^4$/, 'sus4');
    s = s.replace(/^6\/9$/, '69').replace(/^m\(?maj7\)?$/i, 'mmaj7').replace(/^dom7?$/, '7');
    if (s in QUALITIES) return s;
    if (/^m/.test(s) && !/^maj/.test(s)) return /7|9|11|13/.test(s) ? 'm7' : 'm';
    if (/^maj/.test(s)) return 'maj7';
    if (/dim/.test(s)) return 'dim';
    if (/aug|\+/.test(s)) return 'aug';
    if (/sus/.test(s)) return 'sus4';
    if (/7|9|11|13/.test(s)) return '7';
    return '';
  }

  /* 'F#m7/C#' -> { root: 6, quality: 'm7', bass: 1, name: 'F#m7' }, or null */
  function parse(name) {
    var m = /^\s*([A-G])([#b♯♭]?)([^\/]*)(?:\/([A-G])([#b♯♭]?))?/.exec(String(name || ''));
    if (!m) return null;
    function pc(letter, acc) { return M.mod(M.LETTER_PC[letter] + (/[#♯]/.test(acc) ? 1 : /[b♭]/.test(acc) ? -1 : 0), 12); }
    var rootPc = pc(m[1], m[2]);
    var quality = normaliseQuality(m[3] || '');
    return { root: rootPc, quality: quality, bass: m[4] ? pc(m[4], m[5] || '') : null,
      name: ROOT_NAMES[rootPc] + quality };
  }

  /* Pitch classes of a chord, root first */
  function tones(name) {
    var c = typeof name === 'string' ? parse(name) : name;
    if (!c) return [];
    return QUALITIES[c.quality].map(function (iv) { return (c.root + iv) % 12; });
  }

  /* Name a set of sounding pitches. Returns { name, score } (score 1 = exact fit). */
  var IDENTIFY = ['', 'm', '7', 'maj7', 'm7', 'sus4', 'sus2', 'dim', 'aug', '6', 'm6', 'dim7', 'm7b5', '5', 'add9', '9'];
  function identify(pitches, key) {
    if (!pitches || !pitches.length) return null;
    var w = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    pitches.forEach(function (p) { w[M.mod(p, 12)] = 1; });
    var bass = M.mod(Math.min.apply(null, pitches), 12);
    var best = null;
    for (var r = 0; r < 12; r++) {
      IDENTIFY.forEach(function (q, qi) {
        var t = QUALITIES[q], inChord = 0, i;
        for (i = 0; i < t.length; i++) if (w[(r + t[i]) % 12]) inChord++;
        var present = 0;
        for (i = 0; i < 12; i++) present += w[i];
        var extra = present - inChord, missing = t.length - inChord;
        var s = 1 - (extra * 0.6 + missing * 0.45) / Math.max(1, t.length) - qi * 0.004;
        if (r === bass) s += 0.05;
        if (!best || s > best.score) best = { root: r, quality: q, score: s };
      });
    }
    var p = M.pitchName(best.root + 60, key);
    return { name: p.step + (p.alter === 1 ? '#' : p.alter === -1 ? 'b' : '') + best.quality,
      score: Math.min(1, best.score) };
  }

  /* Chords built on the notes of the key, with how likely each one is in ordinary songs */
  function keyChords(key) {
    var t = key.tonic;
    if (key.mode === 'minor') {
      return [
        { root: t, q: 'm', prior: 0.25, deg: 'i' }, { root: (t + 7) % 12, q: '', prior: 0.18, deg: 'V' },
        { root: (t + 5) % 12, q: 'm', prior: 0.15, deg: 'iv' }, { root: (t + 8) % 12, q: '', prior: 0.08, deg: 'VI' },
        { root: (t + 10) % 12, q: '', prior: 0.08, deg: 'VII' }, { root: (t + 3) % 12, q: '', prior: 0.06, deg: 'III' },
        { root: (t + 7) % 12, q: 'm', prior: 0.02, deg: 'v' }
      ];
    }
    return [
      { root: t, q: '', prior: 0.25, deg: 'I' }, { root: (t + 7) % 12, q: '', prior: 0.2, deg: 'V' },
      { root: (t + 5) % 12, q: '', prior: 0.15, deg: 'IV' }, { root: (t + 9) % 12, q: 'm', prior: 0.08, deg: 'vi' },
      { root: (t + 2) % 12, q: 'm', prior: 0.05, deg: 'ii' }, { root: (t + 4) % 12, q: 'm', prior: 0.0, deg: 'iii' }
    ];
  }

  function allChords() {
    var out = [];
    for (var r = 0; r < 12; r++) ['', 'm', '7', 'maj7', 'm7', 'dim', 'sus4'].forEach(function (q) {
      out.push({ root: r, q: q, prior: q === '' || q === 'm' ? 0.04 : 0, deg: '' });
    });
    return out;
  }

  /* Suggest chords for a score. Works bar by bar (or half bar): each candidate chord is scored
     by how much of the bar's note time it covers, then the best chain is picked.
     Returns [ { ev, name } ]: the event index where each chord starts. */
  function suggest(score, opts) {
    opts = opts || {};
    var perBar = opts.perBar || 1;
    var barLen = M.barLength(score);
    var segLen = barLen / perBar;
    var offset = (score.pickup > M.EPS && score.pickup < barLen - M.EPS) ? barLen - score.pickup : 0;
    var times = M.eventTimes(score);
    var total = M.totalLength(score) + offset;
    var nSeg = Math.max(1, Math.ceil((total - 1e-6) / segLen));
    var poly = score.events.filter(function (e) { return e.pitches.length >= 3; }).length >
      0.3 * score.events.filter(function (e) { return e.pitches.length; }).length;
    var cands = poly ? allChords() : keyChords(score.key);

    var segs = [];
    for (var s = 0; s < nSeg; s++) segs.push({ w: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], total: 0, firstEv: -1 });
    score.events.forEach(function (e, i) {
      var a = times[i] + offset, b = a + e.d;
      var s0 = Math.floor((a + 1e-6) / segLen);
      if (segs[s0] && segs[s0].firstEv < 0) segs[s0].firstEv = i;
      if (!e.pitches.length) return;
      for (var sg = s0; sg < nSeg && sg * segLen < b - 1e-6; sg++) {
        var lo = Math.max(a, sg * segLen), hi = Math.min(b, (sg + 1) * segLen);
        var dur = hi - lo;
        if (dur <= 0) continue;
        var onBeat = Math.abs(lo - sg * segLen) < 1e-6 ? 1.5 : 1;
        e.pitches.forEach(function (p) {
          segs[sg].w[M.mod(p, 12)] += dur * onBeat;
          segs[sg].total += dur * onBeat;
        });
      }
    });

    function emit(c, seg) {
      if (!seg.total) return 0;
      var t = QUALITIES[c.q], sc = 0, used = 0;
      for (var i = 0; i < t.length; i++) {
        var w = seg.w[(c.root + t[i]) % 12];
        sc += w * (i === 2 ? 0.9 : 1);
        used += w;
      }
      if (c.deg === 'V') { var sev = seg.w[(c.root + 10) % 12]; sc += sev * 0.7; used += sev; }
      sc -= 0.6 * (seg.total - used);
      return sc / seg.total;
    }
    function trans(a, b) {
      if (a === b) return 0.05;
      if (a.deg === 'V' && (b.deg === 'I' || b.deg === 'i')) return 0.1;
      if ((a.deg === 'IV' || a.deg === 'ii' || a.deg === 'iv') && b.deg === 'V') return 0.05;
      return 0;
    }

    var score0 = [], back = [];
    for (s = 0; s < nSeg; s++) {
      score0.push([]); back.push([]);
      for (var ci = 0; ci < cands.length; ci++) {
        var c = cands[ci];
        var e0 = emit(c, segs[s]) + c.prior;
        if (s === nSeg - 1 && (c.deg === 'I' || c.deg === 'i')) e0 += 0.3;
        if (s === (offset ? 1 : 0) && (c.deg === 'I' || c.deg === 'i')) e0 += 0.15;
        if (s === 0) { score0[s].push(e0); back[s].push(-1); continue; }
        var bestP = -1, bestV = -1e9;
        for (var pi = 0; pi < cands.length; pi++) {
          var v = score0[s - 1][pi] + trans(cands[pi], c);
          if (v > bestV) { bestV = v; bestP = pi; }
        }
        score0[s].push(bestV + e0); back[s].push(bestP);
      }
    }
    var path = [], bi = 0;
    for (ci = 1; ci < cands.length; ci++) if (score0[nSeg - 1][ci] > score0[nSeg - 1][bi]) bi = ci;
    for (s = nSeg - 1; s >= 0; s--) { path[s] = bi; bi = back[s][bi]; }

    var out = [], lastName = '';
    for (s = 0; s < nSeg; s++) {
      if (segs[s].firstEv < 0) continue;
      var ch = cands[path[s]];
      var seventh = ch.deg === 'V' && segs[s].w[(ch.root + 10) % 12] > 0.2 * segs[s].total;
      var p = M.pitchName(ch.root + 60, score.key);
      var name = p.step + (p.alter === 1 ? '#' : p.alter === -1 ? 'b' : '') + ch.q + (seventh ? '7' : '');
      if (!segs[s].total && lastName) continue;
      if (name !== lastName) { out.push({ ev: segs[s].firstEv, name: name }); lastName = name; }
    }
    return out;
  }

  /* Put suggested chords into a copy of the score */
  function applySuggested(score, opts) {
    var out = M.cloneScore(score);
    out.events.forEach(function (e) { delete e.chord; });
    suggest(out, opts).forEach(function (c) { out.events[c.ev].chord = c.name; });
    return out;
  }

  function hasChords(score) { return score.events.some(function (e) { return !!e.chord; }); }

  /* Chord names in the order they first appear */
  function listChords(score) {
    var seen = {}, out = [];
    score.events.forEach(function (e) {
      if (e.chord && !seen[e.chord]) { seen[e.chord] = 1; out.push(e.chord); }
    });
    return out;
  }

  WT.chords = { QUALITIES: QUALITIES, SIMPLER: SIMPLER, ROOT_NAMES: ROOT_NAMES, parse: parse, tones: tones,
    identify: identify, suggest: suggest, applySuggested: applySuggested, hasChords: hasChords,
    listChords: listChords };
})(typeof window !== 'undefined' ? window : globalThis);
