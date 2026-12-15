/* WhistleTab: app.js
   The page: microphone, files, tune list, settings, playback and editing.
   Released under the Viral Public License. */
(function () {
  'use strict';
  var WT = window.WT, M = WT.music;
  function $(id) { return document.getElementById(id); }
  function make(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

  var state = { source: null, view: null, positions: null, selected: -1, semis: 0, oct: 0, version: 0, auto: null, note: '' };
  var index = new WT.match.Index(WT.TUNES.slice());
  var lastFile = null;

  /* ---------- settings ---------- */

  var SAVED = ['sel-instr', 'sel-capo', 'sel-position', 'chk-lefty', 'chk-staff', 'chk-tab', 'chk-chords', 'chk-boxes',
    'chk-letters', 'chk-board', 'sel-range', 'sel-grid'];
  function saveSettings() {
    var o = {};
    SAVED.forEach(function (id) { var e = $(id); o[id] = e.type === 'checkbox' ? e.checked : e.value; });
    try { localStorage.setItem('wt.settings', JSON.stringify(o)); } catch (e) { /* private mode */ }
  }
  function loadSettings() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem('wt.settings') || '{}'); } catch (e) { o = {}; }
    SAVED.forEach(function (id) {
      if (!(id in o)) return;
      var e = $(id);
      if (e.type === 'checkbox') e.checked = !!o[id]; else e.value = o[id];
    });
  }
  function options() {
    return { instrument: WT.tab.instrument($('sel-instr').value), capo: +$('sel-capo').value,
      position: +$('sel-position').value, openStrings: true };
  }

  /* ---------- the score on screen ---------- */

  var KEYS = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'Ebm', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm'];

  function setScore(score, note, keepView) {
    stop();
    state.sheet = null;
    $('score-section').classList.remove('sheet-mode');
    delete score.barLens; delete score.warnings;
    state.source = score; state.semis = 0; state.selected = -1; state.version++; state.note = note || '';
    $('score-section').hidden = false;
    $('sel-time').value = score.time.num + '/' + score.time.den;
    if ($('sel-time').value !== score.time.num + '/' + score.time.den) {
      $('sel-time').appendChild(new Option(score.time.num + '/' + score.time.den));
      $('sel-time').value = score.time.num + '/' + score.time.den;
    }
    $('num-pickup').value = +(+score.pickup).toFixed(3);
    $('num-tempo').value = Math.round(score.tempo);
    refresh();
    if (!keepView) $('score-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function refresh() {
    if (state.sheet) { drawSheet(); return; }
    if (!state.source) return;
    var opts = options();
    var s = M.transpose(state.source, state.semis);
    var octSel = $('sel-octave').value, oct;
    if (octSel === 'auto') {
      var k = [state.version, state.semis, opts.instrument.id, opts.capo, opts.position].join('|');
      if (!state.auto || state.auto.key !== k) state.auto = { key: k, val: WT.tab.autoOctave(s, opts) };
      oct = state.auto.val;
    } else oct = +octSel;
    state.oct = oct;
    state.view = M.transpose(s, oct * 12);
    state.assigned = WT.tab.assign(state.view, opts);
    state.positions = state.assigned.positions;
    if (state.selected >= state.view.events.length) state.selected = state.view.events.length - 1;
    fillKeyControls();
    draw();
  }

  function fillKeyControls() {
    var v = state.view, src = state.source;
    var tr = $('sel-transpose'), n;
    tr.textContent = '';
    for (n = 6; n >= -6; n--) {
      var k = M.transpose({ key: src.key, events: [] }, n).key;
      var o = new Option(n === 0 ? 'no change (' + M.keyName(k) + ')' : (n > 0 ? 'up ' : 'down ') + Math.abs(n) + ' to ' + M.keyName(k), String(n));
      tr.appendChild(o);
    }
    tr.value = String(state.semis);
    var ks = $('sel-key');
    if (!ks.options.length) KEYS.forEach(function (name) { ks.appendChild(new Option(M.keyName(M.keyFromName(name)), name)); });
    for (n = 0; n < KEYS.length; n++) {
      var kk = M.keyFromName(KEYS[n]);
      if (kk.fifths === v.key.fifths && kk.mode === v.key.mode) { ks.value = KEYS[n]; break; }
    }
  }

  /* A chord box you can tap: it opens the pop-up with every way to play the chord. */
  function chordFigure(name) {
    var fig = make('figure');
    fig.setAttribute('data-chord', name);
    fig.tabIndex = 0;
    fig.setAttribute('role', 'button');
    fig.setAttribute('aria-label', name + ' chord. Open all the ways to play it.');
    return fig;
  }

  function draw() {
    if (state.sheet) { drawSheet(); return; }
    var v = state.view, opts = options();
    if (!v) return;
    $('score-title').textContent = (v.title || 'Untitled') + (v.composer ? ' (' + v.composer + ')' : '');
    var notes = v.events.filter(function (e) { return e.pitches.length; }).length;
    var info = M.keyName(v.key) + ', ' + v.time.num + '/' + v.time.den + ', ' + Math.round(v.tempo) + ' beats a minute, ' + notes + ' notes.';
    if (state.oct) info += ' Moved ' + Math.abs(state.oct) + (Math.abs(state.oct) === 1 ? ' octave ' : ' octaves ') + (state.oct < 0 ? 'down' : 'up') + ' to fit the instrument.';
    if (opts.instrument.written === 12) info += ' The staff is written the way guitar music is: it sounds an octave lower than written.';
    $('score-info').textContent = info;
    var warn = [];
    if (state.note) warn.push(state.note);
    if (state.assigned.missing) warn.push(state.assigned.missing + (state.assigned.missing === 1 ? ' note is' : ' notes are') +
      ' outside this instrument\'s range and marked “?” in the tab. Try another octave.');
    if (state.assigned.reduced) warn.push(state.assigned.reduced + (state.assigned.reduced === 1 ? ' chord was' : ' chords were') +
      ' thinned out to fit one hand. The top note is always kept.');
    var noteEl = $('score-note');
    noteEl.textContent = warn.join(' ');
    if (!WT.chords.hasChords(v) && v.events.length) {
      noteEl.appendChild(document.createTextNode((warn.length ? ' ' : '') + 'No chord names in this music.'));
      var sb = make('button', '', 'Suggest chords'); sb.type = 'button';
      sb.addEventListener('click', function () { $('btn-chords').click(); });
      noteEl.appendChild(sb);
    }
    noteEl.hidden = !noteEl.textContent;

    var boxes = $('chord-boxes');
    boxes.textContent = '';
    if ($('chk-boxes').checked) {
      WT.chords.listChords(v).slice(0, 24).forEach(function (name) {
        var cs = WT.tab.chordShapes(name, opts, 1);
        if (!cs.shapes.length) return;
        var fig = chordFigure(name);
        fig.appendChild(WT.render.chordBox(name, cs.shapes[0], { lefty: $('chk-lefty').checked }));
        if (opts.capo) fig.appendChild(make('figcaption', '', cs.shapeName + ' shape'));
        boxes.appendChild(fig);
      });
    }

    var holder = $('score');
    WT.render.score(holder, v, $('chk-tab').checked ? state.positions : null, {
      instrument: opts.instrument, staff: $('chk-staff').checked, tab: $('chk-tab').checked,
      chords: $('chk-chords').checked, letters: $('chk-letters').checked,
      width: Math.max(320, holder.clientWidth - 4)
    });
    mark('sel', state.selected);
    drawBoard(state.selected);
    showEditBar();
  }

  /* ---------- chord sheets (lyrics with chords) ---------- */

  function openChordPro(text, note, keepView) {
    stop();
    var sheet = WT.chordsheet.parse(text);
    if (!sheet.lines.length) throw new Error('nothing in it');
    state.sheet = { src: sheet, key: WT.chordsheet.guessKey(sheet) };
    state.source = state.view = null; state.semis = 0; state.selected = -1; state.note = note || '';
    $('score-section').hidden = false;
    $('score-section').classList.add('sheet-mode');
    $('editbar').hidden = true;
    drawSheet();
    if (!keepView) $('score-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function drawSheet() {
    var sh = state.sheet, opts = options(), src = sh.src;
    var key = M.transpose({ key: sh.key, events: [] }, state.semis).key;
    var view = WT.chordsheet.transpose(src, state.semis, key);
    sh.view = view;
    $('score-title').textContent = (src.title || 'Untitled') + (src.artist ? ' (' + src.artist + ')' : '');
    var names = WT.chordsheet.chordList(view);
    $('score-info').textContent = 'Chord sheet. ' + names.length + ' chords, key of ' + M.keyName(key) + (src.key ? '' : ' (a guess from the chords)') + '.' +
      (opts.capo ? ' Capo on fret ' + opts.capo + ': the chord names show the shapes to finger.' : '');
    var tr = $('sel-transpose'), n;
    tr.textContent = '';
    for (n = 6; n >= -6; n--) {
      var k = M.transpose({ key: sh.key, events: [] }, n).key;
      tr.appendChild(new Option(n === 0 ? 'no change (' + M.keyName(k) + ')' : (n > 0 ? 'up ' : 'down ') + Math.abs(n) + ' to ' + M.keyName(k), String(n)));
    }
    tr.value = String(state.semis);
    var noteEl = $('score-note');
    noteEl.textContent = state.note;
    noteEl.hidden = !state.note;
    var boxes = $('chord-boxes');
    boxes.textContent = '';
    var shapeName = {};
    names.forEach(function (name) {
      var cs = WT.tab.chordShapes(name, opts, 1);
      shapeName[name] = opts.capo ? cs.shapeName : name;
      if (!$('chk-boxes').checked || !cs.shapes.length || boxes.children.length >= 40) return;
      var fig = chordFigure(name);
      fig.appendChild(WT.render.chordBox(opts.capo ? cs.shapeName : name, cs.shapes[0], { lefty: $('chk-lefty').checked }));
      if (opts.capo) fig.appendChild(make('figcaption', '', 'sounds ' + name));
      boxes.appendChild(fig);
    });
    WT.chordsheet.render($('score'), view, { shape: function (c) { return shapeName[c] || c; } });
    $('board-wrap').hidden = true;
  }

  function mark(cls, ev) {
    var holder = $('score');
    Array.prototype.forEach.call(holder.querySelectorAll('.ev.' + cls), function (e) { e.classList.remove(cls); });
    if (ev < 0) return;
    Array.prototype.forEach.call(holder.querySelectorAll('.ev[data-ev="' + ev + '"]'), function (e) { e.classList.add(cls); });
  }

  function drawBoard(ev) {
    var wrap = $('board-wrap');
    wrap.hidden = !$('chk-board').checked;
    if (wrap.hidden || !state.view) return;
    var opts = options(), cfg = WT.tab.setup(opts), marks = [], seen = {};
    var flat = M.makeKey(state.view.key.fifths, state.view.key.mode);
    state.positions.forEach(function (p) {
      (p || []).forEach(function (x) {
        var id = x.s + ':' + x.f;
        if (!seen[id]) { seen[id] = 1; marks.push({ s: x.s, f: x.f, kind: 'used' }); }
      });
    });
    var info = 'Tap a note in the music to see where it is played.';
    var now = ev >= 0 ? state.positions[ev] : null;
    if (now) {
      var parts = [];
      now.forEach(function (x) {
        var label = M.noteLabel(x.pitch, flat, false);
        for (var s = 0; s < cfg.strings.length; s++) {
          var f = x.pitch - opts.instrument.written - cfg.strings[s];
          if (f >= 0 && f <= cfg.maxFret && !(s === x.s && f === x.f)) marks.push({ s: s, f: f, kind: 'alt', label: label });
        }
        marks.push({ s: x.s, f: x.f, kind: 'now', label: label });
        parts.push(label + ': string ' + (cfg.strings.length - x.s) + ' (' + WT.tab.stringLabel(cfg.strings[x.s]) + '), ' +
          (x.f === 0 ? 'open' : 'fret ' + x.f));
      });
      info = parts.join('; ') + '.';
    } else if (ev >= 0 && state.view.events[ev] && !state.view.events[ev].pitches.length) info = 'A rest: nothing to play.';
    $('board-info').textContent = info + (opts.capo ? ' Frets are counted from the capo.' : '');
    WT.render.fretboard($('board'), { instrument: opts.instrument, capo: opts.capo, lefty: $('chk-lefty').checked, marks: marks });
  }

  function select(ev) {
    state.selected = ev;
    mark('sel', ev);
    drawBoard(ev);
    showEditBar();
  }
  function showEditBar() {
    var bar = $('editbar'), ev = state.view && state.selected >= 0 ? state.view.events[state.selected] : null;
    bar.hidden = !ev;
    if (!ev) return;
    var k = M.makeKey(state.view.key.fifths, state.view.key.mode);
    $('edit-what').textContent = ev.pitches.length ? ev.pitches.map(function (p) { return M.noteLabel(p - options().instrument.written, k, true); }).join(' ') : 'rest';
  }

  /* ---------- editing ---------- */

  function edit(fn) {
    var i = state.selected;
    if (i < 0 || !state.source.events[i]) return;
    fn(state.source.events[i], i, state.source.events);
    state.version++;
    refresh();
  }
  function onKey(e) {
    if (!state.source || state.sheet) return;
    var n = state.source.events.length, k = e.key, used = true;
    if (k === 'ArrowRight') select(Math.min(n - 1, state.selected + 1));
    else if (k === 'ArrowLeft') select(Math.max(0, state.selected - 1));
    else if (k === 'ArrowUp' || k === 'ArrowDown') edit(function (ev) {
      var d = (k === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1);
      ev.pitches = ev.pitches.map(function (p) { return Math.max(12, Math.min(108, p + d)); });
    });
    else if (k === '.' || k === '>') edit(function (ev) { ev.d = Math.min(8, ev.d * 2); });
    else if (k === ',' || k === '<') edit(function (ev) { ev.d = Math.max(0.125, ev.d / 2); });
    else if (k === 'r' || k === 'R') edit(function (ev, i, all) {
      if (ev.pitches.length) { ev.pitches = []; ev.tie = false; }
      else {
        var near = all.slice(0, i).reverse().concat(all.slice(i + 1)).filter(function (x) { return x.pitches.length; })[0];
        ev.pitches = near ? near.pitches.slice(0, 1) : [60];
      }
    });
    else if (k === 'Escape') select(-1);
    else if (k === 'Delete' || k === 'Backspace') edit(function (ev, i, all) { if (all.length > 1) all.splice(i, 1); });
    else used = false;
    if (used) e.preventDefault();
  }

  /* ---------- playback ---------- */

  var audioCtx = null, player = null;
  function getAudio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  function stop() {
    if (!player) return;
    try { player.master.gain.setTargetAtTime(0, audioCtx.currentTime, 0.02); } catch (e) { /* closed */ }
    var m = player.master;
    setTimeout(function () { try { m.disconnect(); } catch (e) { /* gone */ } }, 200);
    cancelAnimationFrame(player.raf);
    player = null;
    mark('playing', -1);
    $('btn-play').textContent = 'Play';
    drawBoard(state.selected);
  }
  function play() {
    if (player) { stop(); return; }
    if (state.sheet) return;
    var v = state.view;
    if (!v || !v.events.length) return;
    var ctx = getAudio(), written = options().instrument.written;
    var master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    var spb = 60 / v.tempo, from = Math.max(0, state.selected), times = M.eventTimes(v);
    var t0 = ctx.currentTime + 0.1 - times[from] * spb, line = [];
    v.events.forEach(function (e, i) {
      if (i < from) return;
      var at = t0 + times[i] * spb;
      line.push({ ev: i, t: at });
      if (!e.pitches.length) return;
      var prev = v.events[i - 1];
      if (i > from && prev && prev.tie && prev.pitches.join() === e.pitches.join()) return;
      var len = e.d, j = i;
      while (v.events[j].tie && v.events[j + 1] && v.events[j + 1].pitches.join() === e.pitches.join()) { j++; len += v.events[j].d; }
      e.pitches.forEach(function (p) {
        var osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = M.midiToFreq(p - written);
        var dur = Math.max(0.18, len * spb);
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.3 / Math.sqrt(e.pitches.length), at + 0.008);
        g.gain.exponentialRampToValueAtTime(0.08, at + dur * 0.8);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur + 0.12);
        osc.connect(g); g.connect(master);
        osc.start(at); osc.stop(at + dur + 0.15);
      });
    });
    var endAt = t0 + M.totalLength(v) * spb + 0.3;
    player = { master: master, raf: 0 };
    $('btn-play').textContent = 'Stop';
    var shown = -1;
    (function tick() {
      if (!player) return;
      var now = ctx.currentTime, cur = -1;
      for (var i = 0; i < line.length && line[i].t <= now; i++) cur = line[i].ev;
      if (cur !== shown) {
        shown = cur; mark('playing', cur); drawBoard(cur);
        var elx = $('score').querySelector('.ev.playing');
        if (elx && elx.scrollIntoView && player.follow !== false) {
          var r = elx.getBoundingClientRect();
          if (r.bottom > window.innerHeight || r.top < 0) elx.scrollIntoView({ block: 'center' });
        }
      }
      if (now > endAt) { stop(); return; }
      player.raf = requestAnimationFrame(tick);
    })();
  }

  /* ---------- listening ---------- */

  var mic = { ctx: null, analyser: null, stream: null, buf: null, on: false, rec: false, recorded: false, proc: null, sound: [], samples: 0, t0: 0, trace: [] };
  var KEEP = 180;         // seconds of sound kept while listening

  function showTuner(r) {
    var noteEl = $('tuner-note'), needle = $('tuner-needle');
    if (!r || !r.freq) { needle.style.display = 'none'; noteEl.classList.remove('in-tune'); return; }
    var midi = M.freqToMidi(r.freq), nearest = Math.round(midi), cents = Math.round((midi - nearest) * 100);
    noteEl.textContent = M.noteLabel(nearest, M.makeKey(0, 'major'));
    noteEl.classList.toggle('in-tune', Math.abs(cents) <= 10);
    needle.style.display = 'block';
    needle.style.left = (50 + cents) + '%';
    $('tuner-detail').textContent = (cents === 0 ? 'In tune' : Math.abs(cents) + ' cents ' + (cents > 0 ? 'sharp' : 'flat')) +
      ' · ' + r.freq.toFixed(1) + ' Hz';
  }

  function drawRoll(trace, notes) {
    var c = $('roll'), g = c.getContext('2d'), W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    var pts = trace.filter(function (p) { return p.midi !== null; });
    if (!pts.length) return;
    var tMax = trace[trace.length - 1].t, span = Math.max(6, mic.rec ? 8 : tMax - trace[0].t + 0.2);
    var tMin = mic.rec ? Math.max(trace[0].t, tMax - span) : trace[0].t;
    var lo = Infinity, hi = -Infinity;
    pts.forEach(function (p) { if (p.t >= tMin) { lo = Math.min(lo, p.midi); hi = Math.max(hi, p.midi); } });
    if (!isFinite(lo)) return;
    lo = Math.floor(lo) - 2; hi = Math.ceil(hi) + 2;
    function X(t) { return 30 + (t - tMin) / span * (W - 36); }
    function Y(m) { return H - 6 - (m - lo) / (hi - lo) * (H - 12); }
    g.font = '10px Verdana, sans-serif'; g.textBaseline = 'middle';
    for (var m = lo; m <= hi; m++) {
      var natural = [0, 2, 4, 5, 7, 9, 11].indexOf(M.mod(m, 12)) >= 0;
      g.strokeStyle = natural ? '#ddd' : '#f0f0f0';
      g.beginPath(); g.moveTo(30, Y(m)); g.lineTo(W, Y(m)); g.stroke();
      if (natural && (hi - lo < 16 || M.mod(m, 12) === 0 || M.mod(m, 12) === 7)) { g.fillStyle = '#777'; g.fillText(M.noteLabel(m, M.makeKey(0, 'major')), 2, Y(m)); }
    }
    if (notes) {
      g.fillStyle = 'rgba(11,61,145,0.25)';
      notes.forEach(function (n) { g.fillRect(X(n.start), Y(n.pitch + (n.shift || 0)) - 5, Math.max(2, X(n.end) - X(n.start)), 10); });
    }
    g.fillStyle = '#b00020';
    pts.forEach(function (p) { if (p.t >= tMin) g.fillRect(X(p.t) - 1, Y(p.midi) - 1, 2.5, 2.5); });
  }

  function loop() {
    if (!mic.on) return;
    var range = $('sel-range').value, sr = mic.ctx.sampleRate;
    mic.analyser.getFloatTimeDomainData(mic.buf);
    var size = WT.pitch.blockSize(sr, range);
    var r = WT.pitch.detect(mic.buf.subarray(mic.buf.length - size), sr, { range: range });
    showTuner(r);
    var tail = Math.round(sr * 0.012);
    var frame = { t: mic.ctx.currentTime - mic.t0, midi: r.freq ? M.freqToMidi(r.freq) : null,
      amp: WT.pitch.shortRms(mic.buf.subarray(mic.buf.length - tail), tail) };
    mic.trace.push(frame);
    if (!mic.rec && mic.trace.length > 600) mic.trace.shift();
    drawRoll(mic.trace);
    requestAnimationFrame(loop);
  }

  /* The sound itself is kept, and the notes are worked out from it afterwards. The tuner above only runs
     when the screen is redrawn, which nearly stops when the window is covered. */
  function keepSound(e) {
    var block = new Float32Array(e.inputBuffer.getChannelData(0));
    mic.sound.push(block); mic.samples += block.length;
    while (mic.samples > KEEP * e.inputBuffer.sampleRate) mic.samples -= mic.sound.shift().length;
  }
  function keptFrames() {
    var all = new Float32Array(mic.samples), at = 0;
    mic.sound.forEach(function (b) { all.set(b, at); at += b.length; });
    var range = $('sel-range').value, rate = mic.ctx.sampleRate;
    if (range !== 'whistle' && rate > 30000) {      // low notes take longest to read: half the samples is enough and four times as fast
      var half = new Float32Array(all.length >> 1);
      for (var i = 0; i < half.length; i++) half[i] = (all[2 * i] + all[2 * i + 1]) / 2;
      all = half; rate /= 2;
    }
    return WT.pitch.track(all, rate, { range: range });
  }

  function listen() {
    if (mic.on) { stopListening(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('tuner-detail').textContent = 'This browser will not give this page the microphone. Open a recording instead, or open the page from a web address or localhost.';
      return;
    }
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      .then(function (stream) {
        mic.stream = stream;
        mic.ctx = new (window.AudioContext || window.webkitAudioContext)();
        var src = mic.ctx.createMediaStreamSource(stream);
        mic.analyser = mic.ctx.createAnalyser();
        mic.analyser.fftSize = 2048;
        mic.analyser.smoothingTimeConstant = 0;
        src.connect(mic.analyser);
        mic.sound = []; mic.samples = 0;
        mic.proc = mic.ctx.createScriptProcessor(2048, 1, 1);
        mic.proc.onaudioprocess = keepSound;
        src.connect(mic.proc); mic.proc.connect(mic.ctx.destination);   // it plays nothing, but must be connected to run
        mic.buf = new Float32Array(2048);
        mic.on = true; mic.recorded = false; mic.t0 = mic.ctx.currentTime; mic.trace = [];
        $('btn-listen').textContent = 'Stop listening';
        $('btn-listen').classList.add('active');
        $('btn-record').disabled = false;
        $('tuner-detail').textContent = 'Listening. Whistle one steady note.';
        loop();
      })
      .catch(function (err) {
        $('tuner-detail').textContent = 'The microphone is not available (' + (err && err.name ? err.name : 'refused') + '). You can open a recording instead.';
      });
  }
  function stopListening() {
    if (mic.rec) toggleRecord();
    // whistled a tune without pressing Record: write it out anyway
    else if (!mic.recorded) {
      var frames = keptFrames();
      if (WT.pitch.segment(frames).notes.length >= 3) heard(frames);
    }
    mic.on = false;
    if (mic.proc) { mic.proc.onaudioprocess = null; mic.proc = null; }
    mic.sound = []; mic.samples = 0;
    if (mic.stream) mic.stream.getTracks().forEach(function (t) { t.stop(); });
    if (mic.ctx) mic.ctx.close();
    mic.stream = mic.ctx = null;
    $('btn-listen').textContent = 'Listen';
    $('btn-listen').classList.remove('active');
    $('btn-record').disabled = true;
    showTuner(null);
    $('tuner-note').textContent = '–';
    $('tuner-detail').textContent = 'Press “Listen” and whistle one steady note.';
  }
  function toggleRecord() {
    var b = $('btn-record');
    if (!mic.rec) {
      mic.rec = true; mic.recorded = true; mic.sound = []; mic.samples = 0; mic.trace = [];
      b.textContent = 'Stop'; b.classList.add('recording');
    } else {
      mic.rec = false;
      b.textContent = 'Record'; b.classList.remove('recording');
      heard(keptFrames());
    }
  }

  /* frames -> notes -> score, and the list of tunes it sounds like */
  function heard(frames) {
    var box = $('heard'), summary = $('heard-summary'), list = $('matches');
    box.hidden = false; list.textContent = '';
    var seg = WT.pitch.segment(frames);
    drawRoll(frames, seg.notes.map(function (n) { return { start: n.start, end: n.end, pitch: n.pitch, shift: seg.offset }; }));
    if (seg.notes.length < 2) {
      var loudest = frames.reduce(function (a, f) { return Math.max(a, f.amp || 0); }, 0);
      summary.textContent = loudest < 0.001 ?
        'The microphone is almost silent. Check that the browser is using the right microphone and that it is not muted or turned down in the sound settings.' :
        'It heard sound but no separate notes. Get closer to the microphone, keep each note steady, and leave a small gap between repeated notes.';
      box.scrollIntoView({ block: 'nearest' });
      return;
    }
    var score = WT.pitch.toScore(seg.notes, { grid: +$('sel-grid').value });
    var flat = M.makeKey(0, 'major');
    var cents = Math.round(seg.offset * 100);
    summary.textContent = seg.notes.length + ' notes: ' +
      seg.notes.slice(0, 24).map(function (n) { return M.noteLabel(n.pitch, flat, false); }).join(' ') + (seg.notes.length > 24 ? ' …' : '') +
      '. About ' + score.tempo + ' beats a minute, most likely in ' + M.keyName(score.key) + '.' +
      (Math.abs(cents) >= 8 ? ' You were ' + Math.abs(cents) + ' cents ' + (cents > 0 ? 'sharp' : 'flat') + ' of concert pitch throughout, which is fine: the notes are read relative to each other.' : '');
    var hits = index.search(M.melodyLine(score), { top: 5 });
    if (seg.notes.length < 5) list.appendChild(make('li', 'weak', 'Too few notes to name a tune. Five or more are needed.'));
    else hits.forEach(function (h) {
      var li = make('li', h.score < 0.8 ? 'weak' : '');
      li.appendChild(make('span', 'pct', Math.round(h.score * 100) + '%'));
      var b = make('button', 'linklike', h.title + (h.composer ? ' (' + h.composer + ')' : ''));
      b.type = 'button';
      b.addEventListener('click', function () { setScore(index.score(h.index), 'From the tune list.'); });
      li.appendChild(b);
      li.appendChild(document.createTextNode(' '));
      var b2 = make('button', '', 'in the key I whistled');
      b2.type = 'button';
      b2.addEventListener('click', function () {
        setScore(index.score(h.index), 'From the tune list, moved to the key you whistled in.');
        var s = M.mod(h.transpose, 12); if (s > 6) s -= 12;
        state.semis = s; refresh();
      });
      li.appendChild(b2);
      list.appendChild(li);
    });
    var own = make('li');
    var ob = make('button', '', 'Show what I whistled again');
    ob.type = 'button';
    ob.addEventListener('click', function () { setScore(M.cloneScore(score), 'Written from what the microphone heard. Check the rhythm: set the beats in a bar and the pickup, and use Notes ×2 or ÷2 if the note lengths look wrong.'); });
    own.appendChild(ob);
    list.appendChild(own);
    setScore(M.cloneScore(score), 'Written from what the microphone heard. Check the rhythm: set the beats in a bar and the pickup, and use Notes ×2 or ÷2 if the note lengths look wrong.', true);
    $('score-section').scrollIntoView({ block: 'start' });
  }

  function openAudio(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var ctx = getAudio();
      ctx.decodeAudioData(reader.result, function (buffer) {
        var n = Math.min(buffer.length, Math.floor(buffer.sampleRate * 180));
        var mono = new Float32Array(n);
        for (var c = 0; c < buffer.numberOfChannels; c++) {
          var d = buffer.getChannelData(c);
          for (var i = 0; i < n; i++) mono[i] += d[i] / buffer.numberOfChannels;
        }
        var frames = WT.pitch.track(mono, buffer.sampleRate, { range: $('sel-range').value });
        mic.trace = frames;
        heard(frames);
      }, function () {
        $('heard').hidden = false;
        $('heard-summary').textContent = 'This browser could not read that recording. WAV and MP3 files work everywhere.';
      });
    };
    reader.readAsArrayBuffer(file);
  }

  function demo() {
    var tune = null;
    for (var i = 0; i < index.tunes.length; i++) if (/Ode to Joy/.test(index.tunes[i].title)) tune = index.line(i);
    if (!tune) tune = index.line(0);
    var beat = 60 / 104, sr = 44100;
    var audio = WT.pitch.synth(tune.slice(0, 15).map(function (n) { return { pitch: n.pitch + 29, dur: n.d * beat - 0.07, gap: 0.07 }; }), sr, { detune: 0.22 });
    try {
      var ctx = getAudio(), buf = ctx.createBuffer(1, audio.length, sr);
      buf.getChannelData(0).set(audio);
      var src = ctx.createBufferSource(), g = ctx.createGain();
      g.gain.value = 0.25; src.buffer = buf; src.connect(g); g.connect(ctx.destination); src.start();
    } catch (e) { /* no sound device: still show the result */ }
    $('sel-range').value = 'whistle';
    var frames = WT.pitch.track(audio, sr, { range: 'whistle' });
    mic.trace = frames;
    heard(frames);
  }

  /* ---------- files ---------- */

  function fileMessage(text) { $('file-msg').textContent = text || ''; }

  function fillParts(names) {
    var sel = $('sel-part');
    sel.textContent = '';
    names.forEach(function (n, i) { sel.appendChild(new Option(n || 'Part ' + (i + 1), String(i))); });
    $('part-wrap').hidden = names.length < 2;
  }
  function openXml(xml, part) {
    var parts = WT.io.listParts(xml);
    if (part === undefined) { fillParts(parts); part = WT.io.bestPart(xml); $('sel-part').value = String(part); }
    var score = WT.io.parseMusicXML(xml, { part: part });
    if (!score.events.length) throw new Error('no notes found in that part');
    lastFile = { kind: 'xml', data: xml };
    setScore(score, 'Read from the file. Notes on the first staff of the chosen part are shown.');
  }
  function openMidi(buf, track) {
    var opt = {};
    if (track === undefined) {
      var tracks = WT.io.listMidiTracks(buf).filter(function (t) { return t.notes > 0; });
      var sel = $('sel-part');
      sel.textContent = '';
      tracks.forEach(function (t) { sel.appendChild(new Option((t.name || 'Track ' + (t.index + 1)) + ' (' + t.notes + ' notes)', String(t.index))); });
      $('part-wrap').hidden = tracks.length < 2;
      var busiest = tracks.slice().sort(function (a, b) { return b.notes - a.notes; })[0];
      if (busiest) sel.value = String(busiest.index);
    } else opt.track = track;
    var score = WT.io.parseMidi(buf, opt);
    if (!score.events.length) throw new Error('no notes found in that track');
    lastFile = { kind: 'midi', data: buf };
    setScore(score, 'Read from a MIDI file. MIDI holds no note spelling, so check the key signature.');
  }
  function openTabText(text, name) {
    var score = WT.tabtext.parse(text);
    if (!score.title && name) score.title = name.replace(/\.[^.]+$/, '');
    $('part-wrap').hidden = true; lastFile = null;
    var sel = $('sel-instr');
    if (score.instrument && sel.querySelector('option[value="' + score.instrument + '"]')) sel.value = score.instrument;
    setScore(score, 'Read from text tab. Text tab does not say how long each note is, so the rhythm is a guess from the spacing.');
  }
  function openAbcText(text, name) {
    var tunes = WT.abc.splitTunebook(text);
    if (!tunes.length) throw new Error('no ABC tune found');
    if (tunes.length > 1) {
      var added = addTunes(tunes);
      fileMessage(tunes.length + ' tunes in ' + (name || 'the text') + '. ' + added + ' new ones were added to the tune list. Showing the first.');
    }
    var score = WT.abc.parse(tunes[0].text);
    if (!score.events.length) throw new Error('no notes found');
    $('part-wrap').hidden = true;
    lastFile = null;
    setScore(score, score.warnings && score.warnings.length ? 'Some bars do not add up in the file: ' + score.warnings.slice(0, 3).join('; ') + '.' : 'Read from ABC.');
  }
  function openScoreFile(file) {
    fileMessage('');
    var name = file.name.toLowerCase(), reader = new FileReader();
    var binary = /\.(mxl|mid|midi)$/.test(name);
    reader.onload = function () {
      try {
        if (/\.mxl$/.test(name)) {
          WT.io.unzipMxl(reader.result).then(function (xml) { openXml(xml); }).catch(function (e) { fileMessage('Could not read that file: ' + e.message + '.'); });
        } else if (binary) openMidi(reader.result);
        else if (/^\s*(<\?xml|<!DOCTYPE|<score-)/.test(reader.result)) openXml(reader.result);
        else if (!/\.abc$/.test(name) && WT.tabtext.looks(reader.result)) openTabText(reader.result, file.name);
        else if (/\.(cho|chopro|chordpro|crd)$/.test(name) || WT.chordsheet.looks(reader.result)) { $('part-wrap').hidden = true; lastFile = null; openChordPro(reader.result, 'Read as a chord sheet.'); }
        else openAbcText(reader.result, file.name);
      } catch (e) { fileMessage('Could not read that file: ' + e.message + '.'); }
    };
    if (binary) reader.readAsArrayBuffer(file); else reader.readAsText(file);
  }

  /* ---------- tune list ---------- */

  function addTunes(list) {
    var fresh = list.map(function (t) { return { title: t.title || 'Untitled', composer: t.composer || '', abc: t.text, user: true }; });
    var added = index.add(fresh);
    try {
      localStorage.setItem('wt.userTunes', JSON.stringify(index.tunes.filter(function (t) { return t.user; })
        .map(function (t) { return { title: t.title, composer: t.composer, abc: t.abc, user: true }; })));
    } catch (e) { /* too big to keep: they stay until the page is closed */ }
    showTunes();
    return added;
  }
  function showTunes() {
    var q = $('tune-search').value.trim().toLowerCase(), ul = $('tune-list'), shown = 0;
    ul.textContent = '';
    var order = index.tunes.map(function (t, i) { return i; }).sort(function (a, b) { return index.tunes[a].title.localeCompare(index.tunes[b].title); });
    order.forEach(function (i) {
      var t = index.tunes[i];
      if (q && (t.title + ' ' + (t.composer || '')).toLowerCase().indexOf(q) < 0) return;
      if (++shown > 500) return;
      var li = make('li'), b = make('button', 'linklike', t.title);
      b.type = 'button';
      b.addEventListener('click', function () { setScore(index.score(i), 'From the tune list.'); });
      li.appendChild(b);
      if (t.composer) li.appendChild(make('span', 'by', ' ' + t.composer));
      ul.appendChild(li);
    });
    $('tune-count').textContent = index.tunes.length + ' tunes' + (shown > 500 ? ' (first 500 shown; type to narrow it down)' : '');
    $('tune-count-btn').textContent = index.tunes.length;
  }

  /* ---------- saving ---------- */

  function download(name, content, type) {
    var blob = new Blob([content], { type: type });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function fileBase() {
    return (state.view.title || 'tune').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tune';
  }

  /* ---------- wiring ---------- */

  function init() {
    var si = $('sel-instr'), sc = $('sel-capo'), i;
    WT.tab.INSTRUMENTS.forEach(function (ins) { si.appendChild(new Option(ins.name, ins.id)); });
    for (i = 0; i <= 9; i++) sc.appendChild(new Option(i === 0 ? 'none' : 'fret ' + i, String(i)));
    var msg = make('p', 'small'); msg.id = 'file-msg'; msg.setAttribute('role', 'status');
    $('panel-file').appendChild(msg);
    loadSettings();
    try {
      var mine = JSON.parse(localStorage.getItem('wt.userTunes') || '[]');
      if (mine.length) index.add(mine);
    } catch (e) { /* ignore */ }

    $('srcbtns').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-panel]');
      if (!b) return;
      Array.prototype.forEach.call(document.querySelectorAll('#srcbtns button'), function (x) {
        x.classList.toggle('on', x === b);
        $(x.getAttribute('data-panel')).hidden = x !== b;
      });
      if (b.getAttribute('data-panel') === 'panel-list' && window.innerWidth < 700) $('tune-search').focus({ preventScroll: true });
    });
    $('btn-settings').addEventListener('click', function () {
      var p = $('settings'); p.hidden = !p.hidden;
      this.setAttribute('aria-expanded', String(!p.hidden));
      this.classList.toggle('on', !p.hidden);
    });
    $('save-menu').addEventListener('click', function (e) { if (e.target.tagName === 'BUTTON') this.open = false; });
    document.addEventListener('click', function (e) { var m = $('save-menu'); if (m.open && !m.contains(e.target)) m.open = false; });
    $('editbar').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-k]');
      if (b) onKey({ key: b.getAttribute('data-k'), shiftKey: false, preventDefault: function () {} });
    });

    $('btn-listen').addEventListener('click', listen);
    $('btn-record').addEventListener('click', toggleRecord);
    $('btn-demo').addEventListener('click', demo);
    $('file-audio').addEventListener('change', function () { if (this.files[0]) openAudio(this.files[0]); this.value = ''; });
    $('file-score').addEventListener('change', function () { if (this.files[0]) openScoreFile(this.files[0]); this.value = ''; });
    $('sel-part').addEventListener('change', function () {
      if (!lastFile) return;
      try { if (lastFile.kind === 'xml') openXml(lastFile.data, +this.value); else openMidi(lastFile.data, +this.value); }
      catch (e) { fileMessage('Could not read that part: ' + e.message + '.'); }
    });
    $('btn-abc').addEventListener('click', function () {
      var text = $('abc-text').value;
      try {
        fileMessage('');
        if (WT.tabtext.looks(text)) openTabText(text);
        else if (WT.chordsheet.looks(text)) openChordPro(text, 'Read as a chord sheet.');
        else openAbcText(text, '');
      } catch (e) { fileMessage('Could not read that: ' + e.message + '.'); }
    });
    $('btn-save-cho').addEventListener('click', function () {
      if (!state.sheet) return;
      var name = (state.sheet.src.title || 'song').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'song';
      download(name + '.cho', WT.chordsheet.write(state.sheet.view), 'text/plain;charset=utf-8');
    });
    $('file-tunes').addEventListener('change', function () {
      var f = this.files[0]; this.value = '';
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        var tunes = WT.abc.splitTunebook(r.result);
        var added = addTunes(tunes);
        $('tune-count').textContent = added + ' tunes added. ' + index.tunes.length + ' tunes in all.';
      };
      r.readAsText(f);
    });
    $('tune-search').addEventListener('input', showTunes);

    ['sel-instr', 'sel-capo', 'sel-position', 'sel-octave'].forEach(function (id) {
      $(id).addEventListener('change', function () { saveSettings(); refresh(); });
    });
    ['chk-lefty', 'chk-staff', 'chk-tab', 'chk-chords', 'chk-boxes', 'chk-letters', 'chk-board'].forEach(function (id) {
      $(id).addEventListener('change', function () { saveSettings(); draw(); });
    });
    ['sel-range', 'sel-grid'].forEach(function (id) { $(id).addEventListener('change', saveSettings); });
    $('sel-transpose').addEventListener('change', function () { state.semis = +this.value; refresh(); });
    $('sel-key').addEventListener('change', function () {
      var want = M.keyFromName(this.value);
      state.source.key = M.transpose({ key: want, events: [] }, -state.semis).key;
      state.version++; refresh();
    });
    $('sel-time').addEventListener('change', function () {
      var m = /(\d+)\/(\d+)/.exec(this.value);
      state.source.time = { num: +m[1], den: +m[2] }; state.version++; refresh();
    });
    $('num-pickup').addEventListener('change', function () { state.source.pickup = Math.max(0, +this.value || 0); refresh(); });
    $('num-tempo').addEventListener('change', function () { state.source.tempo = Math.max(30, Math.min(300, +this.value || 100)); refresh(); });
    $('btn-half').addEventListener('click', function () {
      state.source.events.forEach(function (e) { e.d *= 2; });
      state.source.pickup *= 2; state.source.tempo = Math.min(300, state.source.tempo * 2);
      $('num-tempo').value = Math.round(state.source.tempo); $('num-pickup').value = state.source.pickup; refresh();
    });
    $('btn-double').addEventListener('click', function () {
      if (state.source.events.some(function (e) { return e.d < 0.25; })) return;
      state.source.events.forEach(function (e) { e.d /= 2; });
      state.source.pickup /= 2; state.source.tempo = Math.max(30, state.source.tempo / 2);
      $('num-tempo').value = Math.round(state.source.tempo); $('num-pickup').value = state.source.pickup; refresh();
    });
    $('btn-play').addEventListener('click', play);
    $('btn-chords').addEventListener('click', function () {
      state.source = WT.chords.applySuggested(state.source);
      state.note = 'Chords were suggested from the notes in each bar. They are a starting point: check them by ear.';
      refresh();
    });
    $('btn-nochords').addEventListener('click', function () {
      state.source.events.forEach(function (e) { delete e.chord; });
      refresh();
    });
    $('btn-save-tab').addEventListener('click', function () {
      download(fileBase() + '-tab.txt', WT.tab.asciiTab(state.view, state.positions, options()), 'text/plain;charset=utf-8');
    });
    $('btn-save-abc').addEventListener('click', function () { download(fileBase() + '.abc', WT.abc.write(state.view), 'text/plain;charset=utf-8'); });
    $('btn-save-xml').addEventListener('click', function () {
      var ins = options().instrument, n = ins.strings.length;
      var pos = state.positions.map(function (p) { return p ? p.map(function (x) { return { string: n - x.s, fret: x.f, pitch: x.pitch }; }) : null; });
      download(fileBase() + '.musicxml', WT.io.toMusicXML(state.view, {
        clef: ins.clef === 'bass' ? 'bass' : (ins.written === 12 ? 'treble8vb' : 'treble'), positions: pos, partName: ins.name
      }), 'application/vnd.recordare.musicxml+xml');
    });
    $('btn-save-mid').addEventListener('click', function () {
      download(fileBase() + '.mid', WT.io.toMidi(state.view, { transpose: -options().instrument.written }), 'audio/midi');
    });
    $('btn-print').addEventListener('click', function () { window.print(); });

    $('score').addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('[data-ev]') : null;
      if (t) select(+t.getAttribute('data-ev'));
    });
    $('score').addEventListener('keydown', onKey);
    var timer = 0;
    window.addEventListener('resize', function () { clearTimeout(timer); timer = setTimeout(draw, 150); });

    showTunes();
    for (i = 0; i < index.tunes.length; i++) if (index.tunes[i].title === 'Amazing Grace') { setScore(index.score(i), 'An example from the tune list.', true); break; }
  }

  WT.app = { state: state, index: index, setScore: setScore, refresh: refresh, heard: heard, demo: demo, openAbcText: openAbcText,
    openXml: openXml, openMidi: openMidi, openChordPro: openChordPro, showTunes: showTunes, $: $, make: make };
  /* A personal songbook library is served at library/ by tools/serve.py on this computer only. */
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    var lib = document.createElement('script');
    lib.src = 'library/library.js';
    lib.onerror = function () { lib.remove(); };
    document.head.appendChild(lib);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
