/* WhistleTab: keeps the pages on the phone so the app works with no internet.
   Change VERSION whenever a file below changes, so phones fetch the new copy. */
const VERSION = 'wt-2026-12-15a';
const FILES = ['./', 'index.html', 'player.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'LICENSE',
  'css/style.css', 'js/music.js', 'js/abc.js', 'js/chords.js', 'js/tab.js', 'js/chordpop.js', 'js/pitch.js',
  'js/match.js', 'js/io.js', 'js/render.js', 'js/chordsheet.js', 'js/tabtext.js', 'js/app.js', 'js/chordpop.js',
  'data/chord-shapes.js', 'data/tunes.js'];
// each file on its own, so one missing file does not stop the rest being kept
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION)
  .then(c => Promise.all(FILES.map(f => c.add(f).catch(() => {})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// the network first (so changes show), the stored copy when there is no network
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
