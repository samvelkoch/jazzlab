// The sample sets (C3: organ, guitar, vibes, the band's kit; and the older bass, clarinet, sax): every map.json is valid
// and its files exist, every drum kind the band plays has a kit entry, every comp / pad voice of content/jam.json has a
// set, every set credits a CC0 source; the speakers backend loads only what a style needs and plays the kit for the band.
// Run: node --test tests/samples.test.mjs
import { test } from 'node:test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveStyle, fillHits, voiceFor } from '../app/js/music/jam.js';
import { drumTurn } from '../app/js/music/session.js';
import { createBandOut } from '../app/js/music/bandout.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLES = join(root, 'app/samples');
const jam = JSON.parse(readFileSync(join(root, 'content/jam.json'), 'utf8'));
const patterns = {};
readdirSync(join(root, 'content/patterns')).forEach((f) => { const p = JSON.parse(readFileSync(join(root, 'content/patterns', f), 'utf8')); patterns[p.id] = p; });
const styles = jam.styles.map((s) => resolveStyle(s, patterns, jam.grooves));
const PITCHED = ['bass', 'clarinet', 'sax', 'organ', 'guitar', 'vibes'];
const NEW = ['organ', 'guitar', 'vibes', 'kit'];
const readMap = (set) => JSON.parse(readFileSync(join(SAMPLES, set, 'map.json'), 'utf8'));

test('pitched maps: files exist, numeric tune / vol, MIDI numbers ascending as written', () => {
  PITCHED.forEach((set) => {
    const text = readFileSync(join(SAMPLES, set, 'map.json'), 'utf8');
    const keys = readMap(set).keys;
    assert.ok(keys && Object.keys(keys).length >= 7, set);
    const written = [...text.matchAll(/^\s*"(\d+)"\s*:/gm)].map((m) => Number(m[1])); // the order in the file itself
    assert.deepEqual(written, [...written].sort((a, b) => a - b), `${set}: ascending`);
    assert.equal(new Set(written).size, written.length, `${set}: no key twice`);
    Object.entries(keys).forEach(([k, v]) => {
      assert.ok(Number.isInteger(Number(k)) && Number(k) >= 21 && Number(k) <= 108, `${set} ${k}`);
      assert.ok(Number.isFinite(v.tune) && Math.abs(v.tune) <= 50, `${set} ${k} tune`);
      assert.ok(Number.isFinite(v.vol) && Math.abs(v.vol) <= 24, `${set} ${k} vol`);
      assert.ok(existsSync(join(SAMPLES, set, k + '.mp3')), `${set}/${k}.mp3`);
    });
  });
});

test('the new pitched sets cover what the comp and the pad play (48..59) within two semitones', () => {
  ['organ', 'guitar', 'vibes'].forEach((set) => {
    const ks = Object.keys(readMap(set).keys).map(Number);
    for (let m = 48; m <= 59; m++) {
      const near = Math.min(...ks.map((k) => Math.abs(k - m)));
      assert.ok(near <= 2 || (set === 'vibes' && m < 53), `${set} ${m}: nearest key ${near} away`); // vibes: the bars start at F3
    }
  });
});

// every kind the band hands to out.drum: the grooves, the fills, the drummer's turns
function bandKinds() {
  const kinds = new Set();
  Object.values(jam.grooves).forEach((g) => g.hits.forEach((b) => Object.keys(b).forEach((k) => kinds.add(k))));
  styles.forEach((s) => {
    for (let slot = 0; slot < 8; slot++) fillHits(s, slot).forEach((x) => kinds.add(x.kind));
    for (let i = 0; i < 5; i++) drumTurn(s, 4, () => (i + 0.5) / 5).forEach((b) => b.hits.forEach((x) => kinds.add(x.kind)));
  });
  return kinds;
}

test('kit map: every drum kind the band plays has a sample, layers well formed, files exist', () => {
  const { kinds } = readMap('kit');
  const used = bandKinds();
  ['ride', 'hat', 'kick', 'rim', 'cross', 'shaker', 'snare', 'brush', 'tap', 'clap', 'tom', 'surdo'].forEach((k) => used.add(k));
  used.add('hat16'); // a hat on a grid-16 groove
  used.forEach((k) => assert.ok(kinds[k] && kinds[k].length, `kit: ${k}`));
  Object.entries(kinds).forEach(([k, layers]) => {
    assert.ok(layers.length >= 1 && layers.length <= 2, k);
    layers.forEach((l, i) => {
      assert.ok(existsSync(join(SAMPLES, 'kit', l.file + '.mp3')), `kit/${l.file}.mp3`);
      assert.ok(Number.isFinite(l.vol) && l.vol <= 6 && l.vol >= -40, `${k} vol`);
      if (i < layers.length - 1) assert.ok(l.below > 0 && l.below < 1, `${k}: below`);
      else assert.equal(l.below, undefined, `${k}: the last layer takes the rest`);
    });
  });
});

test('every compVoice / padVoice of jam.json has a sample set and a voice in audio.js', () => {
  const src = readFileSync(join(root, 'app/js/music/audio.js'), 'utf8');
  const named = new Set(jam.styles.flatMap((s) => [s.compVoice, s.padVoice]).filter((v) => v && v !== 'piano'));
  assert.deepEqual([...named].sort(), ['guitar', 'organ', 'vibes']);
  named.forEach((v) => {
    assert.ok(existsSync(join(SAMPLES, v, 'map.json')), v);
    assert.match(src, new RegExp(`\\b${v}: \\{ dir: '${v}'`), `VOICES.${v}`);
  });
});

