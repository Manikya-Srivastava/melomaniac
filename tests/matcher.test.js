// Run with: node tests/matcher.test.js
const assert = require('assert');
const path = require('path');
global.window = {};
require(path.join(__dirname, '../js/songs.js'));
const C = require(path.join(__dirname, '../js/matcher.js'));

const songs = C.hydrate(window.ECHO_SONGS_RAW, window.ECHO_ARTIST_ALIASES);
const find = (t, a) => songs.find(s => s.t === t && (!a || s.a[0] === a));
let passed = 0;
function ok(name, fn) { try { fn(); passed++; } catch (e) { console.error('FAIL:', name, '\n  ', e.message); process.exitCode = 1; } }

/* ---------- rules from the deck ---------- */
ok('max score is 600', () => assert.strictEqual(C.MAX_SCORE, 600));
ok('normal round scoring: 50 / 25 / 100 / 0', () => {
  assert.strictEqual(C.scoreRound(true, false, false), 50);
  assert.strictEqual(C.scoreRound(false, true, false), 25);
  assert.strictEqual(C.scoreRound(true, true, false), 100);
  assert.strictEqual(C.scoreRound(false, false, false), 0);
});
ok('deep round scoring: +10 for one, +50 for both, nothing for a miss', () => {
  assert.strictEqual(C.scoreRound(true, false, true), 60);
  assert.strictEqual(C.scoreRound(false, true, true), 35);
  assert.strictEqual(C.scoreRound(true, true, true), 150);
  assert.strictEqual(C.scoreRound(false, false, true), 0);
});
ok('ranks cover 0 to 600', () => {
  assert.strictEqual(C.rankFor(0).index, 0);
  assert.strictEqual(C.rankFor(99).index, 0);
  assert.strictEqual(C.rankFor(100).index, 1);
  assert.strictEqual(C.rankFor(600).index, C.RANKS.length - 1);
});

/* ---------- catalog sanity ---------- */
ok('catalog has enough songs in both tiers', () => {
  const m = songs.filter(s => s.tier === 'm').length, d = songs.filter(s => s.tier === 'd').length;
  console.log(`  catalog: ${songs.length} songs (${m} main, ${d} deep)`);
  assert(m >= 150 && d >= 50);
});
ok('every genre has enough songs for a run', () => {
  window.ECHO_GENRES.filter(g => g.id !== 'all').forEach(g => {
    const m = songs.filter(s => s.tier === 'm' && s.g.includes(g.id)).length;
    const d = songs.filter(s => s.tier === 'd' && s.g.includes(g.id)).length;
    console.log(`  ${g.id.padEnd(8)} main ${String(m).padStart(3)}  deep ${String(d).padStart(3)}`);
    assert(m >= 3, g.id + ' main pool too small');
  });
});
ok('no song uses an unknown genre', () => {
  const known = new Set(window.ECHO_GENRES.map(g => g.id));
  songs.forEach(s => s.g.forEach(g => assert(known.has(g), s.t + ' has unknown genre ' + g)));
});
ok('every alias key matches a credited artist', () => {
  const credited = new Set(); songs.forEach(s => s.a.forEach(a => credited.add(a)));
  Object.keys(window.ECHO_ARTIST_ALIASES).forEach(k => assert(credited.has(k), 'alias key not in catalog: ' + k));
});

/* ---------- answer matching ---------- */
const bl = find('Blinding Lights');
ok('song + artist, either order', () => {
  assert.deepStrictEqual(C.evaluate(bl, 'blinding lights the weeknd'), { song: true, artist: true });
  assert.deepStrictEqual(C.evaluate(bl, 'The Weeknd - Blinding Lights'), { song: true, artist: true });
});
ok('song only / artist only', () => {
  assert.deepStrictEqual(C.evaluate(bl, 'blinding lights'), { song: true, artist: false });
  assert.deepStrictEqual(C.evaluate(bl, 'weeknd'), { song: false, artist: true });
});
ok('typos and shortforms', () => {
  assert.deepStrictEqual(C.evaluate(bl, 'blinding lihgts weekend'), { song: true, artist: true });
  assert.deepStrictEqual(C.evaluate(bl, 'wknd blindng lights'), { song: true, artist: true });
});
ok('wrong answer scores nothing', () => {
  assert.deepStrictEqual(C.evaluate(bl, 'shape of you ed sheeran'), { song: false, artist: false });
  assert.deepStrictEqual(C.evaluate(bl, ''), { song: false, artist: false });
});
ok('numbers and alternates', () => {
  assert.strictEqual(C.evaluate(find('good 4 u'), 'good for you olivia').song, true);
  assert.strictEqual(C.evaluate(find('7 rings'), 'seven rings ariana').artist, true);
});
ok('accents and punctuation', () => {
  assert.deepStrictEqual(C.evaluate(find('Señorita'), 'senorita shawn mendes'), { song: true, artist: true });
  assert.deepStrictEqual(C.evaluate(find('Crazy in Love'), 'beyonce crazy in love'), { song: true, artist: true });
  assert.strictEqual(C.evaluate(find("Livin' on a Prayer"), 'livin on a prayer bon jovi').song, true);
});
ok('any credited artist counts', () => {
  const s = find('Die With a Smile');
  assert.strictEqual(C.evaluate(s, 'die with a smile bruno mars').artist, true);
  assert.strictEqual(C.evaluate(s, 'die with a smile lady gaga').artist, true);
});
ok('parentheses in the title are optional', () => {
  assert.strictEqual(C.evaluate(find('Sweet Dreams (Are Made of This)'), 'sweet dreams eurythmics').song, true);
  assert.strictEqual(C.evaluate(find('Swimming Pools (Drank)'), 'swimming pools drank kendrick').song, true);
});
ok('short names must be exact (no false positives)', () => {
  assert.strictEqual(C.evaluate(find('Halo'), 'hola').song, false);
  assert.strictEqual(C.evaluate(find('Sorry'), 'story').song, false);
});
ok('a long title can be answered with its first four words', () => {
  const s = find('Waka Waka (This Time for Africa)');
  assert.strictEqual(C.evaluate(s, 'waka waka shakira').song, true);
});
ok('same text cannot count as both song and artist', () => {
  // "Eminem" typed once should not also satisfy a song called "Eminem"
  const fake = { t: 'Drake', a: ['Drake'], _tv: ['drake'], _av: ['drake'] };
  assert.deepStrictEqual(C.evaluate(fake, 'drake'), { song: true, artist: false });
  assert.deepStrictEqual(C.evaluate(fake, 'drake drake'), { song: true, artist: true });
});

