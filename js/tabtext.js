/* WhistleTab: tabtext.js. Reads plain text tab (the kind on tab websites) into a score.
   e|-----0---3-|      top line = highest string. Labels are optional.
   B|---1-------|      Rhythm is not written in text tab, so it is guessed from the spacing:
   ...                 each bar is shared out by how far apart the notes are.
   Exposes WT.tabtext = { looks, parse }. */
(function (root) {
  'use strict';
  var WT = root.WT = root.WT || {};
  var M = WT.music;

  var LABEL = /^\s*([A-Ga-g][#b♯♭]?)\s*(?:\|\||\||:|(?=-))/;
  var BODY = /^[-0-9|:hpbrx\/\\~().*<>=^ sStTvHPBRLlX]+$/;

  function tabLine(line) {
    var m = LABEL.exec(line), label = null, start = 0;
    if (m) { label = m[1]; start = m[0].length; }
    var body = line.slice(start).replace(/\s+$/, '');
    if (!BODY.test(body)) return null;
    var dashes = (body.match(/-/g) || []).length;
    var solid = body.replace(/\s/g, '').length;
    if (dashes < 6 || dashes < solid * 0.4) return null;
    return { label: label, body: body };
  }

  /* Groups of 4 to 7 tab lines in a row */
  function systems(text) {
    var lines = text.replace(/\r/g, '').split('\n'), out = [], cur = [];
    function flush() { if (cur.length >= 4 && cur.length <= 7) out.push(cur); else if (cur.length > 7) out.push(cur.slice(0, 6)); cur = []; }
    lines.forEach(function (l) { var t = tabLine(l); if (t) cur.push(t); else flush(); });
    flush();
    return out;
  }

  function looks(text) { return systems(text || '').length > 0; }

  var PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function labelPc(l) {
    if (!l) return null;
    var pc = PC[l[0].toUpperCase()];
    if (/[#♯]/.test(l)) pc++;
    if (/[b♭]/.test(l.slice(1))) pc--;
    return M.mod(pc, 12);
  }

  /* Pick the instrument whose string count and tuning fit the labels best */
  function pickInstrument(n, labels, want) {
    var list = WT.tab.instruments ? WT.tab.instruments() : null;
    var ids = { 4: ['bass', 'ukulele', 'mandolin', 'banjo', 'baritone-uke', 'ukulele-lowg'], 5: ['bass5'],
      6: ['guitar', 'guitar-dropd', 'guitar-dadgad', 'guitar-openg', 'guitar-opend', 'guitar-eb'], 7: ['guitar7'] }[n] || ['guitar'];
    if (want) { var w = WT.tab.instrument(want); if (w.strings.length === n) return w; }
    var pcs = labels.map(labelPc), best = WT.tab.instrument(ids[0]), bestHits = -1;
    ids.forEach(function (id) {
      var ins = WT.tab.instrument(id), hits = 0;
      ins.strings.forEach(function (p, i) { if (pcs[i] != null && M.mod(p, 12) === pcs[i]) hits++; });
      if (hits > bestHits) { bestHits = hits; best = ins; }
    });
    void list;
    return best;
  }

  var NICE = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
  function snap(d) {
    var best = NICE[0];
    NICE.forEach(function (v) { if (Math.abs(v - d) < Math.abs(best - d)) best = v; });
    return best;
  }

  /* opts: { instrument: id (optional), beatsPerBar: 4 } */
  function parse(text, opts) {
    opts = opts || {};
    var sys = systems(text);
    if (!sys.length) throw new Error('no tab found (it needs 4 to 7 lines of dashes with fret numbers)');
    var n = sys[0].length;
    var labels = sys[0].map(function (l) { return l.label; }).reverse();
    var ins = pickInstrument(n, labels, opts.instrument);
    var tuning = ins.strings.slice();
    labels.forEach(function (l, i) {          // labels can retune strings (drop D and the like)
      var pc = labelPc(l);
      if (pc == null || i >= tuning.length || M.mod(tuning[i], 12) === pc) return;
      var d = M.mod(pc - tuning[i], 12); if (d > 6) d -= 12;
      tuning[i] += d;
    });
    var perBar = opts.beatsPerBar || 4;
    var score = M.newScore();
    var firstLine = (text.replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); })[0] || '').trim();
    if (firstLine && !tabLine(firstLine) && firstLine.length < 70) score.title = firstLine;
    var events = [], notesSeen = 0;

    sys.forEach(function (lines) {
      if (lines.length !== n) return;
      var width = Math.max.apply(null, lines.map(function (l) { return l.body.length; }));
      var bodies = lines.map(function (l) { while (l.body.length < width) l.body += '-'; return l.body; });
      // bar lines: columns where most strings have | (or :)
      var bars = [];
      for (var c = 0; c < width; c++) {
        var k = 0;
        bodies.forEach(function (b) { if (b[c] === '|') k++; });
        if (k >= Math.ceil(n / 2)) bars.push(c);
      }
      if (!bars.length || bars[0] > 2) bars.unshift(-1);
      if (bars[bars.length - 1] < width - 3) bars.push(width);
      // note columns
      var cols = {};
      bodies.forEach(function (b, li) {
        var string = n - 1 - li;           // top line is the highest string
        for (var c = 0; c < width; c++) {
          if (!/[0-9]/.test(b[c]) || /[0-9]/.test(b[c - 1] || '')) continue;
          var num = b[c], wide = false;
          if (/[0-9]/.test(b[c + 1] || '') && +(b[c] + b[c + 1]) <= 24) { num = b[c] + b[c + 1]; wide = true; }
          var at = c;
          if (cols[c - 1] && cols[c - 1].wide) at = c - 1;   // a two-digit fret on another string started a column earlier
          cols[at] = cols[at] || { pitches: [], wide: false };
          cols[at].pitches.push(tuning[string] + (+num));
          if (wide) cols[at].wide = true;
        }
      });
      var starts = Object.keys(cols).map(Number).sort(function (a, b) { return a - b; });
      for (var bi = 0; bi + 1 < bars.length; bi++) {
        var a = bars[bi], z = bars[bi + 1];
        var inBar = starts.filter(function (s) { return s > a && s < z; });
        if (!inBar.length) { if (z - a > 4) events.push({ d: perBar, pitches: [], tie: false }); continue; }
        // gaps between notes, in columns; the bar's padding at each end is not time
        var gaps = inBar.map(function (s, i) { return i + 1 < inBar.length ? inBar[i + 1] - s : 0; });
        var inner = gaps.slice(0, -1).slice().sort(function (x, y) { return x - y; });
        var typical = inner.length ? inner[Math.floor(inner.length / 2)] : Math.max(2, z - inBar[0]);
        gaps[gaps.length - 1] = Math.max(z - inBar[inBar.length - 1], typical);
        var raw = [], lead = inBar[0] - a - 1;
        if (inner.length && lead > typical * 1.5) raw.push({ d: lead - 2, pitches: [] });
        inBar.forEach(function (s, i) { raw.push({ d: gaps[i], pitches: cols[s].pitches.sort(function (x, y) { return x - y; }) }); });
        var cols_ = raw.reduce(function (t, e) { return t + e.d; }, 0);
        var total = 0;
        raw.forEach(function (e) { e.d = snap(e.d / cols_ * perBar); total += e.d; });
        if (Math.abs(total - perBar) > 0.01) {   // make the bar add up: stretch or shrink the longest note
          var longest = raw.reduce(function (m, e) { return e.d > m.d ? e : m; }, raw[0]);
          longest.d = Math.max(0.25, longest.d + perBar - total);
        }
        raw.forEach(function (e) {
          notesSeen += e.pitches.length ? 1 : 0;
          events.push({ d: e.d, pitches: e.pitches.map(function (p) { return p + ins.written; }), tie: false });
        });
      }
    });
    if (!notesSeen) throw new Error('the tab has no fret numbers');
    score.events = events;
    score.key = M.estimateKey(events);
    score.time = { num: perBar, den: 4 };
    score.instrument = ins.id;
    return score;
  }

  WT.tabtext = { looks: looks, parse: parse };
})(typeof window !== 'undefined' ? window : globalThis);
