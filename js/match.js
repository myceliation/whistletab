/* Whistle to Tab: match.js
   Name that tune: compare a short run of notes with every tune in the list.
   The comparison uses the steps between notes, so it does not matter what key
   or how fast the tune was whistled.
   Released under the Viral Public License. */
(function (root) {
  'use strict';
  var WT = root.WT = root.WT || {};
  var M = WT.music;

  /* tunes: [ { title, composer, abc } ]. Each tune is parsed the first time it is needed. */
  function Index(tunes) { this.tunes = tunes || []; }

  Index.prototype.line = function (i) {
    var t = this.tunes[i];
    if (!t._line) {
      try { t._line = M.melodyLine(WT.abc.parse(t.abc)); } catch (e) { t._line = []; }
    }
    return t._line;
  };

  Index.prototype.score = function (i) {
    var s = WT.abc.parse(this.tunes[i].abc);
    if (!s.title) s.title = this.tunes[i].title;
    if (!s.composer) s.composer = this.tunes[i].composer || '';
    return s;
  };

  Index.prototype.add = function (tunes) {
    var seen = {}, added = 0, self = this;
    this.tunes.forEach(function (t) { seen[t.title.toLowerCase()] = 1; });
    tunes.forEach(function (t) {
      var k = (t.title || '').toLowerCase();
      if (!k || seen[k]) return;
      seen[k] = 1; self.tunes.push(t); added++;
    });
    return added;
  };

  function stepCost(a, b) {
    var d = Math.abs(a - b);
    return d === 0 ? 0 : d === 1 ? 0.5 : d === 2 ? 0.8 : 1;
  }

  /* How well does the query fit somewhere inside the tune?
     q, t: [ { pitch, d } ]. Returns { cost, end } where end = index of the last matched tune note. */
  function align(q, t) {
    var m = q.length - 1, n = t.length - 1;      // numbers of steps
    if (m < 1 || n < 1) return { cost: Infinity, end: 0 };
    var qi = [], qr = [], ti = [], tr = [], i, j;
    for (i = 0; i < m; i++) { qi.push(q[i + 1].pitch - q[i].pitch); qr.push(Math.log(q[i + 1].d / q[i].d) / Math.LN2); }
    for (j = 0; j < n; j++) { ti.push(t[j + 1].pitch - t[j].pitch); tr.push(Math.log(t[j + 1].d / t[j].d) / Math.LN2); }
    var prev = new Float64Array(n + 1), cur = new Float64Array(n + 1);
    for (i = 1; i <= m; i++) {
      var a = qi[i - 1];
      // a note the whistler added: cheap if it only repeats the pitch
      var insQ = a === 0 ? 0.35 : 1;
      cur[0] = prev[0] + insQ;
      for (j = 1; j <= n; j++) {
        var b = ti[j - 1];
        var rhythm = (i < m) ? Math.min(2, Math.abs(qr[i - 1] - tr[j - 1])) * 0.12 : 0;
        var sub = prev[j - 1] + stepCost(a, b) + rhythm;
        var del = cur[j - 1] + (b === 0 ? 0.35 : 1);       // a tune note the whistler left out
        var ins = prev[j] + insQ;
        cur[j] = Math.min(sub, del, ins);
      }
      var tmp = prev; prev = cur; cur = tmp;
    }
    var best = Infinity, end = 0;
    for (j = 1; j <= n; j++) if (prev[j] < best) { best = prev[j]; end = j; }
    return { cost: best, end: end };
  }

  /* notes: [ { pitch, d } ] (d in any unit). Returns the best matches, best first:
     [ { index, title, composer, score 0..1, transpose } ]
     transpose = semitones to add to the tune to put it in the key that was whistled. */
  Index.prototype.search = function (notes, opts) {
    opts = opts || {};
    var out = [];
    if (!notes || notes.length < 4) return out;
    var q = notes.map(function (n) { return { pitch: n.pitch, d: Math.max(0.05, n.d) }; });
    for (var i = 0; i < this.tunes.length; i++) {
      var line = this.line(i);
      if (line.length < 4) continue;
      var r = align(q, line);
      var steps = q.length - 1;
      var score = Math.max(0, 1 - r.cost / steps);
      // a short query fits many tunes by chance: ask more of it
      var startBonus = (r.end - steps <= 1) ? 0.02 : 0;
      var endNote = line[Math.min(line.length - 1, r.end)];
      out.push({ index: i, title: this.tunes[i].title, composer: this.tunes[i].composer || '',
        score: Math.min(1, score + startBonus), transpose: q[q.length - 1].pitch - endNote.pitch });
    }
    out.sort(function (a, b) { return b.score - a.score; });
    return out.slice(0, opts.top || 5);
  };

  WT.match = { Index: Index, align: align };
})(typeof window !== 'undefined' ? window : globalThis);