/* ---------- suggestions ---------- */
const index = C.buildIndex(songs);
ok('suggests a song from a prefix', () => {
  const r = C.suggest('blinding li', index);
  assert(r && r.items[0].label === 'Blinding Lights', JSON.stringify(r && r.items.map(i => i.label)));
  assert.strictEqual(r.replace, 2);
});
ok('suggests an artist from a shortform', () => {
  const r = C.suggest('kdot', index);
  assert(r && r.items[0].label === 'Kendrick Lamar');
  const r2 = C.suggest('bruno', index);
  assert(r2 && r2.items.some(i => i.label === 'Bruno Mars'));
});
ok('suggests after a song has been typed (last words only)', () => {
  const r = C.suggest('blinding lights weekn', index);
  assert(r && r.items[0].label === 'The Weeknd' && r.replace === 1);
  const amb = C.suggest('wee', index);
  assert(amb && amb.items.some(i => i.label === 'The Weeknd'), 'ambiguous fragment still lists the Weeknd');
});
ok('autocorrects a typo in the fragment', () => {
  const r = C.suggest('weekn', index);
  assert(r && r.items[0].label === 'The Weeknd');
  const r2 = C.suggest('eminen', index);
  assert(r2 && r2.items.some(i => i.label === 'Eminem'), 'typo should still find Eminem');
});
ok('song suggestions never show or contain an artist name', () => {
  const rows = index.filter(e => e.type === 'song');
  assert(rows.length > 300, 'song rows: ' + rows.length);
  rows.forEach(e => assert.strictEqual(e.sub, 'Song', e.label + ' shows ' + e.sub));
  songs.forEach(s => {
    const label = index.find(e => e.type === 'song' && e.keys.includes(C.normTitle(s.t))).label;
    s.a.forEach(a => assert(!C.base(label).includes(C.base(a)) || C.base(a).length < 3 || C.base(s.t.replace(/\([^)]*\)/g, '')).includes(C.base(a)), label + ' leaks ' + a));
  });
  const cold = index.find(e => e.type === 'song' && e.keys.includes('cold heart'));
  assert.strictEqual(cold.label, 'Cold Heart');
  const r = C.suggest('cold he', index);
  assert(r && r.items[0].label === 'Cold Heart' && r.items[0].sub === 'Song');
});
ok('songs with the same title collapse into a single suggestion', () => {
  const titles = index.filter(e => e.type === 'song').map(e => C.normTitle(e.label));
  assert.strictEqual(new Set(titles).size, titles.length, 'duplicate song rows');
});
ok('picking a suggestion still scores against the real song', () => {
  const s = find('Cold Heart (PNAU Remix)');
  assert.strictEqual(C.evaluate(s, 'Cold Heart').song, true);
  assert.strictEqual(C.evaluate(s, 'Cold Heart Dua Lipa').artist, true);
});
ok('no suggestions after a trailing space or for one letter', () => {
  assert.strictEqual(C.suggest('blinding lights ', index), null);
  assert.strictEqual(C.suggest('b', index), null);
});

/* ---------- deck building ---------- */
ok('deck: genre filter and top-up', () => {
  const d = C.makeDeck(songs, 'country', []);
  assert(d.main.slice(0, 5).every(s => s.g.includes('country')));
  const d2 = C.makeDeck(songs, 'all', []);
  assert(d2.main.length >= 100 && d2.deep.length >= 50 && !d2.mixed);
});
ok('deck: recent songs are avoided when there is enough choice', () => {
  const first = C.makeDeck(songs, 'all', []).main.slice(0, 20).map(s => s.id);
  const d = C.makeDeck(songs, 'all', first);
  assert(d.main.slice(0, 20).every(s => !first.includes(s.id)));
});

console.log(`${passed} checks passed`);
