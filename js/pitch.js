/* WhistleTab: pitch.js
   Hears one note at a time (a whistle, a hum, a single instrument line):
   pitch detection, cutting the pitch track into notes, and fitting the notes to a beat.
   Released under the Viral Public License. */
(function (root) {
  'use strict';
  var WT = root.WT = root.WT || {};
  var M = WT.music;

  // gate = the quietest sound (rms) that counts. Many PC microphones are very quiet, so it is low;
  // it is higher for humming, where mains hum could pass for a note.
  var RANGES = {
    whistle: { min: 450, max: 4500, gate: 0.001 },   // whistling sits about two octaves above singing
    voice: { min: 70, max: 4500, gate: 0.005 },      // humming, singing, most instruments; a whistle here is still read right
    any: { min: 70, max: 4500, gate: 0.005 }
  };

  /* YIN pitch detector on one block of samples.
     Returns { freq (0 if no clear pitch), clarity 0..1, rms }. */
  function detect(buf, sampleRate, opts) {
    opts = opts || {};
    var range = RANGES[opts.range] || RANGES.any;
    var n = buf.length, i, tau;
    var sum = 0;
    for (i = 0; i < n; i++) sum += buf[i] * buf[i];
    var rms = Math.sqrt(sum / n);
    if (rms < (opts.gate || range.gate)) return { freq: 0, clarity: 0, rms: rms };

    var minTau = Math.max(2, Math.floor(sampleRate / range.max));
    var maxTau = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / range.min));
    var w = n - maxTau;
    var d = new Float32Array(maxTau + 2);
    for (tau = 1; tau <= maxTau; tau++) {
      var s = 0;
      for (i = 0; i < w; i++) { var x = buf[i] - buf[i + tau]; s += x * x; }
      d[tau] = s;
    }
    // cumulative mean normalised difference
    var cm = new Float32Array(maxTau + 2), run = 0;
    cm[0] = 1;
    for (tau = 1; tau <= maxTau; tau++) { run += d[tau]; cm[tau] = run ? d[tau] * tau / run : 1; }

    var threshold = opts.threshold || 0.15, best = -1;
    for (tau = minTau; tau < maxTau; tau++) {
      if (cm[tau] < threshold) {
        while (tau + 1 < maxTau && cm[tau + 1] < cm[tau]) tau++;
        best = tau; break;
      }
    }
    if (best < 0) return { freq: 0, clarity: 0, rms: rms };

    function refine(t) {
      if (t < 1 || t + 1 > maxTau) return t;
      var a = cm[t - 1], b = cm[t], c = cm[t + 1];
      var den = a - 2 * b + c;
      return den ? t + 0.5 * (a - c) / den : t;
    }
    var period = refine(best);
    // a dip several periods along measures the period more finely (matters for high whistles)
    var k = Math.floor((maxTau - 2) / period);
    if (k >= 2) {
      var guess = Math.round(period * k), bt = guess;
      for (tau = Math.max(minTau, guess - 2); tau <= Math.min(maxTau - 1, guess + 2); tau++) if (cm[tau] < cm[bt]) bt = tau;
      if (cm[bt] < threshold * 1.5) {
        var p2 = refine(bt) / k;
        if (Math.abs(p2 - period) < period * 0.05) period = p2;
      }
    }
    var freq = sampleRate / period;
    if (freq < range.min * 0.97 || freq > range.max * 1.03) return { freq: 0, clarity: 0, rms: rms };
    return { freq: freq, clarity: 1 - cm[best], rms: rms };
  }

  /* Loudness of the middle of a block: a short window, so a brief gap between notes shows up */
  function shortRms(buf, len) {
    len = Math.min(len, buf.length);
    var from = Math.floor((buf.length - len) / 2), s = 0;
    for (var i = from; i < from + len; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / len);
  }

  function blockSize(sampleRate, range) {
    var big = sampleRate > 30000 ? 2048 : 1024;
    return range === 'whistle' ? big / 2 : big;
  }

  /* Run the detector over a whole recording.
     Returns frames [ { t, midi (or null), amp } ]. */
  function track(samples, sampleRate, opts) {
    opts = opts || {};
    var size = opts.size || blockSize(sampleRate, opts.range);
    var hop = opts.hop || Math.round(sampleRate * 0.01);
    var ampLen = Math.round(sampleRate * 0.012);
    var frames = [];
    for (var pos = 0; pos + size <= samples.length; pos += hop) {
      var block = samples.subarray(pos, pos + size);
      var r = detect(block, sampleRate, opts);
      frames.push({ t: (pos + size / 2) / sampleRate, midi: r.freq ? M.freqToMidi(r.freq) : null,
        amp: shortRms(block, ampLen) });
    }
    return frames;
  }

  function median(a) {
    var b = a.slice().sort(function (x, y) { return x - y; });
    var m = b.length >> 1;
    return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
  }

  /* Cut a pitch track into notes. A note ends when the pitch moves to a new note,
     when the sound stops, or when the loudness dips (the same note tongued twice).
     Returns { notes: [ { start, end, midi (exact), pitch (whole MIDI number) } ], offset }
     offset = how far the performer's tuning sits from concert pitch, in semitones (-0.5..0.5). */
  function segment(frames, opts) {
    opts = opts || {};
    var minLen = opts.minLen || 0.07, gapEnd = opts.gapEnd || 0.07, jump = opts.jump || 0.7;
    var dipLevel = opts.dipLevel || 0.35, dipTime = opts.dipTime || 0.018;
    var raw = [], cur = null, dev = [], lastVoiced = 0;
    var closed = null;      // the note just ended: { midi, floor } (floor = quietest level since)
    function close(endT) {
      if (!cur) return;
      cur.end = endT;
      closed = { midi: median(cur.vals), floor: Infinity };
      if (cur.end - cur.start >= minLen) { cur.midi = closed.midi; raw.push(cur); }
      cur = null; dev = [];
    }
    function open(f, vals) {
      cur = { start: f.t, vals: vals || [f.midi], peak: f.amp || 0, lowStart: null };
      lastVoiced = f.t; dev = []; closed = null;
    }
    frames.forEach(function (f) {
      var amp = f.amp === undefined ? 1 : f.amp;
      if (!cur) {
        if (closed) closed.floor = Math.min(closed.floor, amp);
        if (f.midi === null) return;
        // after a note ends, the same pitch only starts again if the sound swells (a new attack),
        // so the dying tail of a plucked string is not heard as more notes
        if (closed && Math.abs(f.midi - closed.midi) <= jump && amp < Math.max(2 * closed.floor, 1e-4)) return;
        open(f);
        return;
      }
      if (amp > cur.peak) cur.peak = amp;
      if (amp < dipLevel * cur.peak) {
        if (cur.lowStart === null) cur.lowStart = f.t;
        if (f.t - cur.lowStart >= dipTime) { var at = cur.lowStart; close(at); closed.floor = amp; }
        return;
      }
      cur.lowStart = null;
      if (f.midi === null) {
        if (f.t - lastVoiced > gapEnd) close(lastVoiced + 0.01);
        return;
      }
      var med = median(cur.vals.slice(-15));
      if (Math.abs(f.midi - med) <= jump) {
        cur.vals.push(f.midi); lastVoiced = f.t; dev = [];
      } else {
        dev.push(f);
        // a new note begins when several frames in a row agree on a different pitch
        var vals = dev.map(function (x) { return x.midi; });
        var spread = Math.max.apply(null, vals) - Math.min.apply(null, vals);
        if (spread > jump) { dev = dev.slice(-1); }
        else if (dev.length >= 3 && dev[dev.length - 1].t - dev[0].t >= 0.025) {
          var firstFrame = dev[0];
          close(firstFrame.t);
          open(firstFrame, vals);
        }
        lastVoiced = f.t;
      }
    });
    close(lastVoiced + 0.01);

    // tuning offset: where the notes sit between the piano's keys
    var sx = 0, sy = 0;
    raw.forEach(function (n) {
      var frac = (n.midi - Math.round(n.midi)) * 2 * Math.PI, wgt = n.end - n.start;
      sx += Math.cos(frac) * wgt; sy += Math.sin(frac) * wgt;
    });
    var offset = raw.length ? Math.atan2(sy, sx) / (2 * Math.PI) : 0;
    if (opts.noOffset) offset = 0;

    var notes = raw.map(function (n) {
      return { start: n.start, end: n.end, midi: n.midi, pitch: Math.round(n.midi - offset) };
    });
    return { notes: notes, offset: offset };
  }
  /* Guess the beat from the gaps between note starts. Returns quarter notes per minute. */
  function estimateTempo(notes, grid) {
    grid = grid || 0.5;
    var iois = [];
    for (var i = 1; i < notes.length; i++) iois.push(notes[i].start - notes[i - 1].start);
    if (iois.length < 2) return 100;
    var best = 100, bestErr = Infinity;
    for (var bpm = 50; bpm <= 200; bpm += 1) {
      var unit = 60 / bpm * grid, err = 0;
      for (var j = 0; j < iois.length; j++) {
        var r = iois[j] / unit, q = Math.max(1, Math.round(r));
        err += Math.abs(r - q) / Math.sqrt(q);
      }
      err = err / iois.length + 0.1 * Math.abs(Math.log(bpm / 100) / Math.LN2);
      if (err < bestErr) { bestErr = err; best = bpm; }
    }
    return best;
  }

  /* Fit notes to a beat. opts: { bpm (or leave out to guess), grid: smallest note in quarter notes }
     Returns { events: [ { d, pitches } ], bpm } */
  function quantize(notes, opts) {
    opts = opts || {};
    var grid = opts.grid || 0.5;
    var bpm = opts.bpm || estimateTempo(notes, grid);
    var unit = 60 / bpm * grid;
    var events = [];
    if (!notes.length) return { events: events, bpm: bpm };
    var t0 = notes[0].start, lastQ = -1, starts = [];
    notes.forEach(function (n) {
      var q = Math.round((n.start - t0) / unit);
      if (q <= lastQ) q = lastQ + 1;
      starts.push(q); lastQ = q;
    });
    notes.forEach(function (n, i) {
      var endQ = Math.max(starts[i] + 1, Math.round((n.end - t0) / unit));
      var isLast = i === notes.length - 1;
      var nextQ = isLast ? endQ : starts[i + 1];
      var restUnits = nextQ - endQ;
      var restBeats = restUnits * grid;
      if (!isLast && restBeats >= 1) {
        events.push({ d: (endQ - starts[i]) * grid, pitches: [n.pitch], tie: false });
        events.push({ d: restBeats, pitches: [], tie: false });
      } else {
        events.push({ d: Math.max(1, nextQ - starts[i]) * grid, pitches: [n.pitch], tie: false });
      }
    });
    return { events: events, bpm: bpm };
  }

  /* Notes -> a score, with a guessed key. */
  function toScore(notes, opts) {
    opts = opts || {};
    var q = quantize(notes, opts);
    var score = M.newScore();
    score.title = opts.title || 'What I whistled';
    score.events = q.events;
    score.tempo = q.bpm;
    if (opts.time) score.time = opts.time;
    if (q.events.length) score.key = M.estimateKey(q.events);
    return score;
  }

  /* A test tone: one sine note after another. notes: [ { pitch, dur (seconds), gap } ] */
  function synth(notes, sampleRate, opts) {
    opts = opts || {};
    var total = notes.reduce(function (a, n) { return a + n.dur + (n.gap || 0); }, 0.2);
    var out = new Float32Array(Math.ceil(total * sampleRate));
    var pos = Math.floor(0.1 * sampleRate), phase = 0;
    notes.forEach(function (n) {
      var f = M.midiToFreq(n.pitch + (opts.detune || 0));
      var len = Math.floor(n.dur * sampleRate);
      for (var i = 0; i < len; i++) {
        var env = Math.min(1, i / (0.01 * sampleRate), (len - i) / (0.01 * sampleRate));
        phase += 2 * Math.PI * f / sampleRate;
        out[pos + i] = 0.3 * env * (Math.sin(phase) + (opts.harmonics ? 0.3 * Math.sin(2 * phase) : 0));
      }
      pos += len + Math.floor((n.gap || 0) * sampleRate);
    });
    return out;
  }

  WT.pitch = { RANGES: RANGES, detect: detect, shortRms: shortRms, blockSize: blockSize, track: track, segment: segment,
    estimateTempo: estimateTempo, quantize: quantize, toScore: toScore, synth: synth };
})(typeof window !== 'undefined' ? window : globalThis);
