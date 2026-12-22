/*
  Melomaniac music sources.

  Audio:   iTunes Search API. Free, no key, 30 second previews and artwork.
           Apple rate-limits it (about 20 calls a minute per visitor), so a run only
           makes about 5 calls and results are cached for the page session.
  Lyrics:  LRCLIB (https://lrclib.net), searched by title and artist, then ranked so the
           right version is used. Used only for lyrics mode, fetched on demand and never
           stored. Check its terms before launching publicly.
*/
(function (root) {
  'use strict';
  var C = root.EchoCore;
  var cache = {};

  function fetchJSON(url, ms) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, ms || 8000) : null;
    return fetch(url, ctl ? { signal: ctl.signal } : undefined)
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .finally(function () { if (timer) clearTimeout(timer); });
  }

  // Some browsers or networks block cross-origin fetch to iTunes; JSONP always works.
  var jsonpId = 0;
  function jsonp(url, ms) {
    return new Promise(function (resolve, reject) {
      var name = '__echoJsonp' + (++jsonpId), s = document.createElement('script');
      var timer = setTimeout(function () { cleanup(); reject(new Error('timeout')); }, ms || 8000);
      function cleanup() { clearTimeout(timer); delete root[name]; if (s.parentNode) s.parentNode.removeChild(s); }
      root[name] = function (data) { cleanup(); resolve(data); };
      s.onerror = function () { cleanup(); reject(new Error('script error')); };
      s.src = url + '&callback=' + name;
      document.head.appendChild(s);
    });
  }

  function itunesSearch(term) {
    var url = 'https://itunes.apple.com/search?media=music&entity=song&limit=15&country=US&term=' + encodeURIComponent(term);
    return fetchJSON(url).catch(function () { return jsonp(url); }).then(function (d) { return d.results || []; });
  }

  var BAD_WORDS = /\b(karaoke|tribute|instrumental|cover|made famous|originally performed)\b/i;
  var VERSION_WORDS = /\b(live|remix|acoustic|demo|sped up|slowed|version)\b/i;

  function pickBest(results, song) {
    var want = C.normTitle(song.t);
    var credited = song.a.map(C.base);
    var best = null;
    results.forEach(function (r) {
      if (!r.previewUrl || !r.trackName) return;
      var got = C.normTitle(r.trackName);
      var titleOk = got === want || (got.length >= 3 && (got.indexOf(want) === 0 || want.indexOf(got) === 0));
      if (!titleOk) return;
      var by = C.base((r.artistName || '') + ' ' + (r.collectionArtistName || ''));
      if (!credited.some(function (a) { return by.indexOf(a) >= 0; })) return;
      var meta = r.trackName + ' ' + (r.collectionName || '');
      if (BAD_WORDS.test(meta)) return;
      var score = (got === want ? 10 : 0);
      if (VERSION_WORDS.test(meta) && !VERSION_WORDS.test(song.t)) score -= 6;
      if (credited.length && by.indexOf(credited[0]) >= 0) score += 2;
      if (!best || score > best.score) best = { score: score, r: r };
    });
    if (!best) return null;
    var r = best.r;
    return {
      previewUrl: r.previewUrl,
      artwork: (r.artworkUrl100 || '').replace('100x100bb', '400x400bb'),
      trackName: r.trackName,
      artistName: r.artistName,
      collectionName: r.collectionName || '',
      durationSec: r.trackTimeMillis ? r.trackTimeMillis / 1000 : 0
    };
  }

  // Resolves to {previewUrl, artwork, ...} or null if no confident match.
  function resolveTrack(song) {
    if (cache[song.id] !== undefined) return Promise.resolve(cache[song.id]);
    var term = song.t.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim() + ' ' + song.a[0];
    return itunesSearch(term).then(function (results) {
      var best = pickBest(results, song);
      cache[song.id] = best;
      return best;
    });
  }

  /* ---------- Lyrics (for lyrics mode) ---------- */
  function cleanLines(text) {
    var lines = String(text || '').split(/\r?\n/)
      .map(function (l) { return l.replace(/^\[[0-9:.]+\]\s*/, '').trim(); })
      .filter(function (l) { return l && !/^\[.*\]$/.test(l) && !/^\(.*\)$/.test(l); });
    return lines.filter(function (l, i) { return i === 0 || l.toLowerCase() !== lines[i - 1].toLowerCase(); });
  }
  // LRCLIB search returns several versions of a track (album, single, extended, live...),
  // plus lookalikes. Keep only real matches, then prefer the version closest in length to the
  // preview's full track, because that is the one with the standard lyrics.
  function rankLyrics(list, song, durationSec) {
    if (!Array.isArray(list)) return null;
    var titles = [C.normTitle(song.t)].concat((song.alt || []).map(C.normTitle));
    var credited = song.a.map(C.base);
    var best = null;
    list.forEach(function (x) {
      if (!x || x.instrumental) return;
      var text = x.plainLyrics || x.syncedLyrics;
      if (!text) return;
      var meta = (x.trackName || '') + ' ' + (x.albumName || '');
      if (BAD_WORDS.test(meta)) return;
      var got = C.normTitle(x.trackName || x.name || '');
      if (got.length < 2) return;
      var exact = titles.indexOf(got) >= 0;
      var near = titles.some(function (t) { return got.length >= 3 && (got.indexOf(t) === 0 || t.indexOf(got) === 0); });
      if (!exact && !near) return;
      var by = C.base(x.artistName || '');
      if (!credited.some(function (a) { return by.indexOf(a) >= 0 || (by.length > 2 && a.indexOf(by) >= 0); })) return;
      var score = (exact ? 10 : 0) + (by.indexOf(credited[0]) >= 0 ? 2 : 0) + (x.plainLyrics ? 1 : 0);
      if (VERSION_WORDS.test(meta) && !VERSION_WORDS.test(song.t)) score -= 5;
      if (durationSec && x.duration) score -= Math.min(8, Math.abs(x.duration - durationSec) / 6);
      if (cleanLines(text).length < 4) return;
      if (!best || score > best.score) best = { score: score, x: x };
    });
    return best && best.x;
  }

  // Resolves to an array of lyric lines, or null. When it is null, lyricsIssue says why:
  // "none" (the service answered but had nothing) or "unreachable" (it could not be reached).
  function fetchLyrics(song, track) {
    var name = song.t.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    var dur = track && track.durationSec || 0;
    var tried = 0, failed = 0;
    function attempt(params) {
      tried++;
      return fetchJSON('https://lrclib.net/api/search?' + params.toString(), 9000).then(function (list) {
        var hit = rankLyrics(list, song, dur);
        return hit ? cleanLines(hit.plainLyrics || hit.syncedLyrics) : null;
      }, function (err) {
        failed++;
        if (root.console && console.warn) console.warn('Melomaniac: lyrics lookup failed', err && err.message || err);
        return null;
      });
    }
    return attempt(new URLSearchParams({ track_name: name, artist_name: song.a[0] }))
      .then(function (lines) { return lines || attempt(new URLSearchParams({ q: name + ' ' + song.a[0] })); })
      .then(function (lines) {
        root.EchoMusic.lyricsIssue = lines ? '' : (failed === tried ? 'unreachable' : 'none');
        return lines;
      });
  }
  // Hide the exact title wherever it appears, so lyrics mode is not a giveaway.
  function maskTitle(line, song) {
    var title = song.t.replace(/\([^)]*\)/g, '').trim();
    if (title.length < 3) return line;
    var esc = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['\u2019]/g, "['\u2019]?");
    return line.replace(new RegExp(esc, 'gi'), '____');
  }
  // A run of consecutive lines from the body of the song.
  function pickLines(lines, count, rng) {
    rng = rng || Math.random;
    var lo = Math.floor(lines.length * 0.15);
    var hi = Math.max(lo, lines.length - count);
    var start = lo + Math.floor(rng() * (hi - lo + 1));
    return lines.slice(start, start + count);
  }

  root.EchoMusic = {
    resolveTrack: resolveTrack, fetchLyrics: fetchLyrics, maskTitle: maskTitle, pickLines: pickLines,
    _pickBest: pickBest
  };
})(typeof self !== 'undefined' ? self : this);
