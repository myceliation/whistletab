/* Whistle to Tab: music.js
   Pitch arithmetic, key signatures, the score model and bar layout.
   Released under the Viral Public License.

   THE SCORE MODEL (used by every other file)

   score = {
     title: '', composer: '',
     key:   { fifths: 0, mode: 'major', tonic: 0 },   // fifths -7..7, tonic = pitch class 0..11
     time:  { num: 4, den: 4 },
     tempo: 100,                                       // quarter notes per minute
     pickup: 0,                                        // length of a pickup bar in quarter notes, 0 = none
     events: [ { d: 1, pitches: [60], tie: false, chord: 'C' }, ... ]
   }

   One voice. Events follow each other in time. d is the length in quarter notes.
   pitches are MIDI numbers as written on the staff (60 = middle C); [] is a rest;
   more than one pitch is a chord. tie = tied to the next event. chord is an
   optional chord symbol that starts at this event.
*/
(function (root) {
  'use strict';
  var WT = root.WT = root.WT || {};
  var EPS = 1e-6;

  var LETTERS = 'CDEFGAB';
  var LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  var FIFTH_LETTERS = 'FCGDAEB';

  function mod(n, m) { return ((n % m) + m) % m; }

  function midiToFreq(m, a4) { return (a4 || 440) * Math.pow(2, (m - 69) / 12); }
  function freqToMidi(f, a4) { return 69 + 12 * Math.log(f / (a4 || 440)) / Math.LN2; }

  /* Position on the line of fifths: F=-1 C=0 G=1 D=2 ... F#=6, Bb=-2 ... */
  function fifthsPos(letter, alter) { return FIFTH_LETTERS.indexOf(letter) - 1 + 7 * alter; }

  function makeKey(fifths, mode) {
    mode = mode === 'minor' ? 'minor' : 'major';
    var tonic = mod(fifths * 7 + (mode === 'minor' ? 9 : 0), 12);
    return { fifths: fifths, mode: mode, tonic: tonic };
  }

  var MODE_SHIFT = { maj: 0, ion: 0, mix: -1, dor: -2, min: -3, aeo: -3, m: -3, phr: -4, loc: -5, lyd: 1 };
  var MINORISH = { dor: 1, min: 1, aeo: 1, m: 1, phr: 1, loc: 1 };

  /* 'G', 'Em', 'Bb', 'F#m', 'Dmix', 'A dorian', 'C major' -> key */
  function keyFromName(name) {
    var m = /^\s*([A-Ga-g])\s*([#b♯♭]?)\s*([A-Za-z]*)/.exec(name || '');
    if (!m) return makeKey(0, 'major');
    var letter = m[1].toUpperCase();
    var alter = (m[2] === '#' || m[2] === '♯') ? 1 : (m[2] === 'b' || m[2] === '♭') ? -1 : 0;
    var modeWord = m[3].toLowerCase();
    var mode = modeWord === '' ? 'maj' : modeWord === 'm' ? 'm' : modeWord.slice(0, 3);
    if (!(mode in MODE_SHIFT)) mode = 'maj';
    var fifths = fifthsPos(letter, alter) + MODE_SHIFT[mode];
    while (fifths > 7) fifths -= 12;
    while (fifths < -7) fifths += 12;
    var key = makeKey(fifths, MINORISH[mode] ? 'minor' : 'major');
    key.tonic = mod(LETTER_PC[letter] + alter, 12);
    return key;
  }

  /* Spell a MIDI pitch in a key: { step:'F', alter:1, octave:4 } */
  function pitchName(midi, key) {
    var fifths = key ? key.fifths : 0;
    var minor = key && key.mode === 'minor';
    var lo = minor ? fifths - 2 : fifths - 4;
    var pos = mod(mod(midi, 12) * 7, 12);
    while (pos < lo) pos += 12;
    while (pos > lo + 11) pos -= 12;
    var idx = mod(pos + 1, 7);
    var alter = Math.floor((pos + 1) / 7);
    var step = FIFTH_LETTERS.charAt(idx);
    var octave = Math.floor((midi - alter) / 12) - 1;
    return { step: step, alter: alter, octave: octave };
  }

  function accidentalText(alter) {
    return alter === 1 ? '♯' : alter === -1 ? '♭' : alter === 2 ? '𝄪' : alter === -2 ? '♭♭' : '';
  }

  function noteLabel(midi, key, withOctave) {
    var p = pitchName(midi, key);
    return p.step + accidentalText(p.alter) + (withOctave === false ? '' : p.octave);
  }

  /* Which letters the key signature alters: { F: 1, C: 1 } for D major */
  function keyAccidentals(fifths) {
    var out = {}, i;
    for (i = 0; i < fifths; i++) out['FCGDAEB'.charAt(i)] = 1;
    for (i = 0; i < -fifths; i++) out['BEADGCF'.charAt(i)] = -1;
    return out;
  }

  function keyName(key) {
    var pos = key.fifths + (key.mode === 'minor' ? 3 : 0);
    var letter = FIFTH_LETTERS.charAt(mod(pos + 1, 7));
    var alter = Math.floor((pos + 1) / 7);
    return letter + accidentalText(alter) + (key.mode === 'minor' ? ' minor' : ' major');
  }

  /* Krumhansl-Schmuckler key finding on a duration-weighted pitch-class histogram */
  var KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  var KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

  function correlate(a, b) {
    var n = a.length, ma = 0, mb = 0, i;
    for (i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
    ma /= n; mb /= n;
    var num = 0, da = 0, db = 0;
    for (i = 0; i < n; i++) {
      num += (a[i] - ma) * (b[i] - mb);
      da += (a[i] - ma) * (a[i] - ma);
      db += (b[i] - mb) * (b[i] - mb);
    }
    return (da && db) ? num / Math.sqrt(da * db) : 0;
  }

  function pitchClassWeights(events) {
    var h = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    events.forEach(function (e) {
      (e.pitches || []).forEach(function (p) { h[mod(p, 12)] += e.d; });
    });
    return h;
  }

  function estimateKey(events) {
    var h = pitchClassWeights(events);
    var best = null, bestScore = -2;
    for (var tonic = 0; tonic < 12; tonic++) {
      var rot = [];
      for (var i = 0; i < 12; i++) rot.push(h[(i + tonic) % 12]);
      var sMaj = correlate(rot, KS_MAJOR), sMin = correlate(rot, KS_MINOR);
      if (sMaj > bestScore) { bestScore = sMaj; best = { tonic: tonic, mode: 'major' }; }
      if (sMin > bestScore) { bestScore = sMin; best = { tonic: tonic, mode: 'minor' }; }
    }
    var majorTonic = best.mode === 'minor' ? (best.tonic + 3) % 12 : best.tonic;
    var fifths = mod(majorTonic * 7, 12);
    if (fifths > 6) fifths -= 12;
    var key = makeKey(fifths, best.mode);
    key.tonic = best.tonic;
    return key;
  }

  function newScore() {
    return { title: '', composer: '', key: makeKey(0, 'major'), time: { num: 4, den: 4 },
      tempo: 100, pickup: 0, events: [] };
  }

  function cloneScore(s) { return JSON.parse(JSON.stringify(s)); }

  function barLength(score) { return score.time.num * 4 / score.time.den; }

  function totalLength(score) {
    return score.events.reduce(function (a, e) { return a + e.d; }, 0);
  }

  /* Start time of each event in quarter notes */
  function eventTimes(score) {
    var t = 0;
    return score.events.map(function (e) { var s = t; t += e.d; return s; });
  }

  function transposeChordName(name, semis, key) {
    return String(name).replace(/[A-G][#b♯♭]?/g, function (r) {
      var pc = LETTER_PC[r.charAt(0)] + (/[#♯]/.test(r) ? 1 : /[b♭]/.test(r) ? -1 : 0);
      var p = pitchName(mod(pc + semis, 12) + 60, key);
      return p.step + (p.alter === 1 ? '#' : p.alter === -1 ? 'b' : '');
    });
  }

  /* New score moved by a number of semitones. Whole octaves keep the key. */
  function transpose(score, semis) {
    var out = cloneScore(score);
    if (!semis) return out;
    if (mod(semis, 12) !== 0) {
      var fifths = score.key.fifths + mod(semis * 7, 12);
      while (fifths > 6) fifths -= 12;
      while (fifths < -6) fifths += 12;
      out.key = makeKey(fifths, score.key.mode);
      out.key.tonic = mod(score.key.tonic + semis, 12);
    }
    out.events.forEach(function (e) {
      e.pitches = e.pitches.map(function (p) { return p + semis; });
      if (e.chord && mod(semis, 12) !== 0) e.chord = transposeChordName(e.chord, semis, out.key);
    });
    return out;
  }

  /* Note values that can be written as one symbol, longest first.
     tuplet 3 = one of three in the time of two. */
  var VALUES = [
    { d: 4, type: 'whole', dots: 0 }, { d: 3, type: 'half', dots: 1 },
    { d: 2, type: 'half', dots: 0 }, { d: 1.5, type: 'quarter', dots: 1 },
    { d: 1, type: 'quarter', dots: 0 }, { d: 0.75, type: 'eighth', dots: 1 },
    { d: 0.5, type: 'eighth', dots: 0 }, { d: 0.375, type: '16th', dots: 1 },
    { d: 0.25, type: '16th', dots: 0 }, { d: 0.125, type: '32nd', dots: 0 }
  ];
  var TRIPLETS = [
    { d: 4 / 3, type: 'half', dots: 0, tuplet: 3 }, { d: 2 / 3, type: 'quarter', dots: 0, tuplet: 3 },
    { d: 1 / 3, type: 'eighth', dots: 0, tuplet: 3 }, { d: 1 / 6, type: '16th', dots: 0, tuplet: 3 }
  ];

  function near(a, b) { return Math.abs(a - b) < 1e-3; }

  /* Break a length into writable note values */
  function splitValue(d) {
    var i, out = [];
    for (i = 0; i < VALUES.length; i++) if (near(d, VALUES[i].d)) return [VALUES[i]];
    for (i = 0; i < TRIPLETS.length; i++) if (near(d, TRIPLETS[i].d)) return [TRIPLETS[i]];
    var table = VALUES;
    if (!near(d * 8, Math.round(d * 8)) && near(d * 6, Math.round(d * 6))) table = TRIPLETS;
    else d = Math.max(0.125, Math.round(d * 8) / 8);
    var rest = d, guard = 0;
    while (rest > 1e-3 && guard++ < 32) {
      var hit = null;
      for (i = 0; i < table.length; i++) if (table[i].d <= rest + 1e-3) { hit = table[i]; break; }
      if (!hit) break;
      out.push(hit);
      rest -= hit.d;
    }
    return out.length ? out : [VALUES[VALUES.length - 1]];
  }

  /* Lay the events out in bars. Long notes are split at bar lines and into
     writable values, joined by ties.
     Returns [ { index, start, length, items: [ { ev, first, t, d, pitches, type, dots, tuplet,
                tieNext, tiePrev, chord } ] } ]  (t = offset inside the bar) */
  function measures(score) {
    var barLen = barLength(score);
    var offset = (score.pickup > EPS && score.pickup < barLen - EPS) ? barLen - score.pickup : 0;
    var bars = [], pos = offset;
    function bar(i) {
      while (bars.length <= i) {
        var n = bars.length;
        bars.push({ index: n, start: n * barLen - offset, length: barLen, items: [] });
      }
      return bars[i];
    }
    score.events.forEach(function (e, ei) {
      var left = e.d, first = true;
      var isRest = !e.pitches || !e.pitches.length;
      while (left > 1e-3) {
        var bi = Math.floor((pos + 1e-4) / barLen);
        var inBar = pos - bi * barLen;
        var room = barLen - inBar;
        var take = Math.min(left, room);
        var parts = splitValue(take);
        var t = inBar;
        for (var k = 0; k < parts.length; k++) {
          var lastPiece = (k === parts.length - 1) && (left - take <= 1e-3);
          bar(bi).items.push({
            ev: ei, first: first, t: t, d: parts[k].d, pitches: e.pitches || [],
            type: parts[k].type, dots: parts[k].dots, tuplet: parts[k].tuplet || 0,
            tieNext: !isRest && (!lastPiece || !!e.tie),
            tiePrev: !isRest && !first,
            chord: first ? (e.chord || '') : ''
          });
          first = false;
          t += parts[k].d;
        }
        pos += take;
        left -= take;
      }
    });
    if (offset && bars.length) { bars[0].start = 0; bars[0].length = score.pickup; bars[0].pickup = true;
      bars[0].items.forEach(function (it) { it.t -= offset; }); }
    return bars;
  }

  /* The tune as single notes: top pitch of each event, tied notes joined, rests dropped.
     Returns [ { pitch, d, t, ev } ] */
  function melodyLine(score) {
    var out = [], t = 0, tiedFrom = null;
    score.events.forEach(function (e, i) {
      if (e.pitches && e.pitches.length) {
        var top = Math.max.apply(null, e.pitches);
        if (tiedFrom && tiedFrom.pitch === top) tiedFrom.d += e.d;
        else { tiedFrom = { pitch: top, d: e.d, t: t, ev: i }; out.push(tiedFrom); }
        if (!e.tie) tiedFrom = null;
      } else tiedFrom = null;
      t += e.d;
    });
    return out;
  }

  WT.music = {
    EPS: EPS, LETTERS: LETTERS, LETTER_PC: LETTER_PC, mod: mod,
    midiToFreq: midiToFreq, freqToMidi: freqToMidi,
    makeKey: makeKey, keyFromName: keyFromName, keyName: keyName, keyAccidentals: keyAccidentals,
    pitchName: pitchName, noteLabel: noteLabel, accidentalText: accidentalText,
    estimateKey: estimateKey, pitchClassWeights: pitchClassWeights, correlate: correlate,
    newScore: newScore, cloneScore: cloneScore, barLength: barLength, totalLength: totalLength,
    eventTimes: eventTimes, transpose: transpose, transposeChordName: transposeChordName,
    splitValue: splitValue, measures: measures, melodyLine: melodyLine
  };
})(typeof window !== 'undefined' ? window : globalThis);
