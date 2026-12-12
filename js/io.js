/* WhistleTab: io.js
   MusicXML, compressed MusicXML (.mxl) and MIDI reading and writing.
   Released under the Viral Public License.

   Everything reads and writes the score model described in music.js.
   Needs music.js loaded first. Works from file:// and in Node 22.
*/
(function (root) {
  'use strict';
  var WT = root.WT = root.WT || {};
  var EPS = 1e-6;
  var DIVISIONS = 24;

  /* ---------- a small XML parser ---------- */

  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, function (m, e) {
      if (e === 'amp') return '&';
      if (e === 'lt') return '<';
      if (e === 'gt') return '>';
      if (e === 'quot') return '"';
      if (e === 'apos') return "'";
      var code = e.charAt(1) === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(code); } catch (err) { return m; }
    });
  }

  function escapeXml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* Returns a node tree: { name, attrs, kids, text } */
  function parseXml(s) {
    s = String(s).replace(/^﻿/, '');
    var top = { name: '#root', attrs: {}, kids: [], text: '' };
    var stack = [top], i = 0, n = s.length;
    while (i < n) {
      var lt = s.indexOf('<', i);
      var cur = stack[stack.length - 1];
      if (lt < 0) { cur.text += decodeEntities(s.slice(i)); break; }
      if (lt > i) cur.text += decodeEntities(s.slice(i, lt));
      var end;
      if (s.substr(lt, 4) === '<!--') {
        end = s.indexOf('-->', lt + 4);
        i = end < 0 ? n : end + 3;
      } else if (s.substr(lt, 9) === '<![CDATA[') {
        end = s.indexOf(']]>', lt + 9);
        if (end < 0) end = n;
        cur.text += s.slice(lt + 9, end);
        i = end + 3;
      } else if (s.charAt(lt + 1) === '?') {
        end = s.indexOf('?>', lt + 2);
        i = end < 0 ? n : end + 2;
      } else if (s.charAt(lt + 1) === '!') {
        var j = lt + 2, depth = 0;
        while (j < n) {
          var ch = s.charAt(j);
          if (ch === '[') depth++;
          else if (ch === ']') depth--;
          else if (ch === '>' && depth <= 0) break;
          j++;
        }
        i = j + 1;
      } else if (s.charAt(lt + 1) === '/') {
        end = s.indexOf('>', lt);
        if (stack.length > 1) stack.pop();
        i = end < 0 ? n : end + 1;
      } else {
        var k = lt + 1, quote = '';
        while (k < n) {
          var c = s.charAt(k);
          if (quote) { if (c === quote) quote = ''; }
          else if (c === '"' || c === "'") quote = c;
          else if (c === '>') break;
          k++;
        }
        var inner = s.slice(lt + 1, k);
        var selfClose = /\/\s*$/.test(inner);
        if (selfClose) inner = inner.replace(/\/\s*$/, '');
        var nm = /^[^\s\/>]+/.exec(inner);
        var node = { name: nm ? nm[0] : '', attrs: {}, kids: [], text: '' };
        var re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, am;
        while ((am = re.exec(inner))) {
          node.attrs[am[1]] = decodeEntities(am[2] !== undefined ? am[2] : am[3]);
        }
        cur.kids.push(node);
        if (!selfClose) stack.push(node);
        i = k + 1;
      }
    }
    return top;
  }

  function kid(n, name) {
    if (!n) return null;
    for (var i = 0; i < n.kids.length; i++) if (n.kids[i].name === name) return n.kids[i];
    return null;
  }
  function kids(n, name) {
    var out = [];
    if (n) for (var i = 0; i < n.kids.length; i++) if (n.kids[i].name === name) out.push(n.kids[i]);
    return out;
  }
  function txt(n) { return n ? n.text.trim() : ''; }
  function num(n, dflt) {
    var v = parseFloat(txt(n));
    return isNaN(v) ? (dflt === undefined ? 0 : dflt) : v;
  }
  function descend(n, name) {
    if (!n) return null;
    for (var i = 0; i < n.kids.length; i++) {
      if (n.kids[i].name === name) return n.kids[i];
      var r = descend(n.kids[i], name);
      if (r) return r;
    }
    return null;
  }

  /* ---------- shared helpers ---------- */

  var KINDS = [
    ['major', ''], ['minor', 'm'], ['dominant', '7'], ['major-seventh', 'maj7'],
    ['minor-seventh', 'm7'], ['diminished', 'dim'], ['augmented', 'aug'],
    ['suspended-fourth', 'sus4'], ['suspended-second', 'sus2'], ['major-sixth', '6'],
    ['minor-sixth', 'm6'], ['dominant-ninth', '9'], ['half-diminished', 'm7b5'],
    ['diminished-seventh', 'dim7'], ['power', '5']
  ];
  var KIND_TO_SUFFIX = {}, SUFFIX_TO_KIND = {};
  KINDS.forEach(function (k) { KIND_TO_SUFFIX[k[0]] = k[1]; SUFFIX_TO_KIND[k[1]] = k[0]; });

  var STEP_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  var UNIT_QUARTERS = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125, breve: 8 };

  function alterText(a) { return a > 0 ? '#' : a < 0 ? 'b' : ''; }

  function roundKey(t) { return Math.round(t * 10000); }

  function toBytes(buf) {
    if (buf instanceof Uint8Array) return buf;
    if (ArrayBuffer.isView(buf)) return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    return new Uint8Array(buf);
  }

  /* notes: [ { on, end, pitch, tie } ] in quarter notes. Builds one voice of events.
     minRest = how much earlier all notes must end than the next onset for a rest to be inserted. */
  function buildEvents(notes, minRest) {
    var groups = {}, order = [];
    notes.forEach(function (nt) {
      var key = roundKey(nt.on);
      if (!groups[key]) { groups[key] = { on: nt.on, notes: [] }; order.push(key); }
      if (nt.on < groups[key].on) groups[key].on = nt.on;
      groups[key].notes.push(nt);
    });
    order.sort(function (a, b) { return a - b; });
    var events = [], starts = [];
    if (order.length && groups[order[0]].on > EPS) {
      events.push({ d: groups[order[0]].on, pitches: [], tie: false });
      starts.push(0);
    }
    order.forEach(function (key, i) {
      var g = groups[key], t = g.on, longest = 0, maxEnd = 0, pcs = [], allTie = true;
      g.notes.forEach(function (nt) {
        longest = Math.max(longest, nt.end - t);
        maxEnd = Math.max(maxEnd, nt.end);
        if (pcs.indexOf(nt.pitch) < 0) pcs.push(nt.pitch);
        if (!nt.tie) allTie = false;
      });
      pcs.sort(function (a, b) { return a - b; });
      var ev = { d: longest, pitches: pcs, tie: allTie };
      var rest = 0;
      if (i + 1 < order.length) {
        var next = groups[order[i + 1]].on;
        if (maxEnd <= next - minRest + EPS) rest = next - (t + longest);
        else ev.d = next - t;
      }
      events.push(ev);
      starts.push(t);
      if (rest > EPS) { events.push({ d: rest, pitches: [], tie: false }); starts.push(t + longest); }
    });
    return { events: events, starts: starts };
  }

  /* ---------- MusicXML reading ---------- */

  function listParts(xmlText) {
    var doc = parseXml(xmlText);
    var list = descend(doc, 'part-list');
    return kids(list, 'score-part').map(function (sp) { return txt(kid(sp, 'part-name')); });
  }

  /* The part most likely to hold the tune: named voice/vocal/melody/lead first; otherwise the part
     whose first staff has the most single notes, highest on average (piano parts are chords and low). */
  function bestPart(xmlText) {
    var names = listParts(xmlText);
    if (names.length < 2) return 0;
    var best = 0, bestScore = -Infinity;
    names.forEach(function (n, i) {
      var s;
      try { s = parseMusicXML(xmlText, { part: i }); } catch (e) { return; }
      var notes = s.events.filter(function (e) { return e.pitches && e.pitches.length; });
      if (!notes.length) return;
      var avg = notes.reduce(function (a, e) { return a + Math.max.apply(null, e.pitches); }, 0) / notes.length;
      var chordy = notes.filter(function (e) { return e.pitches.length > 1; }).length / notes.length;
      var score = Math.min(notes.length, 400) / 4 + (avg - 60) - 150 * chordy;
      var same = names.filter(function (m) { return m === n; }).length;   // Audiveris calls every one-staff part "Voice"
      if (same === 1 && /voice|vocal|melody|lead|sing|soprano|recorder|flute/i.test(n || '')) score += 1000;
      if (/piano|bass|drum|perc|accomp|tab/i.test(n || '')) score -= 200;
      if (i === 0) score += 10;
      if (score > bestScore) { bestScore = score; best = i; }
    });
    return best;
  }

  function chordSymbol(h) {
    var r = kid(h, 'root');
    if (!r) return '';
    var sym = txt(kid(r, 'root-step')) + alterText(num(kid(r, 'root-alter')));
    var suffix = KIND_TO_SUFFIX[txt(kid(h, 'kind'))];
    sym += suffix || '';
    var b = kid(h, 'bass');
    if (b) sym += '/' + txt(kid(b, 'bass-step')) + alterText(num(kid(b, 'bass-alter')));
    return sym;
  }

  function metronomeTempo(m) {
    var unit = UNIT_QUARTERS[txt(kid(m, 'beat-unit'))] || 1;
    if (kid(m, 'beat-unit-dot')) unit *= 1.5;
    var pm = parseFloat(txt(kid(m, 'per-minute')));
    return isNaN(pm) ? 0 : pm * unit;
  }

  function parseMusicXML(xmlText, options) {
    options = options || {};
    var doc = parseXml(xmlText);
    var rootEl = kid(doc, 'score-partwise') || descend(doc, 'score-partwise');
    if (!rootEl) throw new Error('Not a score-partwise MusicXML file.');
    var part = kids(rootEl, 'part')[options.part || 0];
    if (!part) throw new Error('That part is not in the file.');
    var score = WT.music.newScore();

    score.title = txt(kid(kid(rootEl, 'work'), 'work-title')) || txt(kid(rootEl, 'movement-title'));
    kids(kid(rootEl, 'identification'), 'creator').forEach(function (c) {
      if (c.attrs.type === 'composer' && !score.composer) score.composer = txt(c);
    });

    var div = 1, cur = 0, lastOn = 0;
    var notes = [], harms = [];
    var gotKey = false, gotTime = false, gotTempo = false, firstLen = 0;
    var measureList = kids(part, 'measure');

    function takeTempo(el) {
      if (gotTempo || !el) return;
      var sound = el.name === 'sound' ? el : kid(el, 'sound');
      var v = sound ? parseFloat(sound.attrs.tempo) : NaN;
      if (isNaN(v)) {
        var dt = kid(el, 'direction-type');
        v = metronomeTempo(kid(dt, 'metronome'));
      }
      if (v > 0) { score.tempo = v; gotTempo = true; }
    }

    measureList.forEach(function (m, mi) {
      var mStart = cur, maxCur = cur;
      m.kids.forEach(function (n) {
        if (n.name === 'attributes') {
          var dv = num(kid(n, 'divisions'), 0);
          if (dv > 0) div = dv;
          var k = kid(n, 'key');
          if (k && !gotKey && kid(k, 'fifths')) {
            score.key = WT.music.makeKey(num(kid(k, 'fifths')), txt(kid(k, 'mode')) === 'minor' ? 'minor' : 'major');
            gotKey = true;
          }
          var tm = kid(n, 'time');
          if (tm && !gotTime && num(kid(tm, 'beats'), 0) > 0 && num(kid(tm, 'beat-type'), 0) > 0) {
            score.time = { num: Math.round(num(kid(tm, 'beats'))), den: Math.round(num(kid(tm, 'beat-type'))) };
            gotTime = true;
          }
        } else if (n.name === 'note') {
          var grace = !!kid(n, 'grace'), isChord = !!kid(n, 'chord');
          var dur = grace ? 0 : num(kid(n, 'duration')) / div;
          var on = isChord ? lastOn : cur;
          if (!grace && !isChord) { lastOn = cur; cur += dur; }
          var pitch = kid(n, 'pitch');
          var staff = txt(kid(n, 'staff')) || '1';
          if (!grace && pitch && staff === '1' && n.attrs['print-object'] !== 'no') {
            var step = txt(kid(pitch, 'step'));
            var midi = (Math.round(num(kid(pitch, 'octave'))) + 1) * 12 + (STEP_PC[step] || 0) +
              Math.round(num(kid(pitch, 'alter')));
            var tied = kids(n, 'tie').some(function (t) { return t.attrs.type === 'start'; });
            notes.push({ on: on, end: on + dur, pitch: midi, tie: tied });
          }
        } else if (n.name === 'backup') {
          cur -= num(kid(n, 'duration')) / div;
        } else if (n.name === 'forward') {
          cur += num(kid(n, 'duration')) / div;
        } else if (n.name === 'harmony') {
          var sym = chordSymbol(n);
          if (sym) harms.push({ t: cur + num(kid(n, 'offset')) / div, sym: sym });
        } else if (n.name === 'direction' || n.name === 'sound') {
          takeTempo(n);
        }
        maxCur = Math.max(maxCur, cur);
      });
      if (mi === 0) firstLen = maxCur - mStart;
      cur = maxCur;
    });

    var built = buildEvents(notes, 0.25);
    score.events = built.events;
    harms.forEach(function (h) {
      for (var i = 0; i < built.starts.length; i++) {
        if (built.starts[i] >= h.t - 1e-4) {
          if (!score.events[i].chord) score.events[i].chord = h.sym;
          break;
        }
      }
    });
    var barLen = WT.music.barLength(score);
    score.pickup = (measureList.length > 1 && firstLen > EPS && firstLen < barLen - 1e-3)
      ? Math.round(firstLen * 1e6) / 1e6 : 0;
    return score;
  }

  /* ---------- .mxl (ZIP) reading ---------- */

  function inflateRaw(data) {
    var ds = new DecompressionStream('deflate-raw');
    var writer = ds.writable.getWriter();
    writer.write(data).catch(function () {});
    writer.close().catch(function () {});
    var reader = ds.readable.getReader(), chunks = [], total = 0;
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) {
          var out = new Uint8Array(total), p = 0;
          chunks.forEach(function (c) { out.set(c, p); p += c.length; });
          return out;
        }
        chunks.push(r.value); total += r.value.length;
        return pump();
      });
    }
    return pump();
  }

  function unzipMxl(arrayBuffer) {
    return new Promise(function (resolve) {
      var b = toBytes(arrayBuffer);
      var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      var eocd = -1, i;
      for (i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
        if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
      }
      if (eocd < 0) throw new Error('This is not a ZIP / MXL file.');
      var count = dv.getUint16(eocd + 10, true), p = dv.getUint32(eocd + 16, true);
      var entries = [], dec = new TextDecoder('utf-8');
      for (i = 0; i < count; i++) {
        if (dv.getUint32(p, true) !== 0x02014b50) break;
        var nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true),
          commentLen = dv.getUint16(p + 32, true);
        entries.push({
          method: dv.getUint16(p + 10, true), size: dv.getUint32(p + 20, true),
          offset: dv.getUint32(p + 42, true), name: dec.decode(b.subarray(p + 46, p + 46 + nameLen))
        });
        p += 46 + nameLen + extraLen + commentLen;
      }
      function find(name) {
        for (var j = 0; j < entries.length; j++) if (entries[j].name === name) return entries[j];
        return null;
      }
      function read(e) {
        var o = e.offset;
        var start = o + 30 + dv.getUint16(o + 26, true) + dv.getUint16(o + 28, true);
        var data = b.subarray(start, start + e.size);
        if (e.method === 0) return Promise.resolve(data);
        if (e.method === 8) return inflateRaw(data);
        return Promise.reject(new Error('Unsupported ZIP compression method ' + e.method + '.'));
      }
      function text(e) { return read(e).then(function (d) { return dec.decode(d); }); }
      function fallback() {
        for (var j = 0; j < entries.length; j++) {
          if (/^META-INF\//i.test(entries[j].name)) continue;
          if (/\.(xml|musicxml)$/i.test(entries[j].name)) return text(entries[j]);
        }
        throw new Error('No MusicXML file found inside the archive.');
      }
      var cont = find('META-INF/container.xml');
      if (!cont) return resolve(fallback());
      resolve(text(cont).then(function (xml) {
        var rf = descend(parseXml(xml), 'rootfile');
        var target = rf ? find(rf.attrs['full-path']) : null;
        return target ? text(target) : fallback();
      }));
    });
  }

  /* ---------- MusicXML writing ---------- */

  function parseChordSymbol(sym) {
    var m = /^([A-G])([#b]?)(.*?)(?:\/([A-G])([#b]?))?$/.exec(String(sym || '').trim());
    return m ? { step: m[1], alter: m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0, suffix: m[3],
      bassStep: m[4] || '', bassAlter: m[5] === '#' ? 1 : m[5] === 'b' ? -1 : 0 } : null;
  }

  function harmonyXml(sym) {
    var c = parseChordSymbol(sym);
    if (!c) return '';
    var known = SUFFIX_TO_KIND.hasOwnProperty(c.suffix);
    var s = '<harmony><root><root-step>' + c.step + '</root-step>' +
      (c.alter ? '<root-alter>' + c.alter + '</root-alter>' : '') + '</root>';
    s += known ? '<kind>' + SUFFIX_TO_KIND[c.suffix] + '</kind>'
      : '<kind text="' + escapeXml(c.suffix) + '">major</kind>';
    if (c.bassStep) {
      s += '<bass><bass-step>' + c.bassStep + '</bass-step>' +
        (c.bassAlter ? '<bass-alter>' + c.bassAlter + '</bass-alter>' : '') + '</bass>';
    }
    return s + '</harmony>';
  }

  function toMusicXML(score, options) {
    options = options || {};
    var clef = options.clef || 'treble';
    var partName = options.partName || 'Melody';
    var bars = WT.music.measures(score);
    var barLen = WT.music.barLength(score);
    var x = [];
    x.push('<?xml version="1.0" encoding="UTF-8"?>');
    x.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" ' +
      '"http://www.musicxml.org/dtds/partwise.dtd">');
    x.push('<score-partwise version="4.0">');
    if (score.title) x.push('<work><work-title>' + escapeXml(score.title) + '</work-title></work>');
    x.push('<identification>' +
      (score.composer ? '<creator type="composer">' + escapeXml(score.composer) + '</creator>' : '') +
      '<encoding><software>WhistleTab</software></encoding></identification>');
    x.push('<part-list><score-part id="P1"><part-name>' + escapeXml(partName) +
      '</part-name></score-part></part-list>');
    x.push('<part id="P1">');
    if (!bars.length) bars = [{ index: 0, length: barLen, items: [], empty: true }];

    bars.forEach(function (bar, bi) {
      var number = score.pickup > EPS && bars[0].pickup ? bi : bi + 1;
      var head = '<measure number="' + number + '"' + (bar.pickup && bi === 0 ? ' implicit="yes"' : '') + '>';
      x.push(head);
      if (bi === 0) {
        x.push('<attributes><divisions>' + DIVISIONS + '</divisions><key><fifths>' + score.key.fifths +
          '</fifths><mode>' + score.key.mode + '</mode></key><time><beats>' + score.time.num +
          '</beats><beat-type>' + score.time.den + '</beat-type></time><clef>' +
          (clef === 'bass' ? '<sign>F</sign><line>4</line>'
            : '<sign>G</sign><line>2</line>' + (clef === 'treble8vb' ? '<clef-octave-change>-1</clef-octave-change>' : '')) +
          '</clef></attributes>');
        x.push('<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>' +
          '<per-minute>' + score.tempo + '</per-minute></metronome></direction-type>' +
          '<sound tempo="' + score.tempo + '"/></direction>');
      }
      if (bar.empty) {
        x.push('<note><rest measure="yes"/><duration>' + Math.round(barLen * DIVISIONS) +
          '</duration><voice>1</voice></note>');
      }
      bar.items.forEach(function (it) {
        if (it.chord) x.push(harmonyXml(it.chord));
        var dur = Math.round(it.d * DIVISIONS);
        var pos = options.positions && options.positions[it.ev];
        var list = it.pitches.length ? it.pitches : [null];
        list.forEach(function (midi, k) {
          var n = '<note>' + (k > 0 ? '<chord/>' : '');
          if (midi === null) n += '<rest/>';
          else {
            var pn = WT.music.pitchName(midi, score.key);
            n += '<pitch><step>' + pn.step + '</step>' + (pn.alter ? '<alter>' + pn.alter + '</alter>' : '') +
              '<octave>' + pn.octave + '</octave></pitch>';
          }
          n += '<duration>' + dur + '</duration>';
          if (midi !== null && it.tiePrev) n += '<tie type="stop"/>';
          if (midi !== null && it.tieNext) n += '<tie type="start"/>';
          n += '<voice>1</voice><type>' + it.type + '</type>';
          for (var d = 0; d < it.dots; d++) n += '<dot/>';
          if (it.tuplet) n += '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
          var nots = '';
          if (midi !== null && it.tiePrev) nots += '<tied type="stop"/>';
          if (midi !== null && it.tieNext) nots += '<tied type="start"/>';
          if (midi !== null && pos) {
            for (var q = 0; q < pos.length; q++) {
              if (pos[q] && pos[q].pitch === midi) {
                nots += '<technical><string>' + pos[q].string + '</string><fret>' + pos[q].fret + '</fret></technical>';
                break;
              }
            }
          }
          if (nots) n += '<notations>' + nots + '</notations>';
          x.push(n + '</note>');
        });
      });
      x.push('</measure>');
    });
    x.push('</part>');
    x.push('</score-partwise>');
    return x.join('\n') + '\n';
  }

  /* ---------- MIDI reading ---------- */

  function readMidiFile(buf) {
    var b = toBytes(buf);
    function u16(p) { return (b[p] << 8) | b[p + 1]; }
    function u32(p) { return ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3]; }
    function str(p, n) { var s = ''; for (var i = 0; i < n; i++) s += String.fromCharCode(b[p + i]); return s; }
    if (b.length < 14 || str(0, 4) !== 'MThd') throw new Error('This is not a MIDI file.');
    var hdrLen = u32(4), division = u16(12);
    var ppq = (division & 0x8000) ? 480 : (division || 480);
    var tracks = [], pos = 8 + hdrLen;
    while (pos + 8 <= b.length) {
      var len = u32(pos + 4), start = pos + 8, end = Math.min(b.length, start + len);
      if (str(pos, 4) === 'MTrk') tracks.push(readTrack(b, start, end));
      pos = start + len;
    }
    return { ppq: ppq, tracks: tracks };
  }

  function readTrack(b, p, end) {
    var tr = { name: '', notes: [], tempo: null, time: null, key: null };
    var tick = 0, run = 0, open = {};
    function vlq() {
      var v = 0, c;
      do { c = b[p++]; v = v * 128 + (c & 127); } while ((c & 128) && p < end);
      return v;
    }
    while (p < end) {
      tick += vlq();
      var st = b[p];
      if (st === 0xFF) {
        var type = b[p + 1]; p += 2;
        var len = vlq(), data = b.subarray(p, p + len);
        p += len;
        if (type === 0x03 && !tr.name) tr.name = String.fromCharCode.apply(null, data);
        else if (type === 0x51 && !tr.tempo && len >= 3) {
          tr.tempo = { tick: tick, value: 60000000 / ((data[0] << 16) | (data[1] << 8) | data[2]) };
        } else if (type === 0x58 && !tr.time && len >= 2) {
          tr.time = { tick: tick, num: data[0], den: Math.pow(2, data[1]) };
        } else if (type === 0x59 && !tr.key && len >= 2) {
          tr.key = { tick: tick, fifths: data[0] > 127 ? data[0] - 256 : data[0], minor: data[1] === 1 };
        } else if (type === 0x2F) break;
      } else if (st === 0xF0 || st === 0xF7) {
        p++;
        p += vlq();
      } else {
        if (st & 0x80) { run = st; p++; } else st = run;
        var hi = st & 0xF0, ch = st & 15;
        var d1 = b[p++], d2 = (hi === 0xC0 || hi === 0xD0) ? 0 : b[p++];
        if (ch === 9) continue;
        var key = ch * 128 + d1;
        if (hi === 0x90 && d2 > 0) {
          (open[key] = open[key] || []).push(tick);
        } else if (hi === 0x80 || hi === 0x90) {
          if (open[key] && open[key].length) tr.notes.push({ on: open[key].shift(), off: tick, pitch: d1 });
        }
      }
    }
    Object.keys(open).forEach(function (k) {
      open[k].forEach(function (on) { tr.notes.push({ on: on, off: Math.max(tick, on), pitch: k % 128 }); });
    });
    tr.notes.sort(function (a, b2) { return a.on - b2.on; });
    return tr;
  }

  function listMidiTracks(arrayBuffer) {
    return readMidiFile(arrayBuffer).tracks.map(function (t, i) {
      return { index: i, name: t.name, notes: t.notes.length };
    });
  }

  function parseMidi(arrayBuffer, options) {
    options = options || {};
    var grid = options.grid > 0 ? options.grid : 0.25;
    var file = readMidiFile(arrayBuffer), tracks = file.tracks;
    var ti = options.track;
    if (ti === undefined || ti === null) {
      ti = 0;
      tracks.forEach(function (t, i) { if (t.notes.length > tracks[ti].notes.length) ti = i; });
    }
    var score = WT.music.newScore();
    score.tempo = 120;
    var tempo = null, time = null, key = null;
    function earliest(a, v) { return (v && (!a || v.tick < a.tick)) ? v : a; }
    tracks.forEach(function (t) { tempo = earliest(tempo, t.tempo); time = earliest(time, t.time); key = earliest(key, t.key); });
    if (tempo) score.tempo = Math.round(tempo.value * 100) / 100;
    if (time) score.time = { num: time.num, den: time.den };
    if (key) score.key = WT.music.makeKey(key.fifths, key.minor ? 'minor' : 'major');
    var tr = tracks[ti];
    if (!tr) return score;
    var notes = tr.notes.map(function (n) {
      var s = Math.round(n.on / file.ppq / grid), e = Math.round(n.off / file.ppq / grid);
      if (e <= s) e = s + 1;
      return { on: s * grid, end: e * grid, pitch: n.pitch, tie: false };
    });
    score.events = buildEvents(notes, 0.5).events.map(function (ev) {
      ev.d = Math.max(grid, ev.d);
      return ev;
    });
    return score;
  }

  /* ---------- MIDI writing ---------- */

  function toMidi(score, options) {
    options = options || {};
    var PPQ = 480;
    var program = options.program === undefined ? 24 : options.program;
    var shift = options.transpose || 0;
    var t = 0, open = {}, notes = [];
    score.events.forEach(function (e) {
      var next = {};
      (e.pitches || []).forEach(function (p) {
        var n = open[p];
        if (!n) { n = { on: t, end: t, pitch: p }; notes.push(n); }
        n.end = t + e.d;
        if (e.tie) next[p] = n;
      });
      open = next;
      t += e.d;
    });
    var evs = [];
    notes.forEach(function (n) {
      var p = Math.max(0, Math.min(127, n.pitch + shift));
      var on = Math.round(n.on * PPQ), off = Math.max(on + 1, Math.round(n.end * PPQ));
      evs.push({ tick: on, order: 1, bytes: [0x90, p, 90] });
      evs.push({ tick: off, order: 0, bytes: [0x80, p, 0] });
    });
    evs.sort(function (a, b) { return a.tick - b.tick || a.order - b.order; });

    var out = [];
    function vlq(n) {
      var r = [n & 0x7f];
      n = Math.floor(n / 128);
      while (n > 0) { r.unshift((n & 0x7f) | 0x80); n = Math.floor(n / 128); }
      return r;
    }
    function push(arr) { for (var i = 0; i < arr.length; i++) out.push(arr[i]); }
    var us = Math.round(60000000 / (score.tempo || 100));
    var den = score.time.den, dd = 0;
    while (den > 1) { den >>= 1; dd++; }
    if (score.title) {
      var nameBytes = Array.prototype.slice.call(new TextEncoder().encode(score.title));
      push([0, 0xFF, 0x03]); push(vlq(nameBytes.length)); push(nameBytes);
    }
    push([0, 0xFF, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255]);
    push([0, 0xFF, 0x58, 4, score.time.num, dd, 24, 8]);
    push([0, 0xFF, 0x59, 2, score.key.fifths & 255, score.key.mode === 'minor' ? 1 : 0]);
    push([0, 0xC0, program & 127]);
    var last = 0;
    evs.forEach(function (e) { push(vlq(e.tick - last)); push(e.bytes); last = e.tick; });
    push([0, 0xFF, 0x2F, 0]);

    var head = [0x4D, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (PPQ >> 8) & 255, PPQ & 255];
    var len = out.length;
    var trk = [0x4D, 0x54, 0x72, 0x6B, (len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255];
    var res = new Uint8Array(head.length + trk.length + len);
    res.set(head, 0); res.set(trk, head.length); res.set(out, head.length + trk.length);
    return res;
  }

  WT.io = {
    parseMusicXML: parseMusicXML, listParts: listParts, bestPart: bestPart, unzipMxl: unzipMxl,
    toMusicXML: toMusicXML, parseMidi: parseMidi, listMidiTracks: listMidiTracks, toMidi: toMidi
  };
})(typeof window !== 'undefined' ? window : globalThis);
