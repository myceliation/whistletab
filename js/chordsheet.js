/* WhistleTab: chordsheet.js
   Chord sheets: lyrics with chord names. Reads ChordPro ([C]words, {title: ...}) and the common
   "chords on their own line above the words" layout, transposes them and draws them as HTML.
   Released under the Viral Public License. */
(function (root) {
  'use strict';
  var WT = root.WT = root.WT || {};
  var M = WT.music, C = WT.chords;

  var KS = { major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
    minor: [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17] };
  function fit(w, tonic, mode) {
    var prof = [];
    for (var i = 0; i < 12; i++) prof.push(KS[mode][M.mod(i - tonic, 12)]);
    return M.correlate(w, prof);
  }
  var CHORD = /^[A-G][#b♯♭]?(?:maj|min|m|M|dim|aug|sus|add|\+|°|ø|Δ|[0-9]|[#b♯♭]|\(|\)|-|\/[A-G][#b♯♭]?)*$/;
  function isChord(s) { return (CHORD.test(s) && !!C.parse(s)) || /^N\.?C\.?$/i.test(s); }
  function playable(s) { return !!s && !/^N\.?C\.?$/i.test(s); }
  function isChordLine(line) {
    var words = line.trim().split(/\s+/).filter(function (w) { return w && !/^[|:\-–.x0-9()]+$/.test(w); });
    if (!words.length) return false;
    var hits = words.filter(function (w) { return isChord(w.replace(/[()]/g, '')); }).length;
    return hits / words.length >= 0.75;
  }

  /* text -> { title, artist, key, lines: [{kind:'lyric'|'comment'|'blank', chorus, segs:[{chord, text}], text}] } */
  function parse(text) {
    var sheet = { title: '', artist: '', key: '', book: '', lines: [] };
    var raw = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var chorus = false, pending = null;
    function push(line) { line.chorus = chorus; sheet.lines.push(line); }
    function flushPending() { if (pending !== null) { push({ kind: 'lyric', segs: overLine(pending, '') }); pending = null; } }

    raw.forEach(function (line) {
      var d = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i.exec(line);
      if (d) {
        flushPending();
        var name = d[1].toLowerCase(), val = d[2] || '';
        if (name === 'title' || name === 't') sheet.title = val;
        else if (name === 'artist' || name === 'subtitle' || name === 'st' || name === 'composer') { if (!sheet.artist) sheet.artist = val; }
        else if (name === 'key') sheet.key = val;
        else if (name === 'book') sheet.book = val;
        else if (name === 'comment' || name === 'c' || name === 'ci' || name === 'comment_italic' || name === 'highlight') push({ kind: 'comment', text: val });
        else if (name === 'start_of_chorus' || name === 'soc') { chorus = true; push({ kind: 'comment', text: val || 'Chorus' }); }
        else if (name === 'end_of_chorus' || name === 'eoc') chorus = false;
        return;
      }
      if (/^\s*#/.test(line)) return;                                      // ChordPro comment line
      if (/\[[^\]]+\]/.test(line) && inlineChords(line)) { flushPending(); push({ kind: 'lyric', segs: inlineChords(line) }); return; }
      if (isChordLine(line)) { flushPending(); pending = line; return; }
      if (!line.trim()) { flushPending(); push({ kind: 'blank' }); return; }
      if (pending !== null) { push({ kind: 'lyric', segs: overLine(pending, line) }); pending = null; return; }
      if (/^\s*\[?(verse|chorus|bridge|intro|outro|pre-chorus|refrain|instrumental|solo|coda)\b.*\]?:?\s*$/i.test(line) && line.length < 40) { push({ kind: 'comment', text: line.trim().replace(/^\[|\]$/g, '') }); return; }
      push({ kind: 'lyric', segs: [{ chord: '', text: line }] });
    });
    flushPending();
    while (sheet.lines.length && sheet.lines[0].kind === 'blank') sheet.lines.shift();
    if (!sheet.title) {
      var first = sheet.lines.filter(function (l) { return l.kind === 'lyric' && !l.segs.some(function (s) { return s.chord; }); })[0];
      if (first && first.segs[0].text.trim().length < 60 && sheet.lines.indexOf(first) < 3) {
        sheet.title = first.segs[0].text.trim();
        sheet.lines.splice(sheet.lines.indexOf(first), 1);
      }
    }
    return sheet;
  }

  /* "[C]Hello [G]world" -> segments; null if a bracket holds something that is not a chord */
  function inlineChords(line) {
    var segs = [], re = /\[([^\]]*)\]/g, m, last = 0, chord = '', ok = true;
    while ((m = re.exec(line))) {
      if (m[1] && !isChord(m[1].trim())) { ok = false; break; }
      if (m.index > last || chord) segs.push({ chord: chord, text: line.slice(last, m.index) });
      chord = m[1].trim(); last = re.lastIndex;
    }
    if (!ok) return null;
    segs.push({ chord: chord, text: line.slice(last) });
    if (segs.length > 1 && !segs[0].chord && !segs[0].text) segs.shift();
    return segs;
  }

  /* chords on one line, words on the next: split the words at each chord's column */
  function overLine(chordLine, words) {
    var segs = [], re = /\S+/g, m, cols = [];
    while ((m = re.exec(chordLine))) cols.push({ at: m.index, name: m[0].replace(/[()]/g, '') });
    cols = cols.filter(function (c) { return isChord(c.name); });
    if (!cols.length) return [{ chord: '', text: words }];
    while (words.length < cols[cols.length - 1].at) words += ' ';
    if (cols[0].at > 0) segs.push({ chord: '', text: words.slice(0, cols[0].at) });
    cols.forEach(function (c, i) {
      var end = i + 1 < cols.length ? cols[i + 1].at : words.length;
      segs.push({ chord: c.name, text: words.slice(c.at, end) });
    });
    return segs;
  }

  function chordList(sheet) {
    var seen = {}, out = [];
    sheet.lines.forEach(function (l) { (l.segs || []).forEach(function (s) { if (playable(s.chord) && !seen[s.chord]) { seen[s.chord] = 1; out.push(s.chord); } }); });
    return out;
  }

  /* The key: the {key:} line if there is one, else a guess from the chords (first and last chord count extra). */
  function guessKey(sheet) {
    if (sheet.key) return M.keyFromName(sheet.key);
    var seq = [];
    sheet.lines.forEach(function (l) { (l.segs || []).forEach(function (s) { if (playable(s.chord)) seq.push(s.chord); }); });
    if (!seq.length) return M.makeKey(0, 'major');
    var w = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    seq.forEach(function (name, i) {
      var c = C.parse(name); if (!c) return;
      var weight = (i === 0 || i === seq.length - 1) ? 3 : 1;
      C.tones(c).forEach(function (pc, j) { w[pc] += weight * (j === 0 ? 2 : 1); });
    });
    var best = null;
    for (var tonic = 0; tonic < 12; tonic++) ['major', 'minor'].forEach(function (mode) {
      var r = fit(w, tonic, mode);
      if (!best || r > best.r) best = { r: r, tonic: tonic, mode: mode };
    });
    var first = C.parse(seq[0]), last = C.parse(seq[seq.length - 1]);
    // songs nearly always start (or end) on the home chord: prefer it when it is a close call
    var top = best.r;
    [last, first].forEach(function (c) {
      if (!c) return;
      var mode = /^m(?!aj)/.test(c.quality || '') ? 'minor' : 'major';
      var r = fit(w, c.root, mode);
      if (r > top - 0.15) best = { r: r, tonic: c.root, mode: mode };
    });
    var fifths = M.mod((best.tonic + (best.mode === 'minor' ? 3 : 0)) * 7, 12);
    if (fifths > 6) fifths -= 12;
    return M.makeKey(fifths, best.mode);
  }

  function transposeSheet(sheet, semis, key) {
    if (!semis) return sheet;
    var out = JSON.parse(JSON.stringify(sheet));
    out.lines.forEach(function (l) { (l.segs || []).forEach(function (s) { if (playable(s.chord)) s.chord = M.transposeChordName(s.chord, semis, key); }); });
    return out;
  }

  /* Draw it. opts.shape(name) may return the name to print (e.g. the capo shape). */
  function render(container, sheet, opts) {
    opts = opts || {};
    var doc = container.ownerDocument;
    container.textContent = '';
    var box = doc.createElement('div');
    box.className = 'wt-sheet';
    sheet.lines.forEach(function (l, i) {
      var el = doc.createElement('div');
      if (l.kind === 'blank') { el.className = 'cs-blank'; box.appendChild(el); return; }
      if (l.kind === 'comment') { el.className = 'cs-comment'; el.textContent = l.text; box.appendChild(el); return; }
      el.className = 'cs-line' + (l.chorus ? ' cs-chorus' : '');
      var hasChord = l.segs.some(function (s) { return s.chord; });
      if (!hasChord) el.classList.add('cs-plain');
      l.segs.forEach(function (s) {
        var seg = doc.createElement('span');
        seg.className = 'cs-seg';
        if (hasChord) {
          var ch = doc.createElement('b');
          ch.className = 'cs-chord';
          ch.textContent = s.chord ? (opts.shape && playable(s.chord) ? opts.shape(s.chord) : s.chord) : '\u00a0';
          if (playable(s.chord)) {
            ch.setAttribute('data-chord', s.chord);
            ch.tabIndex = 0;
            ch.setAttribute('role', 'button');
            ch.setAttribute('aria-label', s.chord + ' chord. Open all the ways to play it.');
          }
          seg.appendChild(ch);
        }
        var tx = doc.createElement('span');
        tx.className = 'cs-text';
        tx.textContent = s.text.replace(/ /g, '\u00a0') || (s.chord ? '\u00a0\u00a0' : '');
        seg.appendChild(tx);
        el.appendChild(seg);
      });
      box.appendChild(el);
    });
    container.appendChild(box);
    return box;
  }

  /* Write back out as ChordPro. */
  function write(sheet) {
    var out = [];
    if (sheet.title) out.push('{title: ' + sheet.title + '}');
    if (sheet.artist) out.push('{artist: ' + sheet.artist + '}');
    if (sheet.key) out.push('{key: ' + sheet.key + '}');
    sheet.lines.forEach(function (l) {
      if (l.kind === 'blank') out.push('');
      else if (l.kind === 'comment') out.push('{comment: ' + l.text + '}');
      else out.push(l.segs.map(function (s) { return (s.chord ? '[' + s.chord + ']' : '') + s.text; }).join(''));
    });
    return out.join('\n') + '\n';
  }

  /* Does this text look like a chord sheet (rather than ABC or prose)? */
  function looks(text) {
    if (/^\s*X\s*:/m.test(text) && /^\s*K\s*:/m.test(text)) return false;
    if (/\{\s*(title|t|start_of_chorus|soc)\s*[:}]/i.test(text)) return true;
    var s = parse(text), n = chordList(s).length;
    return n >= 2;
  }

  WT.chordsheet = { parse: parse, isChord: isChord, chordList: chordList, guessKey: guessKey, transpose: transposeSheet, render: render, write: write, looks: looks };
  if (typeof module !== 'undefined' && module.exports) module.exports = WT.chordsheet;
})(typeof window !== 'undefined' ? window : globalThis);
