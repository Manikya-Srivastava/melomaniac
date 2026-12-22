/* Melomaniac: game UI and flow. Rules live in js/matcher.js, audio sources in js/music.js. */
(function () {
  'use strict';

  var C = window.EchoCore, M = window.EchoMusic;
  var $ = function (id) { return document.getElementById(id); };
  var CLIP = C.CLIP_SECONDS, TOTAL = C.CLIP_SECONDS + C.ANSWER_SECONDS, RUN_LEN = C.RUN_LENGTH;
  // Debug: add ?speed=10 to the URL to run rounds 10x faster while testing.
  var SPEED = Math.max(0.1, Number(new URLSearchParams(location.search).get('speed')) || 1);
  var REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Storage ---------- */
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };
  var settings = Object.assign({ genre: 'all', lyrics: false, volume: 0.8 }, store.get('echorun.settings.v1', {}));
  var stats = store.get('echorun.stats.v1', { runs: [] });
  if (!stats || !Array.isArray(stats.runs)) stats = { runs: [] };
  var recent = store.get('echorun.recent.v1', []);
  function saveSettings() { store.set('echorun.settings.v1', settings); }

  /* ---------- Catalog ---------- */
  var SONGS = C.hydrate(window.ECHO_SONGS_RAW, window.ECHO_ARTIST_ALIASES);
  var INDEX = C.buildIndex(SONGS);
  var GENRES = window.ECHO_GENRES;
  function genreLabel(id) { for (var i = 0; i < GENRES.length; i++) if (GENRES[i].id === id) return GENRES[i].label; return 'All genres'; }
  if (!GENRES.some(function (g) { return g.id === settings.genre; })) settings.genre = 'all';

  /* ---------- Small helpers ---------- */
  function svgIcon(id, cls) {
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#' + id + '"/></svg>';
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmt(sec) { sec = Math.max(0, Math.ceil(sec)); return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2); }
  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3600);
  }
  function outcome(r) { return r.song && r.artist ? 'both' : r.song ? 'song' : r.artist ? 'artist' : 'miss'; }
  var OUTCOME_TEXT = { both: 'Both right', song: 'Song only', artist: 'Artist only', miss: 'Missed' };

  /* ---------- Screens ---------- */
  var screens = { home: $('screen-home'), game: $('screen-game'), results: $('screen-results'), stats: $('screen-stats') };
  var current = 'home';
  function show(name, focusSel) {
    current = name;
    Object.keys(screens).forEach(function (k) { screens[k].hidden = k !== name; });
    document.body.dataset.screen = name;
    window.scrollTo(0, 0);
    var f = focusSel && screens[name].querySelector(focusSel);
    if (f) f.focus({ preventScroll: true });
    if (name === 'home') homeViz.resize();
    if (name === 'game') gameViz.resize();
  }

  /* ---------- Bokeh backdrop ---------- */
  (function bokeh() {
    var host = $('bokeh'), colors = ['255,150,40', '255,176,72', '255,118,28', '255,196,112', '232,96,18', '255,164,60'];
    var seed = 11; function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    function disc(x, y, size, alpha, blur) {
      var i = document.createElement('i');
      i.style.cssText = 'left:' + x.toFixed(1) + '%;top:' + y.toFixed(1) + '%;width:' + size.toFixed(0) + 'px;height:' + size.toFixed(0) + 'px;opacity:' + alpha.toFixed(2) +
        ';filter:blur(' + blur.toFixed(1) + 'px);--rgb:' + colors[Math.floor(rnd() * colors.length)] +
        ';--d:' + (36 + rnd() * 40).toFixed(0) + 's;--dx:' + ((rnd() - .5) * 40).toFixed(0) + 'px;--dy:' + ((rnd() - .5) * 40).toFixed(0) + 'px';
      host.appendChild(i);
    }
    var n;
    for (n = 0; n < 7; n++) disc(rnd() * 100 - 8, 0 + rnd() * 36, 110 + rnd() * 110, .12 + rnd() * .12, 8 + rnd() * 4);          // big, far out of focus
    for (n = 0; n < 9; n++) disc(n * 12 - 6 + rnd() * 6, 40 + rnd() * 16, 34 + rnd() * 50, .30 + rnd() * .30, 1 + rnd() * 1.5);   // the glowing band
    for (n = 0; n < 9; n++) disc(rnd() * 100, 8 + rnd() * 70, 18 + rnd() * 30, .22 + rnd() * .30, .6 + rnd() * 1.2);               // small sharp ones
  })();

  /* ---------- Equalizer (LED bars) ---------- */
  var COLOR_MODES = {
    purple: { h: 268, s: 96, l0: 52, l1: 78, glow: 'drop-shadow(0 0 14px rgba(166,107,255,.85)) drop-shadow(0 0 4px rgba(190,140,255,.6))' },
    blue:   { h: 211, s: 100, l0: 54, l1: 76, glow: 'drop-shadow(0 0 10px rgba(61,155,255,.65))' },
    red:    { h: 352, s: 100, l0: 56, l1: 78, glow: 'drop-shadow(0 0 10px rgba(255,74,92,.65))' },
    gold:   { h: 43,  s: 100, l0: 50, l1: 72, glow: 'drop-shadow(0 0 12px rgba(255,194,51,.7))' },
    miss:   { h: 275, s: 14,  l0: 42, l1: 62, glow: 'drop-shadow(0 0 4px rgba(154,136,171,.3))' },
    rainbow:{ h: 0,   s: 100, l0: 52, l1: 74, glow: 'drop-shadow(0 0 10px rgba(166,107,255,.55))' }
  };
  var RAINBOW = [[0, 218], [.2, 268], [.42, 352], [.6, 24], [.78, 48], [1, 112]];
  function rainbowHue(p) {
    for (var i = 1; i < RAINBOW.length; i++) {
      if (p <= RAINBOW[i][0]) {
        var a = RAINBOW[i - 1], b = RAINBOW[i], t = (p - a[0]) / (b[0] - a[0]);
        return a[1] + (b[1] - a[1]) * t;
      }
    }
    return RAINBOW[RAINBOW.length - 1][1];
  }

  function Visualizer(canvas, bars) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.n = bars;
    this.levels = new Float32Array(bars); this.peaks = new Float32Array(bars);
    this.mode = 'purple'; this.energy = 0.15; this.w = 0; this.h = 0;
    this.setMode('purple');
  }
  Visualizer.prototype.setMode = function (m) {
    this.mode = m; this.canvas.style.filter = COLOR_MODES[m].glow;
  };
  Visualizer.prototype.resize = function () {
    var r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  Visualizer.prototype.draw = function (t) {
    if (!this.w) { this.resize(); if (!this.w) return; }
    var ctx = this.ctx, n = this.n, W = this.w, H = this.h, mode = COLOR_MODES[this.mode];
    ctx.clearRect(0, 0, W, H);
    var gap = Math.max(3, Math.round(W / n * .22)), bw = (W - gap * (n - 1)) / n;
    var segH = 7, segGap = 3, rows = Math.floor((H + segGap) / (segH + segGap));
    var motion = REDUCED ? 0.35 : 1;
    var beat = Math.pow(.5 + .5 * Math.sin(t * .0105), 3);
    for (var i = 0; i < n; i++) {
      var f = i / (n - 1);
      var wave = .5 + .5 * Math.sin(t * .0036 * (1 + (i % 5) * .27) + i * .93);
      var slow = .55 + .45 * Math.sin(t * .0016 + i * .41);
      var bass = 1 - f * .32;
      var target = this.energy * (.2 + .8 * wave * slow * (.62 + .38 * beat)) * bass * motion + (1 - motion) * this.energy * .4;
      this.levels[i] += (target - this.levels[i]) * .22;
      var lvl = Math.min(1, this.levels[i]);
      this.peaks[i] = Math.max(this.peaks[i] - .0075, lvl);
      var lit = Math.max(1, Math.round(lvl * rows));
      var x = i * (bw + gap);
      var hue = this.mode === 'rainbow' ? rainbowHue(f) : mode.h + (this.mode === 'purple' ? (f - .5) * 26 : 0);
      for (var r = 0; r < lit; r++) {
        var lp = r / rows;
        ctx.fillStyle = 'hsl(' + hue.toFixed(0) + ',' + mode.s + '%,' + (mode.l0 + (mode.l1 - mode.l0) * lp).toFixed(0) + '%)';
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, H - (r + 1) * segH - r * segGap, bw, segH, 2) : ctx.rect(x, H - (r + 1) * segH - r * segGap, bw, segH);
        ctx.fill();
      }
      var pr = Math.min(rows - 1, Math.round(this.peaks[i] * rows));
      if (pr > lit) {
        ctx.fillStyle = 'hsla(' + hue.toFixed(0) + ',' + mode.s + '%,86%,.9)';
        ctx.fillRect(x, H - (pr + 1) * segH - pr * segGap, bw, 3);
      }
    }
  };

  var homeViz = new Visualizer($('home-canvas'), 26);
  homeViz.setMode('rainbow'); homeViz.energy = .62;
  var gameViz = new Visualizer($('game-canvas'), 26);
  window.addEventListener('resize', function () { homeViz.resize(); gameViz.resize(); });

  function loop(t) {
    if (current === 'home') homeViz.draw(t);
    else if (current === 'game') { gameViz.draw(t); tickRound(); }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  /* ---------- Run state ---------- */
  var audio = new Audio();
  audio.preload = 'auto';
  var run = null;      // { entries:[{song, deep, track, result, lyrics}], index, score }
  var round = null;    // current round state
  var loadingToken = 0;

  function entry() { return run.entries[run.index]; }

  function renderPips() {
    var lis = $('pips').children;
    for (var i = 0; i < lis.length; i++) {
      var e = run && run.entries[i];
      var cls = '';
      if (i >= RUN_LEN - C.DEEP_ROUNDS) cls += 'is-deep ';
      if (e && e.result) cls += 'is-' + outcome(e.result);
      else if (run && i === run.index) cls += 'is-current';
      lis[i].className = cls.trim();
    }
  }
  function renderHeader() {
    $('g-count').textContent = 'Song ' + (run.index + 1) + ' of ' + RUN_LEN;
    $('g-tier').hidden = !entry().deep;
    $('g-score').textContent = run.score;
    renderPips();
  }

  /* Build a run: 3 main songs then 2 deep cuts, each confirmed to have a playable preview. */
  function startRun() {
    var token = ++loadingToken;
    stopAudio();
    run = null; round = null;
    show('game');
    setOverlay(true, 'Finding your songs', false);
    $('answer').value = ''; setAnswerEnabled(false);
    $('reveal').hidden = true; $('answer-form').hidden = false;
    $('pips').querySelectorAll('li').forEach(function (li, i) { li.className = i >= RUN_LEN - C.DEEP_ROUNDS ? 'is-deep' : ''; });
    $('g-count').textContent = 'Song 1 of ' + RUN_LEN; $('g-score').textContent = '0'; $('g-tier').hidden = true;
    setStatus('Getting your songs ready');
    gameViz.setMode('purple'); gameViz.energy = .12; setBarProgress(0, 0);

    var deck = C.makeDeck(SONGS, settings.genre, recent);
    var need = [{ tier: 'm', n: C.RUN_LENGTH - C.DEEP_ROUNDS }, { tier: 'd', n: C.DEEP_ROUNDS }];
    var errors = 0;

    function resolveSome(pool, n) {
      var got = [];
      function attempt() {
        if (got.length >= n) return Promise.resolve(got);
        var batch = pool.splice(0, n - got.length);
        if (!batch.length) return Promise.resolve(got);
        return Promise.all(batch.map(function (song) {
          return M.resolveTrack(song).then(function (track) { return { song: song, track: track }; },
            function () { errors++; return { song: song, track: null }; });
        })).then(function (rs) {
          rs.forEach(function (r) { if (r.track) got.push(r); });
          if (errors >= 6 && !got.length) return got;      // network is clearly down
          return attempt();
        });
      }
      return attempt();
    }

    // main and deep resolve in parallel; each tops itself up if some songs have no preview
    Promise.all([resolveSome(deck.main, need[0].n), resolveSome(deck.deep, need[1].n)]).then(function (parts) {
      if (token !== loadingToken) return;
      var main = parts[0], deep = parts[1];
      if (main.length < need[0].n || deep.length < need[1].n) {
        setOverlay(true, errors ? 'Couldn\u2019t load songs. Check your connection and try again.' : 'Not enough songs found for this genre. Try another genre.', true);
        return;
      }
      var entries = main.map(function (r) { return { song: r.song, track: r.track, deep: false, result: null }; })
        .concat(deep.map(function (r) { return { song: r.song, track: r.track, deep: true, result: null }; }));
      run = { entries: entries, index: 0, score: 0, genre: settings.genre };
      recent = recent.concat(entries.map(function (e) { return e.song.id; })).slice(-40);
      store.set('echorun.recent.v1', recent);
      if (deck.mixed) toast('Not many ' + genreLabel(settings.genre) + ' songs yet. Some others are mixed in.');
      if (settings.lyrics) entries.forEach(function (e) { e.lyrics = M.fetchLyrics(e.song, e.track); });
      setOverlay(false);
      prepareRound(true);
    });
  }

  function setOverlay(on, text, failed) {
    $('loading').hidden = !on;
    if (text) $('loading-text').textContent = text;
    $('load-actions').hidden = !failed;
    document.querySelector('#loading .load-eq').hidden = !!failed;
  }

  /* ---------- A round ---------- */
  function prepareRound(needsTap) {
    var e = entry();
    round = {
      phase: needsTap ? 'ready' : 'idle', t0: 0, lyricIdx: 0, lyricLines: null, lyricNext: 0,
      audioActive: false, lyricsOn: !!settings.lyrics,
      found: { song: false, artist: false }, tries: 0, flash: false, flashT: 0
    };
    renderHeader();
    $('reveal').hidden = true; $('answer-form').hidden = false;
    $('answer').value = ''; hideSuggest(); setAnswerEnabled(false);
    $('lyrics').innerHTML = '';
    gameViz.setMode('purple'); gameViz.energy = .14;
    setBarProgress(0, 0);
    updateMuteButton();
    setStatus('Press play when you\u2019re ready for song ' + (run.index + 1));
    $('g-status').className = 'status';
    $('mode-note').textContent = '';
    $('btn-skip').disabled = true;
    $('btn-mute').focus({ preventScroll: true });
  }

  function beginRound() {
    // Must be called from a tap so audio is allowed to start.
    var e = entry();
    $('btn-skip').disabled = false;
    setAnswerEnabled(true);
    round.phase = 'starting';
    if (!e.lyrics) e.lyrics = M.fetchLyrics(e.song, e.track);
    if (settings.lyrics) {
      startLyricsMode(true).then(function (ok) { if (!ok) startAudio(); });
    } else {
      startAudio();
    }
    $('answer').focus({ preventScroll: true });
  }

  function startAudio() {
    var e = entry();
    round.lyricsOn = false;
    audio.src = e.track.previewUrl;
    audio.volume = settings.volume;
    audio.currentTime = 0;
    var p = audio.play();
    var go = function () {
      if (!round || round.phase === 'done') return;
      if (!round.t0) round.t0 = performance.now();
      round.audioActive = true;
      if (round.phase === 'starting') round.phase = 'playing';
      afterModeChange();
    };
    if (p && p.then) {
      p.then(go).catch(function () {
        round.phase = 'blocked'; round.audioActive = false;
        setStatus('Your browser blocked the audio. Press play to start the song.');
        updateMuteButton();
      });
    } else go();
    setStatus('Playing: you can start typing');
  }

  function startLyricsMode(initial) {
    var e = entry();
    round.lyricsOn = true;
    if (!round.t0 && initial) { /* clock starts once we know lyrics exist */ }
    var wait = e.lyrics || (e.lyrics = M.fetchLyrics(e.song, e.track));
    var timeout = new Promise(function (res) { setTimeout(function () { res('timeout'); }, 7000); });
    setStatus('Loading lyrics');
    return Promise.race([wait, timeout]).then(function (lines) {
      if (!round || round.phase === 'done') return true;
      if (!lines || lines === 'timeout') {
        round.lyricsOn = false;
        toast(lines === 'timeout' ? 'The lyrics are taking too long, so you\u2019ll hear the song instead.'
          : M.lyricsIssue === 'unreachable' ? 'Couldn\u2019t reach the lyrics service, so you\u2019ll hear the song instead.'
          : 'No lyrics found for this song, so you\u2019ll hear it instead.');
        return false;
      }
      round.lyricLines = M.pickLines(lines, 7).map(function (l) { return M.maskTitle(l, e.song); });
      round.lyricIdx = 0;
      if (!round.t0) round.t0 = performance.now();
      if (round.phase === 'starting' || round.phase === 'blocked') round.phase = 'playing';
      round.lyricNext = elapsed();
      audio.pause(); round.audioActive = false;
      afterModeChange();
      return true;
    });
  }

  // The line under the equalizer while a round is live, given what has been found so far.
  function baseStatus() {
    var f = round.found;
    if (f.song && !f.artist) return 'Song right. Now the artist';
    if (f.artist && !f.song) return 'Artist right. Now the song';
    if (round.phase === 'answering') return 'The song has stopped. Keep guessing until the timer ends';
    return round.lyricsOn ? 'Reading the lyrics: you can start typing' : 'Playing: you can start typing';
  }
  function refreshStatus() { if (round && !round.flash) setStatus(baseStatus()); }
  function flashStatus(text, kind) {
    var rd = round, el = $('g-status');
    clearTimeout(rd.flashT);
    rd.flash = true; el.className = 'status' + (kind ? ' is-' + kind : ''); el.textContent = text;
    rd.flashT = setTimeout(function () {
      if (round !== rd) return;
      rd.flash = false; el.className = 'status';
      if (rd.phase === 'playing' || rd.phase === 'answering') setStatus(baseStatus());
    }, 2200);
  }
  function liveMode() {
    var f = round.found;
    return f.song && f.artist ? 'gold' : f.song ? 'red' : f.artist ? 'blue' : 'purple';
  }

  function afterModeChange() {
    if (!round) return;
    var lyr = round.lyricsOn;
    $('mode-note').textContent = lyr ? 'Lyrics mode' : '';
    if (round.phase === 'playing') refreshStatus();
    gameViz.energy = lyr ? .1 : 1;
    updateMuteButton();
  }

  function updateMuteButton() {
    var b = $('btn-mute'), use = $('mute-icon');
    var ph = round && round.phase;
    var lyr = round && round.lyricsOn;
    b.classList.toggle('is-lyrics', !!(lyr && ph === 'playing'));
    if (ph === 'ready' || ph === 'blocked') {
      use.setAttribute('href', '#i-play'); b.disabled = false;
      b.setAttribute('aria-label', 'Play song ' + (run.index + 1));
    } else if (ph === 'playing') {
      use.setAttribute('href', lyr ? '#i-muted' : '#i-sound'); b.disabled = false;
      b.setAttribute('aria-label', lyr ? 'Unmute and hear the song' : 'Mute the song and show lyrics');
    } else {
      use.setAttribute('href', lyr ? '#i-muted' : '#i-sound'); b.disabled = true;
      b.setAttribute('aria-label', 'Sound control (available while the song plays)');
    }
  }

  function toggleMute() {
    if (!round) return;
    if (round.phase === 'ready' || round.phase === 'blocked') { beginRound(); return; }
    if (round.phase !== 'playing') return;
    if (round.lyricsOn) {
      // back to audio, from the current point in the clip
      settings.lyrics = false; saveSettings(); $('set-lyrics').checked = false;
      round.lyricsOn = false;
      audio.src = audio.src || entry().track.previewUrl;
      audio.volume = settings.volume;
      try { audio.currentTime = Math.min(elapsed(), CLIP); } catch (e) { /* not seekable yet */ }
      audio.play().then(function () { round.audioActive = true; afterModeChange(); }).catch(function () { afterModeChange(); });
      afterModeChange();
    } else {
      settings.lyrics = true; saveSettings(); $('set-lyrics').checked = true;
      startLyricsMode(false).then(function (ok) {
        if (!ok) { settings.lyrics = false; saveSettings(); $('set-lyrics').checked = false; afterModeChange(); }
      });
    }
  }

  function elapsed() { return round && round.t0 ? (performance.now() - round.t0) / 1000 * SPEED : 0; }

  // Runs every animation frame while the game screen is up.
  function tickRound() {
    if (!round) return;
    var ph = round.phase;
    var el = elapsed();
    if (ph === 'playing' || ph === 'answering') {
      setBarProgress(el, Math.min(el / TOTAL, 1));
      if (ph === 'playing') {
        if (round.lyricsOn && round.lyricLines && round.lyricIdx < round.lyricLines.length && el >= round.lyricNext && el < CLIP - 1) {
          spawnLyric(round.lyricLines[round.lyricIdx++]);
          round.lyricNext = el + 2.3;
        }
        if (el >= CLIP) endClip();
      } else if (el >= TOTAL) {
        finishRound(true);
      }
    }
    // fade out and stop the audio at the end of the clip, even after an early submit
    if (round.audioActive) {
      var left = CLIP - el;
      if (left <= 0) { stopAudio(); round.audioActive = false; if (round.phase === 'done') gameViz.energy = .22; }
      else if (left < .5) audio.volume = Math.max(0, Math.min(1, settings.volume * (left / .5)));
    }
  }

  function endClip() {
    round.phase = 'answering';
    stopAudioSoft();
    gameViz.energy = .12;
    refreshStatus();
    $('mode-note').textContent = '';
    updateMuteButton();
  }
  function stopAudioSoft() { stopAudio(); if (round) round.audioActive = false; }
  function stopAudio() { try { audio.pause(); } catch (e) { /* ignore */ } }

  function setBarProgress(sec, frac) {
    $('bar-fill').style.width = (frac * 100) + '%';
    $('bar-dot').style.left = (frac * 100) + '%';
    $('t-now').textContent = fmt(Math.floor(sec));
    $('t-left').textContent = fmt(TOTAL);
    $('bar').setAttribute('aria-valuenow', String(Math.round(sec)));
  }
  function setStatus(t) { $('g-status').textContent = t; }

  var lyricCount = 0;
  function spawnLyric(text) {
    var span = document.createElement('span'), box = $('lyrics');
    span.className = 'lyric'; span.textContent = text;
    span.style.left = ((lyricCount++ % 2 ? 24 : 5) + Math.random() * 5).toFixed(0) + '%';
    span.style.setProperty('--rise', Math.max(120, box.clientHeight - 24) + 'px');
    span.style.animationDuration = (8 / SPEED).toFixed(2) + 's';
    span.addEventListener('animationend', function () { span.remove(); });
    box.appendChild(span);
  }

  /* ---------- Answering ---------- */
  function setAnswerEnabled(on) { $('answer').disabled = !on; $('btn-submit').disabled = !on; }

  // A guess: right parts are kept, wrong guesses say "No beats", and the round carries on.
  function submitGuess() {
    if (!round || (round.phase !== 'playing' && round.phase !== 'answering')) return;
    var text = $('answer').value.trim();
    if (!text) { $('answer').focus(); return; }
    var rd = round, e = entry(), g = C.evaluate(e.song, text), f = rd.found;
    var newSong = g.song && !f.song, newArtist = g.artist && !f.artist;
    rd.tries++;
    $('answer').value = ''; hideSuggest();
    if (newSong || newArtist) {
      f.song = f.song || g.song; f.artist = f.artist || g.artist;
      gameViz.setMode(liveMode());
      if (f.song && f.artist) { finishRound(false); return; }   // nothing left to find
      flashStatus(newSong ? 'Song right. Now the artist' : 'Artist right. Now the song', newSong ? 'song' : 'artist');
    } else if (g.song || g.artist) {
      flashStatus('You already have that one', '');
    } else {
      flashStatus('No beats', 'miss');
      var inp = $('answer'); inp.classList.remove('is-shake'); void inp.offsetWidth; inp.classList.add('is-shake');
      gameViz.setMode('miss');
      setTimeout(function () { if (round === rd && rd.phase !== 'done') gameViz.setMode(liveMode()); }, 700);
    }
    $('answer').focus({ preventScroll: true });
  }

  // The round ends here: at 30 seconds, when both parts are found, or when the player skips.
  function finishRound(auto, skipped) {
    if (!round || (round.phase !== 'playing' && round.phase !== 'answering')) return;
    var e = entry(), f = round.found;
    if (auto && !skipped) {   // whatever is still typed in the box when time runs out gets one last look
      var pending = $('answer').value.trim();
      if (pending) { var g = C.evaluate(e.song, pending); f.song = f.song || g.song; f.artist = f.artist || g.artist; round.tries++; }
    }
    clearTimeout(round.flashT); round.flash = false; $('g-status').className = 'status';
    $('answer').classList.remove('is-shake');
    var r = { song: f.song, artist: f.artist, skipped: !!skipped, tries: round.tries };
    r.points = C.scoreRound(r.song, r.artist, e.deep);
    e.result = r;
    run.score += r.points;
    round.phase = 'done';
    // audio keeps playing to the end of the clip unless it was a timeout
    if (auto) { stopAudioSoft(); }
    reveal(e, r, auto);
  }

  function reveal(e, r, auto) {
    var o = outcome(r);
    hideSuggest(); setAnswerEnabled(false);
    $('answer-form').hidden = true;
    gameViz.setMode(o === 'both' ? 'gold' : o === 'song' ? 'red' : o === 'artist' ? 'blue' : 'miss');
    gameViz.energy = round.audioActive ? .8 : .22;
    updateMuteButton();
    $('btn-skip').disabled = true;
    setStatus(auto && !r.points ? 'Time\u2019s up' : o === 'miss' ? 'Missed this one' : 'Nice');
    $('rv-title').textContent = e.song.t;
    $('rv-artist').textContent = e.song.a.join(', ');
    var img = $('rv-art');
    if (e.track.artwork) { img.src = e.track.artwork; img.hidden = false; $('rv-art-empty').hidden = true; }
    else { img.hidden = true; $('rv-art-empty').hidden = false; }
    var pts = $('rv-points'); pts.textContent = '+' + r.points; pts.dataset.r = o;
    $('rv-song').className = 'chip ' + (r.song ? 'ok song' : 'miss');
    $('rv-song').innerHTML = svgIcon(r.song ? 'i-check' : 'i-miss') + (r.song ? 'Song right' : 'Song missed');
    $('rv-artist-chip').className = 'chip ' + (r.artist ? 'ok artist' : 'miss');
    $('rv-artist-chip').innerHTML = svgIcon(r.artist ? 'i-check' : 'i-miss') + (r.artist ? 'Artist right' : 'Artist missed');
    $('btn-next').textContent = run.index === RUN_LEN - 1 ? 'See results' : 'Next song';
    $('reveal').hidden = false;
    $('g-score').textContent = run.score;
    renderPips();
    $('btn-next').focus({ preventScroll: true });
  }

  function nextSong() {
    stopAudio();
    if (run.index >= RUN_LEN - 1) { finishRun(); return; }
    run.index++;
    prepareRound(false);
    beginRound();     // runs inside the tap, so audio is allowed to start
  }

  /* ---------- Finishing a run ---------- */
  function finishRun() {
    var score = run.score, prevBest = stats.runs.reduce(function (m, r) { return Math.max(m, r.score); }, -1);
    var rec = {
      t: Date.now(), score: score, genre: run.genre,
      parts: run.entries.map(function (e) { return outcome(e.result || {}); })
    };
    stats.runs.push(rec);
    if (stats.runs.length > 300) stats.runs = stats.runs.slice(-300);
    store.set('echorun.stats.v1', stats);
    renderResults(run, score, score > prevBest && prevBest >= 0);
    show('results', '#res-title');
  }

  function renderResults(r, score, isBest) {
    var rank = C.rankFor(score);
    $('res-score').textContent = score; $('res-max').textContent = C.MAX_SCORE;
    var rn = $('res-rank'); rn.textContent = rank.name; rn.dataset.top = String(rank.index === rank.count - 1);
    $('res-note').textContent = rank.note;
    $('res-best').hidden = !isBest;
    var barsHtml = '', listHtml = '';
    var maxPts = C.scoreRound(true, true, true);
    r.entries.forEach(function (e, i) {
      var res = e.result || { song: false, artist: false, points: 0 }, o = outcome(res);
      barsHtml += '<div class="rb ' + o + '"><div class="rb-well"><div class="rb-led" data-h="' + Math.max(4, Math.round(res.points / maxPts * 100)) + '"></div></div><span class="rb-n">' + (i + 1) + '</span></div>';
      listHtml += '<li><i class="dot ' + o + '"></i><div><div class="t">' + esc(e.song.t) + '</div><div class="a">' + esc(e.song.a.join(', ')) + (e.deep ? ' (deep cut)' : '') + '</div></div>' +
        '<div class="p"><b>+' + res.points + '</b><span>' + OUTCOME_TEXT[o] + '</span></div></li>';
    });
    var bars = $('res-bars'); bars.innerHTML = barsHtml;
    bars.setAttribute('aria-label', 'Points for each song: ' + r.entries.map(function (e) { return (e.result ? e.result.points : 0); }).join(', '));
    $('res-list').innerHTML = listHtml;
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      bars.querySelectorAll('.rb-led').forEach(function (el) { el.style.height = el.dataset.h + '%'; });
    }); });
  }

  /* ---------- Stats ---------- */
  function renderStats() {
    var runs = stats.runs, has = runs.length > 0;
    $('stats-empty').hidden = has; $('stats-body').hidden = !has;
    if (!has) return;
    var scores = runs.map(function (r) { return r.score; });
    var best = Math.max.apply(null, scores);
    var avg = Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length);
    var both = 0, total = 0;
    runs.forEach(function (r) { (r.parts || []).forEach(function (p) { total++; if (p === 'both') both++; }); });
    var pct = total ? Math.round(both / total * 100) : 0;
    var tiles = [['Runs played', runs.length], ['Best score', best], ['Average score', avg], ['Songs with both right', pct + '%']];
    $('tiles').innerHTML = tiles.map(function (t) { return '<div class="tile"><dt>' + t[0] + '</dt><dd>' + t[1] + '</dd></div>'; }).join('');

    var shown = runs.slice(-12), offset = runs.length - shown.length;
    var bestIdx = -1, bestVal = -1;
    shown.forEach(function (r, i) { if (r.score >= bestVal) { bestVal = r.score; bestIdx = i; } });
    $('chart-cap').textContent = runs.length > 12 ? 'Score per run, last 12 runs' : 'Score per run';
    var cols = '', xs = '', rows = '';
    shown.forEach(function (r, i) {
      var n = offset + i + 1, h = Math.max(1, r.score / C.MAX_SCORE * 100), rk = C.rankFor(r.score).name;
      cols += '<button type="button" class="col' + (i === bestIdx ? ' is-best' : '') + '" data-i="' + i + '" aria-label="Run ' + n + ': ' + r.score + ' points, ' + rk + (i === bestIdx ? ', best of these' : '') + '"><i style="--h:' + h + '%"></i></button>';
      xs += '<span>' + n + '</span>';
      rows += '<tr><td>' + n + '</td><td>' + r.score + '</td><td>' + esc(rk) + '</td></tr>';
    });
    $('chart-bars').innerHTML = cols; $('chart-x').innerHTML = xs; $('chart-table').querySelector('tbody').innerHTML = rows;
    $('chart-x').dataset.shown = String(shown.length);
    $('chart-tip').hidden = true;
    $('chart-note').hidden = shown.length < 2;
    $('chart-bars').onpointerover = $('chart-bars').onfocusin = function (ev) {
      var col = ev.target.closest && ev.target.closest('.col'); if (!col) return; showTip(col, shown, offset, bestIdx);
    };
    $('chart-bars').onclick = function (ev) { var col = ev.target.closest('.col'); if (col) showTip(col, shown, offset, bestIdx); };
    $('chart-bars').onpointerleave = function () { if (!$('chart-bars').contains(document.activeElement)) $('chart-tip').hidden = true; };
    $('chart-bars').onfocusout = function () { $('chart-tip').hidden = true; };
  }
  function showTip(col, shown, offset, bestIdx) {
    var i = Number(col.dataset.i), r = shown[i], tip = $('chart-tip'), plot = $('chart-plot');
    tip.innerHTML = '<b>Run ' + (offset + i + 1) + ': ' + r.score + '</b><br>' + esc(C.rankFor(r.score).name) + (i === bestIdx ? ', best here' : '');
    tip.hidden = false;
    var pr = plot.getBoundingClientRect(), cr = col.getBoundingClientRect();
    var x = cr.left + cr.width / 2 - pr.left, hh = Math.max(3 / pr.height, Math.min(1, r.score / C.MAX_SCORE)) * pr.height;
    var half = tip.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(pr.width - half, x)) + 'px';
    tip.style.top = (pr.height - hh - 8) + 'px';
  }

  /* ---------- Suggestions ---------- */
  var sug = { items: [], replace: 0, active: -1 };
  function hideSuggest() {
    sug.items = []; sug.active = -1;
    $('suggest').hidden = true; $('suggest').innerHTML = '';
    $('answer').setAttribute('aria-expanded', 'false'); $('answer').removeAttribute('aria-activedescendant');
  }
  function renderSuggest() {
    var res = C.suggest($('answer').value, INDEX, 6);
    if (!res) { hideSuggest(); return; }
    sug.items = res.items; sug.replace = res.replace; sug.active = -1;
    $('suggest').innerHTML = res.items.map(function (e, i) {
      return '<li role="option" id="sg-' + i + '" data-i="' + i + '" aria-selected="false"><i class="sg-dot ' + e.type + '"></i><span class="sg-main">' + esc(e.label) + '</span><span class="sg-sub">' + esc(e.sub) + '</span></li>';
    }).join('');
    $('suggest').hidden = false; $('answer').setAttribute('aria-expanded', 'true');
  }
  function setActive(i) {
    var lis = $('suggest').children;
    if (!lis.length) return;
    sug.active = (i + lis.length) % lis.length;
    for (var k = 0; k < lis.length; k++) { lis[k].classList.toggle('is-active', k === sug.active); lis[k].setAttribute('aria-selected', String(k === sug.active)); }
    $('answer').setAttribute('aria-activedescendant', 'sg-' + sug.active);
    lis[sug.active].scrollIntoView({ block: 'nearest' });
  }
  function applySuggestion(i) {
    var e = sug.items[i]; if (!e) return;
    var words = $('answer').value.trim().split(/\s+/);
    words.splice(Math.max(0, words.length - sug.replace), sug.replace, e.label);
    $('answer').value = words.join(' ') + ' ';
    hideSuggest(); $('answer').focus();
  }

  /* ---------- Settings, dialogs ---------- */
  function renderGenreChips() {
    $('genre-chips').innerHTML = GENRES.map(function (g) {
      return '<button type="button" class="opt" role="radio" aria-checked="' + (g.id === settings.genre) + '" data-g="' + g.id + '">' + esc(g.label) + '</button>';
    }).join('');
    $('genre-label').textContent = genreLabel(settings.genre);
  }
  function openDialog(id) { var d = $(id); d.returnValue = ''; if (!d.open) d.showModal(); }

  /* ---------- Wire up ---------- */
  $('btn-start').addEventListener('click', startRun);
  $('btn-again').addEventListener('click', startRun);
  $('btn-empty-start').addEventListener('click', startRun);
  $('btn-retry').addEventListener('click', startRun);
  $('btn-load-home').addEventListener('click', function () { loadingToken++; show('home', '#home-title'); });
  $('btn-genre').addEventListener('click', function () { openDialog('dlg-settings'); });
  $('btn-settings').addEventListener('click', function () { openDialog('dlg-settings'); });
  $('btn-how').addEventListener('click', function () { openDialog('dlg-how'); });
  $('btn-dev').addEventListener('click', function () { openDialog('dlg-dev'); });
  $('btn-stats').addEventListener('click', function () { renderStats(); show('stats', '#stats-title'); });
  $('btn-res-stats').addEventListener('click', function () { renderStats(); show('stats', '#stats-title'); });
  $('btn-res-home').addEventListener('click', function () { show('home', '#home-title'); });
  $('btn-stats-back').addEventListener('click', function () { show('home', '#home-title'); });

  $('btn-quit').addEventListener('click', function () {
    if (!run) { loadingToken++; stopAudio(); show('home', '#home-title'); return; }
    openDialog('dlg-quit');
  });
  $('dlg-quit').addEventListener('close', function () {
    if ($('dlg-quit').returnValue === 'quit') { loadingToken++; stopAudio(); round = null; run = null; show('home', '#home-title'); }
  });

  $('btn-mute').addEventListener('click', toggleMute);
  $('btn-skip').addEventListener('click', function () { finishRound(false, true); });
  $('btn-next').addEventListener('click', nextSong);

  $('answer-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (sug.active >= 0) { applySuggestion(sug.active); return; }
    submitGuess();
  });
  $('answer').addEventListener('input', renderSuggest);
  $('answer').addEventListener('keydown', function (ev) {
    if (ev.key === 'ArrowDown' && sug.items.length) { ev.preventDefault(); setActive(sug.active + 1); }
    else if (ev.key === 'ArrowUp' && sug.items.length) { ev.preventDefault(); setActive(sug.active - 1); }
    else if (ev.key === 'Tab' && sug.items.length && !ev.shiftKey) { ev.preventDefault(); applySuggestion(sug.active >= 0 ? sug.active : 0); }
    else if (ev.key === 'Escape' && sug.items.length) { ev.preventDefault(); hideSuggest(); }
  });
  $('answer').addEventListener('blur', function () { setTimeout(function () { if (document.activeElement !== $('answer')) hideSuggest(); }, 120); });
  $('suggest').addEventListener('mousedown', function (ev) { ev.preventDefault(); });
  $('suggest').addEventListener('click', function (ev) { var li = ev.target.closest('li'); if (li) applySuggestion(Number(li.dataset.i)); });

  $('genre-chips').addEventListener('click', function (ev) {
    var b = ev.target.closest('.opt'); if (!b) return;
    settings.genre = b.dataset.g; saveSettings(); renderGenreChips();
  });
  $('genre-chips').addEventListener('keydown', function (ev) {
    if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].indexOf(ev.key) < 0) return;
    ev.preventDefault();
    var ids = GENRES.map(function (g) { return g.id; }), i = ids.indexOf(settings.genre);
    i = (i + (ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : -1) + ids.length) % ids.length;
    settings.genre = ids[i]; saveSettings(); renderGenreChips();
    $('genre-chips').querySelector('[data-g="' + ids[i] + '"]').focus();
  });
  $('set-lyrics').checked = settings.lyrics;
  $('set-lyrics').addEventListener('change', function () { settings.lyrics = $('set-lyrics').checked; saveSettings(); });
  $('set-volume').value = settings.volume;
  $('set-volume').addEventListener('input', function () { settings.volume = Number($('set-volume').value); saveSettings(); if (!audio.paused) audio.volume = settings.volume; });
  $('btn-reset').addEventListener('click', function () { openDialog('dlg-reset'); });
  $('dlg-reset').addEventListener('close', function () {
    if ($('dlg-reset').returnValue === 'reset') { stats = { runs: [] }; store.set('echorun.stats.v1', stats); renderStats(); toast('Stats deleted.'); }
  });
  ['dlg-settings', 'dlg-how', 'dlg-dev'].forEach(function (id) {
    $(id).addEventListener('click', function (ev) { if (ev.target === $(id)) $(id).close(); });
  });

  renderGenreChips();
  show('home');

  // Handy for tests and tweaking in the console.
  window.EchoRun = { settings: settings, stats: function () { return stats; }, state: function () { return { run: run, round: round }; } };
})();
