/* Whistle to Tab: abc.js
   Reads and writes ABC notation (the plain-text tune format used by folk tune archives).
   Released under the Viral Public License. */
(function (root) {
  'use strict';
  var WT = root.WT = root.WT || {};
  var M = WT.music;

  /* Split a tunebook into tunes without parsing the music: [ { x, title, composer, text } ] */
  function splitTunebook(text) {
    var out = [], cur = null;
    String(text).replace(/\r/g, '').split('\n').forEach(function (line) {
      if (/^X:/.test(line)) {
        if (cur) out.push(cur);
        cur = { x: line.slice(2).trim(), title: '', composer: '', lines: [] };
      }
      if (!cur) {
        if (/^[A-Za-z]:/.test(line) || /\|/.test(line)) cur = { x: '', title: '', composer: '', lines: [] };
        else return;
      }
      if (/^T:/.test(line) && !cur.title) cur.title = line.slice(2).trim();
      if (/^C:/.test(line) && !cur.composer) cur.composer = line.slice(2).trim();
      cur.lines.push(line);
    });
    if (cur) out.push(cur);
    return out.filter(function (t) { return t.lines.some(function (l) { return /\|/.test(l) || /^K:/.test(l); }); })
      .map(function (t) { return { x: t.x, title: t.title, composer: t.composer, text: t.lines.join('\n') }; });
  }

  function parseFraction(s) {
    var m = /^\s*(\d+)\s*\/\s*(\d+)/.exec(s);
    return m ? (+m[1]) / (+m[2]) : null;
  }

  /* Parse one tune. Returns a score, with score.barLens (length of each bar as written,
     in quarter notes) and score.warnings (bars that do not add up). */
  function parse(text) {
    var score = M.newScore();
    var unit = null;            // length of a default note in quarter notes
    var meterSet = false, keySet = false, tempoRaw = null;
    var firstVoice = null, skipVoice = false;
    var keyAcc = {};
    var barAcc = {};
    var barLens = [], barPos = 0, sawBarLine = false;
    var pendingChord = '';
    var tuplet = null;          // { ratio, left }
    var brokenNext = 1;
    var events = score.events;

    function setMeter(v) {
      v = v.trim();
      if (v === 'C') score.time = { num: 4, den: 4 };
      else if (v === 'C|') score.time = { num: 2, den: 2 };
      else {
        var m = /(\d+)\s*\/\s*(\d+)/.exec(v);
        if (m) score.time = { num: +m[1], den: +m[2] };
      }
    }
    function setKey(v) {
      v = v.trim();
      if (/^(none|Hp|HP)/.test(v)) { score.key = M.makeKey(/^H/.test(v) ? 2 : 0, 'major'); }
      else score.key = M.keyFromName(v.replace(/\s+(clef|treble|bass|octave|transpose|stafflines|middle).*$/i, ''));
      keyAcc = M.keyAccidentals(score.key.fifths);
      var extra = v.split(/\s+/).slice(1);
      extra.forEach(function (tok) {
        var m = /^(\^|_|=)([A-Ga-g])$/.exec(tok);
        if (m) keyAcc[m[2].toUpperCase()] = m[1] === '^' ? 1 : m[1] === '_' ? -1 : 0;
      });
    }
    function field(code, value, inBody) {
      if (code === 'T' && !score.title) score.title = value.trim();
      else if (code === 'C' && !score.composer) score.composer = value.trim();
      else if (code === 'M') { if (!meterSet || !events.length) { setMeter(value); meterSet = true; } }
      else if (code === 'L') { var f = parseFraction(value); if (f) unit = f * 4; }
      else if (code === 'Q') tempoRaw = value.trim();
      else if (code === 'K') { if (!keySet || !events.length) { setKey(value); keySet = true; } }
      else if (code === 'V') {
        var id = value.trim().split(/\s+/)[0];
        if (firstVoice === null) firstVoice = id;
        skipVoice = id !== firstVoice;
      }
      void inBody;
    }
    function getUnit() {
      if (unit !== null) return unit;
      var meter = score.time.num / score.time.den;
      return meter < 0.75 ? 0.25 : 0.5;
    }
    function endBar() {
      if (barPos > M.EPS || sawBarLine) { if (barPos > M.EPS) barLens.push(barPos); }
      barPos = 0; barAcc = {}; sawBarLine = true;
    }
    function push(d, pitches) {
      if (tuplet) {
        d *= tuplet.ratio;
        if (--tuplet.left <= 0) tuplet = null;
      }
      d *= brokenNext; brokenNext = 1;
      var e = { d: d, pitches: pitches, tie: false };
      if (pendingChord) { e.chord = pendingChord; pendingChord = ''; }
      events.push(e);
      barPos += d;
    }

    var lines = String(text).replace(/\r/g, '').split('\n');
    var inHeader = true;
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
      var pct = line.indexOf('%');
      if (pct === 0) continue;
      var fm = /^([A-Za-z]):(.*)$/.exec(line);
      if (fm && !/^[A-Ga-gz]:\|/.test(line)) {
        if (inHeader || 'KLMQVTCw'.indexOf(fm[1]) >= 0 || /^[A-Za-z]:[^|]*$/.test(line)) {
          field(fm[1], fm[2].replace(/%.*$/, ''), !inHeader);
          if (fm[1] === 'K') inHeader = false;
          continue;
        }
      }
      if (inHeader && !/\|/.test(line) && !line.trim()) continue;
      inHeader = false;
      if (skipVoice) continue;
      parseBody(line);
    }

    function readLength(s, i) {
      // returns [multiplier, newIndex]
      var num = '', den = '', slashes = 0;
      while (i < s.length && /\d/.test(s[i])) num += s[i++];
      while (i < s.length && s[i] === '/') {
        slashes++; i++;
        var dd = '';
        while (i < s.length && /\d/.test(s[i])) dd += s[i++];
        if (dd) { den = dd; }
      }
      var mult = num ? +num : 1;
      if (slashes) mult /= den ? +den * Math.pow(2, slashes - 1) : Math.pow(2, slashes);
      return [mult, i];
    }

    function readNote(s, i) {
      // returns { pitch (or null for rest), mult, i } or null
      var acc = null, start = i;
      while (i < s.length && (s[i] === '^' || s[i] === '_' || s[i] === '=')) {
        if (acc === null) acc = 0;
        acc += s[i] === '^' ? 1 : s[i] === '_' ? -1 : 0;
        if (s[i] === '=') acc = 0;
        i++;
      }
      var ch = s[i];
      if (!ch || !/[A-Ga-gzx]/.test(ch)) return (i > start) ? { skip: true, i: i } : null;
      i++;
      if (ch === 'z' || ch === 'x') {
        var rl = readLength(s, i);
        return { pitch: null, mult: rl[0], i: rl[1] };
      }
      var letter = ch.toUpperCase();
      var octave = ch === letter ? 4 : 5;
      while (i < s.length && (s[i] === "'" || s[i] === ',')) { octave += s[i] === "'" ? 1 : -1; i++; }
      var accKey = letter + octave, alter;
      if (acc !== null) { alter = acc; barAcc[accKey] = acc; }
      else if (accKey in barAcc) alter = barAcc[accKey];
      else alter = keyAcc[letter] || 0;
      var len = readLength(s, i);
      return { pitch: 12 * (octave + 1) + M.LETTER_PC[letter] + alter, mult: len[0], i: len[1] };
    }

    function parseBody(s) {
      var i = 0, u = getUnit();
      while (i < s.length) {
        var c = s[i];
        if (c === '%') break;
        if (c === ' ' || c === '\t' || c === '\\' || c === 'y' || c === '`') { i++; continue; }
        if (c === '"') {
          var q = s.indexOf('"', i + 1);
          if (q < 0) break;
          var sym = s.slice(i + 1, q);
          if (sym && !/^[\^_<>@]/.test(sym)) pendingChord = sym.replace(/♯/g, '#').replace(/♭/g, 'b').trim();
          i = q + 1; continue;
        }
        if (c === '!' || c === '+') {
          var dq = s.indexOf(c, i + 1);
          i = (dq > 0 && dq - i < 30) ? dq + 1 : i + 1; continue;
        }
        if (c === '{') { var gq = s.indexOf('}', i); i = gq < 0 ? s.length : gq + 1; continue; }
        if (c === '[') {
          var inl = /^\[([A-Za-z]):([^\]]*)\]/.exec(s.slice(i));
          if (inl) { field(inl[1], inl[2], true); u = getUnit(); i += inl[0].length; continue; }
          if (s[i + 1] === '|') { endBar(); i += 2; continue; }
          if (/\d/.test(s[i + 1] || '')) { i += 2; continue; }          // [1 [2 endings
          // chord
          var j = i + 1, pitches = [], firstMult = null, any = false;
          while (j < s.length && s[j] !== ']') {
            var n = readNote(s, j);
            if (!n) { j++; continue; }
            j = n.i;
            if (n.skip) continue;
            any = true;
            if (firstMult === null) firstMult = n.mult;
            if (n.pitch !== null && pitches.indexOf(n.pitch) < 0) pitches.push(n.pitch);
          }
          j++;
          var ol = readLength(s, j);
          j = ol[1];
          if (any) {
            pitches.sort(function (a, b) { return a - b; });
            push(u * (firstMult || 1) * ol[0], pitches);
          }
          i = j; continue;
        }
        if (c === '|' || c === ':') {
          var k = i;
          while (k < s.length && /[|:\]]/.test(s[k])) k++;
          if (s.slice(i, k).indexOf('|') >= 0 || s.slice(i, k) === '::') endBar();
          while (k < s.length && /[\d,\-]/.test(s[k]) && /\d/.test(s[i + (k - i)] || '') ) k++;   // |1 |2
          i = k; continue;
        }
        if (c === ']') { i++; continue; }
        if (c === '(') {
          var tm = /^\((\d)(?::(\d?))?(?::(\d?))?/.exec(s.slice(i));
          if (tm) {
            var p = +tm[1];
            var compound = score.time.num % 3 === 0 && score.time.den === 8;
            var defQ = { 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 }[p] || (compound ? 3 : 2);
            var qq = tm[2] ? +tm[2] : defQ;
            var r = tm[3] ? +tm[3] : p;
            tuplet = { ratio: qq / p, left: r };
            i += tm[0].length; continue;
          }
          i++; continue;
        }
        if (c === ')') { i++; continue; }
        if (c === '-') { if (events.length) events[events.length - 1].tie = true; i++; continue; }
        if (c === '>' || c === '<') {
          var cnt = 0;
          while (s[i] === c) { cnt++; i++; }
          if (events.length) {
            var big = 2 - Math.pow(0.5, cnt), small = Math.pow(0.5, cnt);
            var prev = events[events.length - 1];
            var before = prev.d;
            prev.d = before * (c === '>' ? big : small);
            barPos += prev.d - before;
            brokenNext = c === '>' ? small : big;
          }
          continue;
        }
        if (c === 'Z') {
          var zl = readLength(s, i + 1);
          var barLen = M.barLength(score);
          for (var zi = 0; zi < Math.max(1, Math.round(zl[0])); zi++) push(barLen, []);
          i = zl[1]; continue;
        }
        var note = readNote(s, i);
        if (note) {
          i = note.i;
          if (!note.skip) push(u * note.mult, note.pitch === null ? [] : [note.pitch]);
          continue;
        }
        i++;   // decorations and anything unknown
      }
    }

    if (barPos > M.EPS) barLens.push(barPos);

    // a tie only holds when the next event repeats the pitch
    events.forEach(function (e, idx) {
      if (!e.tie) return;
      var nx = events[idx + 1];
      if (!nx || !nx.pitches.length || nx.pitches.join() !== e.pitches.join()) e.tie = false;
    });

    // tempo: Q:1/4=120, Q:120, Q:3/8=100
    if (tempoRaw) {
      var tq = /(\d+)\s*\/\s*(\d+)\s*=\s*(\d+(?:\.\d+)?)/.exec(tempoRaw);
      var tn = /(?:^|=|\s)(\d+(?:\.\d+)?)\s*$/.exec(tempoRaw.replace(/"[^"]*"/g, '').trim());
      if (tq) score.tempo = (+tq[3]) * (+tq[1] / +tq[2]) * 4;
      else if (tn) score.tempo = (+tn[1]) * (score.time.den === 8 && score.time.num % 3 === 0 ? 1.5 : 1);
    }
    score.tempo = Math.max(30, Math.min(300, Math.round(score.tempo)));

    var barLen = M.barLength(score);
    if (barLens.length > 1 && barLens[0] < barLen - 1e-3) score.pickup = barLens[0];
    score.barLens = barLens;
    score.warnings = [];
    barLens.forEach(function (len, bi) {
      var isFirst = bi === 0, isLast = bi === barLens.length - 1;
      if (Math.abs(len - barLen) < 1e-3) return;
      if (isFirst && len < barLen) return;
      if (isLast && len < barLen) return;
      score.warnings.push('bar ' + (bi + 1) + ' has ' + (+len.toFixed(3)) + ' beats, expected ' + barLen);
    });
    return score;
  }

  /* Parse every tune in a tunebook */
  function parseAll(text) { return splitTunebook(text).map(function (t) { return parse(t.text); }); }

  function lengthText(d, unit) {
    var r = d / unit;
    var whole = Math.round(r);
    if (Math.abs(r - whole) < 1e-3) return whole === 1 ? '' : String(whole);
    for (var den = 2; den <= 16; den *= 2) {
      var num = Math.round(r * den);
      if (Math.abs(r * den - num) < 1e-3) return (num === 1 ? '' : num) + '/' + (den === 2 ? '' : den);
    }
    return '';
  }

  /* Write a score as ABC */
  function write(score) {
    var bars = M.measures(score);
    var unit = 0.5;
    score.events.forEach(function (e) { if (e.d < 0.5 - 1e-3 && Math.abs(e.d - 1 / 3) > 1e-3) unit = 0.25; });
    var keyAcc = M.keyAccidentals(score.key.fifths);
    var out = [];
    out.push('X:1');
    out.push('T:' + (score.title || 'Untitled'));
    if (score.composer) out.push('C:' + score.composer);
    out.push('M:' + score.time.num + '/' + score.time.den);
    out.push('L:1/' + (unit === 0.5 ? 8 : 16));
    out.push('Q:1/4=' + Math.round(score.tempo));
    var kn = M.keyName(score.key).replace('♯', '#').replace('♭', 'b');
    out.push('K:' + kn.replace(' major', '').replace(' minor', 'm'));

    function noteText(midi, barAcc) {
      var p = M.pitchName(midi, score.key);
      var id = p.step + p.octave;
      var cur = (id in barAcc) ? barAcc[id] : (keyAcc[p.step] || 0);
      var acc = '';
      if (cur !== p.alter) {
        acc = p.alter === 1 ? '^' : p.alter === -1 ? '_' : p.alter === 2 ? '^^' : p.alter === -2 ? '__' : '=';
        barAcc[id] = p.alter;
      }
      var s = p.octave >= 5 ? p.step.toLowerCase() : p.step;
      for (var o = p.octave; o > 5; o--) s += "'";
      for (o = p.octave; o < 4; o++) s += ',';
      return acc + s;
    }

    var line = [], lineBars = 0;
    bars.forEach(function (bar, bi) {
      var barAcc = {}, txt = '', tupLeft = 0;
      bar.items.forEach(function (it) {
        if (it.chord) txt += '"' + it.chord + '"';
        var d = it.d;
        if (it.tuplet) {
          if (!tupLeft) { txt += '(3'; tupLeft = 3; }
          tupLeft--;
          d = d * 3 / 2;
        }
        var len = lengthText(d, unit);
        if (!it.pitches.length) txt += 'z' + len;
        else if (it.pitches.length === 1) txt += noteText(it.pitches[0], barAcc) + len;
        else txt += '[' + it.pitches.map(function (p) { return noteText(p, barAcc); }).join('') + ']' + len;
        if (it.tieNext) txt += '-';
        // a space at each beat keeps the text readable
        var beat = score.time.den === 8 && score.time.num % 3 === 0 ? 1.5 : 1;
        var endT = it.t + it.d;
        if (!tupLeft && Math.abs(endT / beat - Math.round(endT / beat)) < 1e-3) txt += ' ';
      });
      line.push(txt.trim());
      lineBars++;
      if (lineBars === 4 || bi === bars.length - 1) {
        out.push(line.join(' | ') + (bi === bars.length - 1 ? ' |]' : ' |'));
        line = []; lineBars = 0;
      }
    });
    return out.join('\n') + '\n';
  }

  WT.abc = { splitTunebook: splitTunebook, parse: parse, parseAll: parseAll, write: write };
})(typeof window !== 'undefined' ? window : globalThis);
