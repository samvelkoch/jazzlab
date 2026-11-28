// «Минусовки»: the shipped catalog (content/backing.json) and the pure logic of the screen (app/js/backing.js).
// Run: node --test tests/backing.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCatalog, filterTracks, keysOf, paletteOf, keyLabel, speedsOffered, PACKS, FEELS, ID_RE, KEY_RE } from '../app/js/backing.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cat = JSON.parse(readFileSync(join(root, 'content/backing.json'), 'utf8'));
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const names = (pcs) => [...pcs].sort((a, b) => a - b).map((p) => NAMES[p]);

test('the shipped catalog passes validation', () => {
  assert.deepEqual(validateCatalog(cat), []);
  assert.ok(cat.tracks.length >= 60, `enough tracks (${cat.tracks.length})`);
});

test('every entry: unique 11-character id, title + channel, known pack / feel, key format', () => {
  const ids = cat.tracks.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const t of cat.tracks) {
    assert.match(t.id, ID_RE);
    assert.ok(t.title && t.title.trim() && t.channel && t.channel.trim(), `${t.id}: title and channel`);
    assert.ok(PACKS.includes(t.pack), `${t.id}: pack`);
    assert.ok(t.feel === null || FEELS.includes(t.feel), `${t.id}: feel`);
    assert.ok(t.key === null || KEY_RE.test(t.key), `${t.id}: key`);
    for (const f of ['id', 'title', 'channel', 'pack', 'feel', 'key', 'bpm', 'form']) assert.ok(f in t, `${t.id}: field ${f}`);
  }
});

test('a stated bpm is the number in the title (the catalog takes tempo only from the uploader)', () => {
  for (const t of cat.tracks) if (t.bpm !== null) assert.ok(t.title.includes(String(t.bpm)), `${t.id}: ${t.bpm} in «${t.title}»`);
});

test('no more than ~25 tracks from one channel; every pack is present', () => {
  const per = {};
  cat.tracks.forEach((t) => { per[t.channel] = (per[t.channel] || 0) + 1; });
  for (const [ch, n] of Object.entries(per)) assert.ok(n <= 25, `${ch}: ${n}`);
  for (const p of PACKS) assert.ok(cat.tracks.some((t) => t.pack === p), p);
});

test('the beginner blues keys are covered', () => {
  const blues = new Set(cat.tracks.filter((t) => t.pack === 'blues').map((t) => t.key));
  for (const k of ['C', 'F', 'G', 'A', 'E', 'Bb', 'D', 'Am', 'Cm', 'Dm']) assert.ok(blues.has(k), k);
});

test('validation catches bad entries', () => {
  const ok = { id: 'abcdefghijk', title: 'T', channel: 'C', pack: 'blues', feel: null, key: null, bpm: null, form: null };
  assert.deepEqual(validateCatalog({ format: 'jazzlab-backing/1', tracks: [ok] }), []);
  const bad = (patch) => validateCatalog({ format: 'jazzlab-backing/1', tracks: [{ ...ok, ...patch }] });
  assert.equal(bad({ id: 'short' }).length, 1);
  assert.equal(bad({ title: ' ' }).length, 1);
  assert.equal(bad({ channel: '' }).length, 1);
  assert.equal(bad({ pack: 'rock' }).length, 1);
  assert.equal(bad({ feel: 'rock' }).length, 1);
  assert.equal(bad({ key: 'H' }).length, 1);
  assert.equal(bad({ key: 'c' }).length, 1);
  assert.equal(bad({ bpm: '60' }).length, 1);
  assert.equal(bad({ form: '8-bar' }).length, 1);
  assert.equal(validateCatalog({ format: 'jazzlab-backing/1', tracks: [ok, ok] }).length, 1, 'duplicate');
  assert.ok(validateCatalog({ format: 'x', tracks: [] }).length === 1);
});

test('filters: pack, key, favourites', () => {
  const tr = [
    { id: 'a', pack: 'blues', key: 'C' }, { id: 'b', pack: 'blues', key: 'F' }, { id: 'c', pack: 'blues', key: null },
    { id: 'd', pack: 'bossa', key: 'Dm' }, { id: 'e', pack: 'swing', key: 'Bb' }, { id: 'f', pack: 'blues', key: 'Am' }
  ];
  assert.deepEqual(filterTracks(tr, { pack: 'blues' }).map((t) => t.id), ['a', 'b', 'c', 'f']);
  assert.deepEqual(filterTracks(tr, { pack: 'blues', key: 'F' }).map((t) => t.id), ['b']);
  assert.deepEqual(filterTracks(tr, { pack: 'fav', favs: ['e', 'd'] }).map((t) => t.id), ['d', 'e']);
  assert.deepEqual(filterTracks(tr, { pack: 'fav', favs: [] }), []);
  assert.deepEqual(keysOf(tr, 'blues'), ['C', 'F', 'Am'], 'majors first in beginner order, then minors; null skipped');
  assert.deepEqual(keysOf(tr, 'fav', ['d', 'e']), ['Bb', 'Dm']);
});

test('palette: the blues scale of a blues track; a minor key: its minor blues scale; else none', () => {
  const c = paletteOf({ pack: 'blues', key: 'C' });
  assert.deepEqual(names(c.pcs), ['C', 'Eb', 'F', 'F#', 'G', 'Bb']);
  assert.equal(c.root, 0);
  assert.equal(c.minor, false);
  const am = paletteOf({ pack: 'blues', key: 'Am' });
  assert.deepEqual(names(am.pcs), ['C', 'D', 'Eb', 'E', 'G', 'A']);
  assert.equal(am.root, 9);
  assert.equal(am.minor, true);
  assert.deepEqual(names(paletteOf({ pack: 'blues', key: 'Bb' }).pcs), ['C#', 'Eb', 'E', 'F', 'Ab', 'Bb']);
  assert.equal(paletteOf({ pack: 'blues', key: null }), null);
  assert.equal(paletteOf({ pack: 'swing', key: 'F' }), null);
  assert.equal(paletteOf({ pack: 'bossa', key: 'Dm' }), null);
  assert.equal(paletteOf(null), null);
});

test('every blues track with a key gets a palette', () => {
  for (const t of cat.tracks.filter((x) => x.pack === 'blues' && x.key)) assert.ok(paletteOf(t), t.id);
});

test('key labels and speeds', () => {
  assert.equal(keyLabel('Bb'), 'B♭');
  assert.equal(keyLabel('F#m'), 'F♯m');
  assert.equal(keyLabel('C'), 'C');
  assert.equal(keyLabel(null), '');
  assert.deepEqual(speedsOffered([0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]), [0.75, 1]);
  assert.deepEqual(speedsOffered([0.75, 0.8, 0.85, 0.9, 1]), [0.75, 0.85, 1]);
  assert.deepEqual(speedsOffered([1]), [1]);
  assert.deepEqual(speedsOffered(null), []);
});
