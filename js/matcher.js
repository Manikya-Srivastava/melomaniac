/*
  Melomaniac core: answer matching, scoring, ranks, suggestions and deck building.
  Pure functions with no DOM access, so it can also be unit tested in Node.
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EchoCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- Game rules (edit here) ---------- */
  var CLIP_SECONDS = 15;      // the song plays this long
  var ANSWER_SECONDS = 15;    // extra time to answer after the song stops
  var RUN_LENGTH = 5;         // songs per run
  var DEEP_ROUNDS = 2;        // the last N songs of a run come from the deep-cut pool
  var POINTS = { song: 50, artist: 25, both: 100 };
  var DEEP_BONUS = { one: 10, both: 50 };

  function scoreRound(songOk, artistOk, deep) {
    if (!songOk && !artistOk) return 0;
    var both = songOk && artistOk;
    var pts = both ? POINTS.both : songOk ? POINTS.song : POINTS.artist;
    if (deep) pts += both ? DEEP_BONUS.both : DEEP_BONUS.one;
    return pts;
  }
  var MAX_SCORE = (RUN_LENGTH - DEEP_ROUNDS) * scoreRound(true, true, false) +
                  DEEP_ROUNDS * scoreRound(true, true, true);

  var RANKS = [
    { min: 0,   name: 'Background noise',  note: 'The volume was low this time. Try another run.' },
    { min: 100, name: 'Humming along',     note: 'You caught a few. Keep your ears open.' },
    { min: 200, name: 'Karaoke regular',   note: 'Solid. You know the hits.' },
    { min: 300, name: 'Playlist curator',  note: 'Good ear. Most of these were yours.' },
    { min: 400, name: 'Radio host',        note: 'You name tunes faster than most.' },
    { min: 500, name: 'Chart expert',      note: 'Deep cuts and all. Hard to beat.' },
    { min: 600, name: 'Perfect pitch',     note: 'Every song, every artist. Flawless.' }
  ];
  function rankFor(score) {
    var idx = 0;
    for (var i = 0; i < RANKS.length; i++) if (score >= RANKS[i].min) idx = i;
    return { index: idx, name: RANKS[idx].name, note: RANKS[idx].note, count: RANKS.length };
  }

  /* ---------- Text normalising ---------- */
  function stripMarks(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  // Lowercase, no accents, no punctuation, single spaces. "Don't" -> "dont", "R&B" -> "r and b".
  function base(s) {
    return stripMarks(String(s)).toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[\u2019'`]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }
  // For catalog titles: drop "(feat. X)", "(Remastered)" and similar bracketed text.
  function normTitle(s) { return base(String(s).replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')); }
  function stripThe(s) { return s.replace(/^(the|a)\s+/, ''); }
  function uniq(arr) {
    var seen = {}, out = [];
    arr.forEach(function (x) { if (x && !seen[x]) { seen[x] = 1; out.push(x); } });
    return out;
  }

  /* ---------- Fuzzy matching ---------- */
  function lev(a, b, max) {
    if (a === b) return 0;
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > max) return max + 1;
    var prev = new Array(lb + 1), cur = new Array(lb + 1), i, j;
    for (j = 0; j <= lb; j++) prev[j] = j;
    for (i = 1; i <= la; i++) {
      cur[0] = i;
      var rowMin = cur[0];
      for (j = 1; j <= lb; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        var v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return max + 1;
      var t = prev; prev = cur; cur = t;
    }
    return prev[lb];
  }
  // How many typos we forgive, by length. Short names must be exact.
  function allowedEdits(len) { return len <= 5 ? 0 : len <= 9 ? 1 : len <= 14 ? 2 : 3; }

  function overlaps(used, a, b) {
    for (var i = 0; i < used.length; i++) if (a < used[i][1] && b > used[i][0]) return true;
    return false;
  }
  // Find the best place in the typed tokens where any of the variants appears.
  function findBest(tokens, variants, used) {
    var best = null;
    for (var vi = 0; vi < variants.length; vi++) {
      var v = variants[vi];
      var vt = v.split(' ').length;
      var allow = allowedEdits(v.length);
      for (var n = Math.max(1, vt - 1); n <= vt + 1; n++) {
        for (var i = 0; i + n <= tokens.length; i++) {
          if (overlaps(used, i, i + n)) continue;
          var d = lev(tokens.slice(i, i + n).join(' '), v, allow);
          if (d <= allow && (!best || d < best.d || (d === best.d && v.length > best.len))) {
            best = { d: d, i: i, n: n, len: v.length };
          }
        }
      }
    }
    return best;
  }

  function titleVariants(song) {
    var main = normTitle(song.t);
    var v = [main, stripThe(main)];
    (song.alt || []).forEach(function (a) { v.push(base(a)); });
    var toks = main.split(' ');
    if (toks.length >= 5) v.push(toks.slice(0, 4).join(' ')); // long titles: the first four words are enough
    return uniq(v);
  }
  function artistVariants(names, aliasMap) {
    var v = [];
    names.forEach(function (name) {
      var b = base(name);
      v.push(b, stripThe(b));
      (aliasMap[b] || []).forEach(function (a) { v.push(base(a)); });
    });
    return uniq(v);
  }

  /* ---------- Catalog ---------- */
  function slug(s) { return base(s).replace(/ /g, '-'); }
  function hydrate(raw, aliases) {
    var aliasMap = {};
    Object.keys(aliases || {}).forEach(function (k) { aliasMap[base(k)] = aliases[k]; });
    var seen = {}, out = [];
    raw.forEach(function (r) {
      var song = {
        t: r[0],
        a: r[1].split('|'),
        g: r[2].split(','),
        tier: r[3] === 'd' ? 'd' : 'm',
        alt: r[4] ? r[4].split('|') : []
      };
      song.id = slug(song.t) + '--' + slug(song.a[0]);
      if (seen[song.id]) return;
      seen[song.id] = 1;
      song._tv = titleVariants(song);
      song._av = artistVariants(song.a, aliasMap);
      out.push(song);
    });
    out.aliasMap = aliasMap;
    return out;
  }

  /* ---------- Checking an answer ---------- */
  // Song and artist can be in any order, with typos, shortforms and extra words.
  function evaluate(song, input) {
    var tokens = base(input).split(' ').filter(Boolean);
    if (!tokens.length) return { song: false, artist: false };
    function run(first) {
      var used = [], S, A;
      if (first === 'song') {
        S = findBest(tokens, song._tv, used);
        if (S) used.push([S.i, S.i + S.n]);
        A = findBest(tokens, song._av, used);
      } else {
        A = findBest(tokens, song._av, used);
        if (A) used.push([A.i, A.i + A.n]);
        S = findBest(tokens, song._tv, used);
      }
      return { song: !!S, artist: !!A };
    }
    var r1 = run('song'), r2 = run('artist');
    return (r2.song + r2.artist > r1.song + r1.artist) ? r2 : r1;
  }

  /* ---------- Suggestions (autocomplete with shortforms and typo help) ---------- */
  // What a song suggestion shows: the title only. A "(feat. X)" or "(X Remix)" tag would
  // name an artist, so tags that mention one are dropped.
  function suggestionTitle(s) {
    var arts = s.a.map(base);
    var out = String(s.t).replace(/\s*[\(\[]([^\)\]]*)[\)\]]/g, function (m, inner) {
      var b = base(inner);
      if (/\b(feat|ft|featuring|with|prod)\b/.test(b)) return '';
      if (arts.some(function (a) { return a && b.indexOf(a) >= 0; })) return '';
      return m;
    }).replace(/\s+/g, ' ').trim();
    return out || s.t;
  }

  // Song rows never show who sings them (that would give the answer away), so songs that
  // share a title, like two different "Stay"s, collapse into one row.
  function buildIndex(songs) {
    var aliasMap = songs.aliasMap || {};
    var ents = [], artistSeen = {}, songSeen = {};
    songs.forEach(function (s) {
      var tn = normTitle(s.t), full = base(s.t);
      var keys = uniq([tn, stripThe(tn), full].concat((s.alt || []).map(base)));
      if (songSeen[tn]) {
        var prev = songSeen[tn];
        prev.keys = uniq(prev.keys.concat(keys));
        if (s.tier === 'm') prev.weight = 1;
      } else {
        songSeen[tn] = { type: 'song', label: suggestionTitle(s), sub: 'Song', weight: s.tier === 'm' ? 1 : 0, keys: keys };
        ents.push(songSeen[tn]);
      }
      s.a.forEach(function (name) {
        var b = base(name);
        if (artistSeen[b]) { if (s.tier === 'm') artistSeen[b].weight = 1; return; }
        var e = {
          type: 'artist', label: name, sub: 'Artist', weight: s.tier === 'm' ? 1 : 0,
          keys: uniq([b, stripThe(b)].concat((aliasMap[b] || []).map(base)))
        };
        artistSeen[b] = e;
        ents.push(e);
      });
    });
    return ents;
  }

  // Looks at the last few words typed and returns matching songs and artists.
  // `replace` is how many typed words a chosen suggestion should replace.
  function suggest(text, index, limit) {
    limit = limit || 6;
    if (!text || /\s$/.test(text)) return null;
    var raw = text.trim().split(/\s+/);
    for (var k = Math.min(4, raw.length); k >= 1; k--) {
      var frag = base(raw.slice(-k).join(' '));
      if (frag.length < 2) continue;
      var hits = [];
      for (var i = 0; i < index.length; i++) {
        var e = index[i], best = 0;
        for (var j = 0; j < e.keys.length; j++) {
          var key = e.keys[j], s = 0;
          if (key.indexOf(frag) === 0) s = 100 - Math.min(40, key.length - frag.length);
          else if (key.indexOf(' ' + frag) >= 0) s = 60;
          else if (frag.length >= 4 && lev(frag, key.slice(0, frag.length), 1) <= 1) s = 35;
          if (s > best) best = s;
        }
        if (best) hits.push({ e: e, score: best + e.weight * 6 + (e.type === 'artist' ? 1 : 0) });
      }
      if (hits.length) {
        hits.sort(function (a, b) { return b.score - a.score || (a.e.label < b.e.label ? -1 : 1); });
        return { items: hits.slice(0, limit).map(function (h) { return h.e; }), replace: k };
      }
    }
    return null;
  }

  /* ---------- Building a run ---------- */
  function shuffle(arr, rng) {
    rng = rng || Math.random;
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  // Candidate songs for each tier, filtered by genre, avoiding recent songs where possible.
  // If a genre is too small, other genres top it up and `mixed` is set.
  function makeDeck(songs, genre, recentIds, rng) {
    recentIds = recentIds || [];
    var mixed = false;
    function pool(tier) {
      var tierSongs = songs.filter(function (s) { return s.tier === tier; });
      var inGenre = genre === 'all' ? tierSongs : tierSongs.filter(function (s) { return s.g.indexOf(genre) >= 0; });
      var fresh = inGenre.filter(function (s) { return recentIds.indexOf(s.id) < 0; });
      var primary = shuffle(fresh.length >= 8 ? fresh : inGenre, rng);
      var need = tier === 'm' ? 8 : 6;
      if (primary.length < need && genre !== 'all') {
        mixed = true;
        var rest = tierSongs.filter(function (s) { return primary.indexOf(s) < 0; });
        primary = primary.concat(shuffle(rest, rng));
      }
      return primary;
    }
    return { main: pool('m'), deep: pool('d'), mixed: mixed };
  }

  return {
    CLIP_SECONDS: CLIP_SECONDS, ANSWER_SECONDS: ANSWER_SECONDS, RUN_LENGTH: RUN_LENGTH,
    DEEP_ROUNDS: DEEP_ROUNDS, POINTS: POINTS, DEEP_BONUS: DEEP_BONUS, MAX_SCORE: MAX_SCORE,
    RANKS: RANKS, scoreRound: scoreRound, rankFor: rankFor,
    base: base, normTitle: normTitle, lev: lev,
    hydrate: hydrate, evaluate: evaluate, buildIndex: buildIndex, suggest: suggest,
    shuffle: shuffle, makeDeck: makeDeck
  };
});