test('CREDITS.md in every set, naming CC0', () => {
  [...PITCHED, 'kit'].forEach((set) => {
    const p = join(SAMPLES, set, 'CREDITS.md');
    assert.ok(existsSync(p), set);
    if (NEW.includes(set)) assert.match(readFileSync(p, 'utf8'), /CC0 1\.0/, set);
  });
});

// ---------- the speakers backend: what it loads, the kit for the band ----------
function fakeAudio({ kit = true } = {}) {
  const log = [];
  const audio = { now: () => 10, voiceReady: () => false };
  ['bassNote', 'pianoNote', 'saxNote', 'clarinetNote', 'voiceNote', 'drum', 'preloadVoice', 'preloadKit'].forEach((f) => { audio[f] = (...a) => log.push([f, ...a]); });
  audio.kitDrum = (...a) => { log.push(['kitDrum', ...a]); return kit; };
  return { log, audio };
}
const midi = (canPlay) => ({ state: () => ({ canPlay }), sendNote: () => canPlay, sendCC() {}, sendProgram() {}, silence() {}, bandLock() {} });
const byId = (id) => styles.find((s) => s.id === id);
const loads = (log) => log.filter((x) => x[0] === 'preloadVoice' || x[0] === 'preloadKit').map((x) => x.slice(0, 2).join(' '));

test('speakers start(): only the style\'s voices and the kit are fetched', () => {
  const run = (id) => { const f = fakeAudio(); createBandOut({ band: {}, setup: { style: byId(id), partner: null }, audio: f.audio, midi: midi(false), voiceFor }).start(); return loads(f.log).sort(); };
  assert.deepEqual(run('gospel'), ['preloadKit', 'preloadVoice organ']);
  assert.deepEqual(run('slow-bossa'), ['preloadKit', 'preloadVoice guitar', 'preloadVoice vibes']);
  assert.deepEqual(run('bossa'), ['preloadKit', 'preloadVoice guitar']);
  assert.deepEqual(run('slow-blues'), ['preloadKit', 'preloadVoice organ']); // piano comp, organ pad
  assert.deepEqual(run('swing'), ['preloadKit']);
  assert.deepEqual(run('ballad'), ['preloadKit']);
  // the piano takes every part: nothing to fetch; drums back on the speakers: the kit only
  const f = fakeAudio();
  createBandOut({ band: { out: 'piano' }, setup: { style: byId('gospel'), partner: null }, audio: f.audio, midi: midi(true), voiceFor, perfNow: () => 0 }).start();
  assert.deepEqual(loads(f.log), []);
  const g = fakeAudio();
  createBandOut({ band: { out: 'piano', outOff: ['drums'] }, setup: { style: byId('gospel'), partner: null }, audio: g.audio, midi: midi(true), voiceFor, perfNow: () => 0 }).start();
  assert.deepEqual(loads(g.log), ['preloadKit']);
});

test('speakers drum: the kit when it has the kind (a grid-16 hat = hat16), else the synthesised drum', () => {
  const f = fakeAudio();
  const out = createBandOut({ band: {}, setup: { style: byId('funk-blues'), partner: null }, audio: f.audio, midi: midi(false), voiceFor });
  out.drum('hat', 11, 0.5); out.drum('kick', 11.5, 0.8);
  const fg = byId('funk-blues').drumGain;
  assert.deepEqual(f.log.map((x) => x.slice(0, 4)), [['kitDrum', 'hat16', 11, 0.5], ['kitDrum', 'kick', 11.5, 0.8]]);
  assert.ok(Math.abs(f.log[0][4] - Math.min(1, 0.5 / fg)) < 1e-9, 'the layer velocity: unscaled by drumGain (volume 1)');
  // volume 0.45, drumGain 0.9: a groove hit of 0.8 arrives as 0.324 and picks its layer as 0.8
  const s = fakeAudio(), sw = byId('swing');
  const so = createBandOut({ band: {}, setup: { style: sw, partner: null }, audio: s.audio, midi: midi(false), voiceFor, vg: 0.45 });
  so.drum('hat', 11, 0.8 * 0.45 * sw.drumGain);
  assert.equal(s.log[0][1], 'hat'); assert.ok(Math.abs(s.log[0][4] - 0.8) < 1e-9);
  so.setVol(0.9); so.drum('ride', 12, 0.8 * 0.9 * sw.drumGain);
  assert.ok(Math.abs(s.log[1][4] - 0.8) < 1e-9, 'setVol follows');
  const n = fakeAudio({ kit: false }); // not loaded yet
  createBandOut({ band: {}, setup: { style: byId('swing'), partner: null }, audio: n.audio, midi: midi(false), voiceFor }).drum('ride', 11, 0.7);
  assert.deepEqual(n.log.map((x) => x.slice(0, 4)), [['kitDrum', 'ride', 11, 0.7], ['drum', 'ride', 11, 0.7]]);
});

test('the exercises\' beat and the count-in keep the synthesised drums (they never call the kit)', () => {
  const beat = readFileSync(join(root, 'app/js/music/beat.js'), 'utf8');
  assert.ok(!/kitDrum|preloadKit/.test(beat));
  ['app/js/screens/jam.js', 'app/js/screens/session.js'].forEach((p) => assert.ok(!/kitDrum/.test(readFileSync(join(root, p), 'utf8')), p));
});
