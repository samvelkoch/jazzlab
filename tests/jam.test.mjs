// Accompaniment mode: the band generator, end keys, next change, content/jam.json. Run: node tests/jam.test.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveStyle, makeChorus, fillHits, endKeys, nextChange, shellDegs, defaultStyle, packOf, seedBand, BASS_LO, BASS_HI, slotTick, slotFrac, TICKS, bandEvents, voiceFor, COMP_VOICES } from '../app/js/music/jam.js';
import { grooveBar, grooveErrors, BASIC_GROOVES, basicGroove } from '../app/js/music/drums.js';
import { parseChord, chordAt } from '../app/js/music/forms.js';
import { paletteAt } from '../app/js/music/solo.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const sorted = (s) => [...s].sort((a, b) => a - b);
const pcm = (m) => ((m % 12) + 12) % 12;
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- content ----------
const jam = read('content/jam.json');
assert.equal(jam.$format, 'jazzlab-jam/2');
const formFiles = readdirSync(join(root, 'content/forms')).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));
assert.deepEqual(jam.forms.slice().sort(), formFiles.slice().sort(), 'jam.forms = the files in content/forms');
assert.equal(new Set(jam.forms).size, jam.forms.length);
Object.keys(jam.simple).forEach((id) => assert.ok(jam.forms.includes(id), `simple palette for an unknown form ${id}`));
// the simple palettes are the solos' palettes
assert.deepEqual(jam.simple['blues-c'].palette, read('content/solos/blues-scale.json').palette);
assert.deepEqual(jam.simple['blue-bossa'].palette, read('content/solos/bossa-minor.json').palette);
assert.deepEqual(jam.simple['std-f'].palette, read('content/solos/std-key.json').palette);
const patterns = {};
readdirSync(join(root, 'content/patterns')).forEach((f) => { const p = read(`content/patterns/${f}`); patterns[p.id] = p; });
// ---------- drum grooves (jam.grooves, music/drums.js) ----------
const KINDS = ['ride', 'hat', 'kick', 'rim', 'shaker', 'snare', 'brush', 'tap', 'clap', 'tom', 'cross', 'surdo'];
Object.entries(jam.grooves).forEach(([id, gr]) => assert.deepEqual(grooveErrors(gr, KINDS), [], `groove ${id}`));
// the three hard-coded grooves of before (the old music/drums.js groove(), every slot of 2 bars: 'kind:velocity', sorted)
const OLD = {
  swing: [['kick:0.25 ride:0.75', '', 'hat:0.9 kick:0.25 ride:0.9', 'ride:0.55', 'kick:0.25 ride:0.75', '', 'hat:0.9 kick:0.25 ride:0.9', 'ride:0.55'],
    ['kick:0.25 ride:0.75', '', 'hat:0.9 kick:0.25 ride:0.9', 'ride:0.55', 'kick:0.25 ride:0.75', '', 'hat:0.9 kick:0.25 ride:0.9', 'ride:0.55']],
  straight: [['kick:0.6 ride:0.8', 'ride:0.5', 'hat:0.9 ride:0.8', 'ride:0.5', 'kick:0.45 ride:0.8', 'ride:0.5', 'hat:0.9 ride:0.8', 'ride:0.5'],
    ['kick:0.6 ride:0.8', 'ride:0.5', 'hat:0.9 ride:0.8', 'ride:0.5', 'kick:0.45 ride:0.8', 'ride:0.5', 'hat:0.9 ride:0.8', 'ride:0.5']],
  bossa: [['kick:0.5 rim:0.6 shaker:0.55', 'shaker:0.4', 'shaker:0.55', 'kick:0.35 rim:0.6 shaker:0.4', 'kick:0.5 shaker:0.55', 'shaker:0.4', 'rim:0.6 shaker:0.55', 'kick:0.35 shaker:0.4'],
    ['kick:0.5 shaker:0.55', 'shaker:0.4', 'rim:0.6 shaker:0.55', 'kick:0.35 shaker:0.4', 'kick:0.5 shaker:0.55', 'rim:0.6 shaker:0.4', 'shaker:0.55', 'kick:0.35 shaker:0.4']]
};
// both copies: jam.json's (the band) and BASIC_GROOVES (the exercise screens' beat, music/beat.js)
[['jam.json', jam.grooves], ['BASIC_GROOVES', BASIC_GROOVES]].forEach(([src, gs]) => Object.entries(OLD).forEach(([id, want]) => {
  assert.equal(gs[id].grid, 8, id);
  [0, 1].forEach((bar) => {
    const hits = grooveBar(gs[id], bar);
    const got = Array.from({ length: 8 }, (_, slot) => hits.filter((x) => x.t === slot).map((x) => `${x.kind}:${x.v}`).sort().join(' '));
    assert.deepEqual(got, want[bar], `${src} ${id} bar ${bar}: the old groove`);
  });
  // and on through the run: bar parity picks bar A / B
  assert.deepEqual(grooveBar(gs[id], 7), grooveBar(gs[id], 1));
  assert.deepEqual(grooveBar(gs[id], -2), grooveBar(gs[id], 0));
}));
Object.values(BASIC_GROOVES).forEach((gr) => assert.deepEqual(grooveErrors(gr, KINDS), []));
// the old call's choice of groove: style 'bossa' wins over swing, else swing / straight
assert.equal(basicGroove({ swing: true, style: 'bossa' }), BASIC_GROOVES.bossa);
assert.equal(basicGroove({ swing: true, style: 'swing' }), BASIC_GROOVES.swing);
assert.equal(basicGroove({ swing: false }), BASIC_GROOVES.straight);

// ---------- time inside a bar: each layer on its own grid ----------
assert.equal(TICKS, 48);
assert.equal(slotFrac(3, 12), 1 / 4); // a grid-12 event at t=3 sounds at 1/4 of the bar
assert.equal(slotFrac(6, 16), 3 / 8); // a grid-16 event at t=6 at 3/8
assert.equal(slotFrac(4, 8), 1 / 2);
assert.equal(slotFrac(1, 8), 1 / 8); // straight eighths
assert.equal(slotFrac(1, 8, true), 1 / 6); // a swung off-beat: the last triplet of beat 1 (the band's old 2/3 of a beat)
assert.equal(slotFrac(7, 8, true), slotFrac(11, 12)); // the swung «and» of 4 = the last triplet eighth
assert.equal(slotFrac(1, 12, true), 1 / 12); // swing applies to grid 8 only
assert.equal(slotFrac(5, 16, true), 5 / 16);
for (const g of [8, 12, 16]) for (let t = 0; t < g; t++) for (const sw of [false, true]) {
  const k = slotTick(t, g, sw);
  assert.ok(Number.isInteger(k) && k >= 0 && k < TICKS, `tick of ${t}/${g}`);
}

// ---------- styles ----------
const styles = jam.styles.map((s) => resolveStyle(s, patterns, jam.grooves));
assert.deepEqual(styles.map((s) => s.id), ['slow-blues', 'shuffle', 'boogie', 'nola', 'gospel', 'funk-blues', 'two-feel', 'swing', 'fast-swing', 'ballad', 'organ-trio', 'bossa', 'slow-bossa', 'samba']);
styles.forEach((s) => {
  assert.ok(s.title.ru && s.title.en && s.tempo > 0 && jam.grooves[s.drums] && s.groove === jam.grooves[s.drums], s.id);
  assert.ok(s.walk || s.bass.length >= 3, `${s.id}: 3+ bass cells`);
  assert.ok(s.comp.length >= 3 && s.comp.length <= 4, `${s.id}: 3-4 comp cells`);
  assert.ok(s.pad.length === 0 || (s.pad.length >= 2 && s.pad.length <= 4), `${s.id}: pad cells`);
  [...s.bass, ...s.comp, ...s.pad].forEach((c) => assert.ok([1, 2, 3].includes(c.level), `${s.id}/${c.id}: level`));
  ['bass', 'comp', 'pad'].forEach((part) => s[part].forEach((c) => c.events.forEach((e) => {
    const g = s.grids[part];
    assert.ok(Number.isInteger(e.t) && e.t >= 0 && e.t < g && e.d >= 1 && e.t + e.d <= g, `${s.id}/${part}/${c.id}: t ${e.t} d ${e.d} on grid ${g}`);
  })));
  s.bass.forEach((c) => {
    assert.ok(c.events.some((e) => e.t === 0 && e.deg === 0), `${s.id}/${c.id}: root on 1`);
    assert.ok(c.events.every((e) => !Array.isArray(e.deg)), `${s.id}/${c.id}: single degrees`);
  });
  if (!s.walk) assert.equal(s.bass[0].level, 1); assert.equal(s.comp[0].level, 1);
  if (s.pad.length) assert.equal(s.pad[0].level, 1);
  if (s.walk) assert.equal(s.grids.bass, 8, `${s.id}: the walking bass stays on grid 8`);
  [s.compVoice, s.padVoice].forEach((v) => assert.ok(v == null || COMP_VOICES.includes(v), `${s.id}: voice ${v}`));
});
// the new styles' grids and voices, as the spec asks
const byId = Object.fromEntries(styles.map((s) => [s.id, s]));
assert.equal(byId['slow-blues'].grids.drums, 12); assert.equal(byId.gospel.grids.drums, 12);
assert.equal(byId.nola.grids.drums, 16); assert.equal(byId['funk-blues'].grids.drums, 16); assert.equal(byId.samba.grids.drums, 16);
assert.equal(byId.bossa.compVoice, 'guitar'); assert.equal(byId['slow-bossa'].padVoice, 'vibes'); assert.equal(byId['organ-trio'].compVoice, 'organ');
assert.equal(byId['fast-swing'].pad.length, 0); assert.ok(byId['fast-swing'].tempo >= 160);
assert.ok(byId['slow-bossa'].drumGain < byId.bossa.drumGain);
// a missing groove, a pattern on a non-eighth bass, a bad grid
assert.throws(() => resolveStyle({ id: 'x', drums: 'nope', bass: [], comp: [] }, patterns, jam.grooves));
assert.throws(() => resolveStyle({ id: 'x', drums: 'swing', grids: { bass: 12 }, bass: [{ level: 1, pattern: 'p1' }], comp: [] }, patterns, jam.grooves));
assert.throws(() => resolveStyle({ id: 'x', drums: 'swing', grids: { comp: 6 }, bass: [], comp: [] }, patterns, jam.grooves));

// ---------- the comp / pad voice ----------
assert.equal(voiceFor('organ'), 'piano'); // not loaded (C2 has no organ samples): the piano
assert.equal(voiceFor('guitar', () => false), 'piano');
assert.equal(voiceFor('vibes', (n) => n === 'vibes'), 'vibes');
assert.equal(voiceFor('piano', () => true), 'piano');
assert.equal(voiceFor(undefined, () => true), 'piano');
assert.equal(voiceFor('kazoo', () => true), 'piano');
// a pattern cell takes the pattern's single-degree events
assert.deepEqual(styles.find((s) => s.id === 'bossa').bass[0].events, [{ t: 0, d: 3, deg: 0 }, { t: 3, d: 5, deg: 7 }]);
assert.throws(() => resolveStyle({ id: 'x', bass: [{ level: 1, pattern: 'nope' }], comp: [] }, patterns));

// ---------- the generator: every style over every form ----------
const forms = Object.fromEntries(jam.forms.map((id) => [id, read(`content/forms/${id}.json`)]));
let maxLeap = 0, checked = 0;
for (const style of styles) {
  for (const id of jam.forms) {
    const bars = forms[id].bars, NB = bars.length;
    for (const variety of ['low', 'high']) {
      const rng = mulberry32(id.length * 977 + style.id.length * 31 + (variety === 'high' ? 7 : 0));
      let prev = null, lastWalk = null;
      for (let c = 0; c < 3; c++) {
        const ch = makeChorus(style, bars, { chorus: c, variety, rng, prev });
        prev = ch.prev;
        const tag = `${style.id} / ${id} / ${variety} / chorus ${c}`;
        assert.equal(ch.bars.length, NB, tag);
        const B = variety === 'high' ? 2 : 4;
        ch.bars.forEach((b, k) => {
          const at = `${tag} / bar ${k + 1}`;
          const two = bars[k].trim().split(/\s+/).length > 1;
          b.notes.forEach((n) => {
            assert.equal(n.grid, style.grids[n.part], `${at}: ${n.part} on its grid`);
            assert.ok(Number.isInteger(n.t) && n.t >= 0 && n.t < n.grid, `${at}: t ${n.t}`);
            assert.ok(Number.isInteger(n.d) && n.d >= 1 && n.t + n.d <= n.grid, `${at}: d ${n.d} at ${n.t}`); // no ties: nothing crosses the bar line
            if (two) assert.ok(n.t >= n.grid / 2 || n.t + n.d <= n.grid / 2, `${at}: ${n.part} split at the half bar`);
            assert.equal(n.at, slotTick(n.t, n.grid, !!style.swing), `${at}: tick`);
            assert.ok(n.m >= 28 && n.m <= 72, `${at}: m ${n.m}`);
            assert.ok(n.v > 0 && n.v <= 1 && ['bass', 'comp', 'pad'].includes(n.part), at);
          });
          // a two-chord bar: comp / pad notes from the half bar on are the second chord's shell
          b.notes.filter((n) => n.part === 'pad').forEach((n) => assert.ok(n.v <= 0.2, `${at}: a quiet pad`));
          const evs = bandEvents(style, b, k);
          evs.forEach((e) => assert.ok(Number.isInteger(e.at) && e.at >= 0 && e.at < TICKS && (e.part !== 'drums' || KINDS.includes(e.kind)), `${at}: event at ${e.at}`));
          assert.equal(evs.filter((e) => e.part !== 'drums').length, b.notes.length, at);
          const r0 = parseChord(chordAt(bars[k], 0)).pc;
          assert.ok(b.notes.some((n) => n.part === 'bass' && n.t === 0 && pcm(n.m) === r0), `${at}: bass root on 1`);
          if (k % B) { assert.equal(b.bassCell, ch.bars[k - 1].bassCell, `${at}: bass cell inside a block`); assert.equal(b.compCell, ch.bars[k - 1].compCell, `${at}: comp cell inside a block`); }
          if (variety === 'low') { assert.equal(b.compCell, 0, at); assert.equal(b.bassCell, style.walk ? 'walk' : 0, at); assert.equal(b.padCell, style.pad.length ? 0 : null, at); }
          if (k === NB - 1) assert.equal(b.fill, true, at);
          else if (variety === 'low') assert.equal(b.fill, false, at);
          b.notes.filter((n) => n.part === 'comp' || n.part === 'pad').forEach((n) => assert.ok(n.m >= 48 && n.m <= 59, `${at}: ${n.part} in C3..B3`));
        });
        if (variety === 'high') {
          const maxLevel = Math.min(3, 1 + c);
          ch.bars.forEach((b) => { assert.ok((style.comp[b.compCell].level || 1) <= maxLevel); if (!style.walk) assert.ok((style.bass[b.bassCell].level || 1) <= maxLevel); if (style.pad.length) assert.ok((style.pad[b.padCell].level || 1) <= maxLevel); });
        }
        if (style.walk) {
          ch.bars.forEach((b, k) => {
            const at = `${tag} / bar ${k + 1}`;
            const bass = b.notes.filter((n) => n.part === 'bass');
            assert.deepEqual(bass.map((n) => n.t), [0, 2, 4, 6], `${at}: four quarters`);
            bass.forEach((n) => assert.ok(n.m >= BASS_LO && n.m <= BASS_HI, `${at}: walk in ${BASS_LO}..${BASS_HI}: ${n.m}`));
            const two = bars[k].trim().split(/\s+/).length > 1;
            if (two) assert.equal(pcm(bass[2].m), parseChord(chordAt(bars[k], 4)).pc, `${at}: second root on beat 3`);
            const seq = lastWalk ? [lastWalk[3], ...bass.map((n) => n.m)] : bass.map((n) => n.m);
            for (let i = 1; i < seq.length; i++) {
              const leap = Math.abs(seq[i] - seq[i - 1]);
              maxLeap = Math.max(maxLeap, leap);
              assert.ok(leap <= 7, `${at}: leap ${leap} (${seq.join(' ')})`);
            }
            if (lastWalk) assert.ok(Math.abs(bass[0].m - lastWalk[3]) <= 2, `${at}: approach into the bar (${lastWalk[3]} → ${bass[0].m})`);
            lastWalk = bass.map((n) => n.m);
          });
        }
        checked++;
      }
    }
  }
}
assert.equal(checked, styles.length * jam.forms.length * 2 * 3);
console.log(`  walking bass: max leap ${maxLeap} semitones over ${jam.forms.length} forms`);

// the same seed gives the same band
const sw = styles.find((s) => s.id === 'swing');
assert.deepEqual(makeChorus(sw, forms['std-f'].bars, { variety: 'high', rng: mulberry32(5) }), makeChorus(sw, forms['std-f'].bars, { variety: 'high', rng: mulberry32(5) }));
// high variety does change cells somewhere over a long form
const many = makeChorus(styles[0], forms['std-f'].bars, { chorus: 2, variety: 'high', rng: mulberry32(9) });
assert.ok(new Set(many.bars.map((b) => b.compCell)).size > 1);
// two-chord bars: a bass note held over beat 3 is cut there and the second root sounds on beat 3
const bal = styles.find((s) => s.id === 'ballad');
const tb = makeChorus(bal, ['Gm7 C7'], { rng: mulberry32(1) }).bars[0].notes.filter((n) => n.part === 'bass');
assert.deepEqual(tb.map((n) => [n.t, n.d, n.m]), [[0, 4, 43], [4, 4, 36]]);
// the same on grid 12 and 16: the half bar is slot 6 / 8; the second chord's root sounds there
const g12 = resolveStyle({ id: 'g12', drums: 'swing', grids: { bass: 12, comp: 12, pad: 12 }, bass: [{ level: 1, events: [{ t: 0, d: 9, deg: 0 }, { t: 9, d: 3, deg: 7 }] }],
  comp: [{ level: 1, events: [{ t: 5, d: 4 }] }], pad: [{ level: 1, events: [{ t: 0, d: 12 }] }] }, patterns, jam.grooves);
const n12 = makeChorus(g12, ['Gm7 C7'], { rng: mulberry32(1) }).bars[0].notes;
assert.deepEqual(n12.filter((n) => n.part === 'bass').map((n) => [n.t, n.d, n.m, n.at]), [[0, 6, 43, 0], [6, 3, 36, 24], [9, 3, 43, 36]]);
assert.deepEqual(n12.filter((n) => n.part === 'comp').map((n) => [n.t, n.d]), [[5, 1], [5, 1], [6, 3], [6, 3]]);
assert.deepEqual(n12.filter((n) => n.part === 'pad').map((n) => [n.t, n.d, n.at]), [[0, 6, 0], [0, 6, 0], [6, 6, 24], [6, 6, 24]]);
const g16 = resolveStyle({ id: 'g16', drums: 'samba', grids: { bass: 16 }, bass: [{ level: 1, events: [{ t: 0, d: 3, deg: 0 }, { t: 6, d: 4, deg: 7 }, { t: 14, d: 2, deg: 0 }] }], comp: [] }, patterns, jam.grooves);
const n16 = makeChorus(g16, ['F7 Bb7'], { rng: mulberry32(1) }).bars[0].notes;
assert.deepEqual(n16.map((n) => [n.t, n.d, n.at]), [[0, 3, 0], [6, 2, 18], [8, 2, 24], [14, 2, 42]]);
assert.equal(pcm(n16[2].m), 10, 'the second chord\'s root on the half bar');
// a whole bar of events on the 48 ticks: grid-12 drums at t=3 sound at tick 12 (1/4), grid-16 at t=6 at tick 18 (3/8)
const sbBar = makeChorus(byId['slow-blues'], ['C7'], { rng: mulberry32(1) }).bars[0];
const sbEv = bandEvents(byId['slow-blues'], sbBar, 0);
assert.ok(sbEv.some((e) => e.part === 'drums' && e.kind === 'snare' && e.at === 12));
assert.ok(bandEvents(byId.nola, null, 0).some((e) => e.kind === 'snare' && e.at === 18));
assert.equal(bandEvents(byId.swing, null, 0).filter((e) => e.kind === 'ride' && e.at === 20).length, 1, 'the swung ride skip note on tick 20');
assert.deepEqual(bandEvents(byId.bossa, { notes: [], fill: true }, 0, { groove: false }).map((e) => [e.at, e.kind]), [[30, 'rim'], [36, 'rim'], [42, 'rim']]);
assert.deepEqual(bandEvents(byId.bossa, { notes: [], fill: true }, 0, { groove: false, fill: false }), []);
// the shell: 3rd + 7th, a 6th chord takes its 6th, a triad the major 7th (fitDeg)
assert.deepEqual(shellDegs(parseChord('C7')), [4, 10]);
assert.deepEqual(shellDegs(parseChord('Cm7')), [3, 10]);
assert.deepEqual(shellDegs(parseChord('F6')), [4, 9]);
assert.deepEqual(shellDegs(parseChord('Gm6')), [3, 9]);
assert.deepEqual(shellDegs(parseChord('F')), [4, 11]);

// ---------- fills ----------
const sb = styles[0], bo = styles.find((s) => s.id === 'bossa');
assert.deepEqual(fillHits(byId.samba, 6), [{ kind: 'rim', v: 0.7 }]); // a latin groove fills with rim clicks
assert.deepEqual(fillHits(byId.nola, 5).map((x) => x.kind), ['kick', 'hat']);
for (let s = 0; s < 4; s++) { assert.deepEqual(fillHits(sb, s), []); assert.deepEqual(fillHits(bo, s), []); }
assert.deepEqual(fillHits(sb, 5).map((x) => x.kind), ['kick', 'hat']);
assert.deepEqual(fillHits(sb, 6), []);
assert.deepEqual([4, 5, 6, 7].map((s) => fillHits(bo, s).length), [0, 1, 1, 1]);

// ---------- end keys ----------
let ek = endKeys('chords', paletteAt({}, ['C7'], 0, 0));
assert.deepEqual(sorted(ek.home), [0, 4]); assert.deepEqual(sorted(ek.hang), [10]);
ek = endKeys('chords', paletteAt({}, ['F'], 0, 0));
assert.deepEqual(sorted(ek.home), [5, 9]); assert.deepEqual(sorted(ek.hang), [0]); // a triad: its fifth
ek = endKeys('chords', paletteAt({}, ['F6'], 0, 0));
assert.deepEqual(sorted(ek.hang), [0]);
ek = endKeys('chords', paletteAt({}, ['Cm7'], 0, 0));
assert.deepEqual(sorted(ek.home), [0, 3]); assert.deepEqual(sorted(ek.hang), [10]);
ek = endKeys('chords', paletteAt({}, ['Fmaj7'], 0, 0));
assert.deepEqual(sorted(ek.hang), [4]);
ek = endKeys('chords', paletteAt({}, ['C#dim7'], 0, 0));
assert.deepEqual(sorted(ek.hang), [10]); // C# + 9 = B♭
ek = endKeys('simple', paletteAt(jam.simple['blues-c'], forms['blues-c'].bars, 4, 0));
assert.deepEqual(sorted(ek.home), [0]); assert.deepEqual(sorted(ek.hang), [7, 10]); // G, B♭
ek = endKeys('simple', paletteAt(jam.simple['blue-bossa'], forms['blue-bossa'].bars, 9, 0));
assert.deepEqual(sorted(ek.home), [1]); assert.deepEqual(sorted(ek.hang), [8]); // D♭ major: A♭, no C♭
ek = endKeys('simple', paletteAt(jam.simple['std-f'], forms['std-f'].bars, 0, 0));
assert.deepEqual(sorted(ek.home), [5]); assert.deepEqual(sorted(ek.hang), [0]);

// ---------- next change ----------
const bc = forms['blues-c'].bars;
assert.deepEqual(nextChange(bc, 0, 0), { chord: 'F7', inBars: 4, bar: 4, slot: 0 });
assert.deepEqual(nextChange(bc, 4, 4), { chord: 'C7', inBars: 2, bar: 6, slot: 0 });
assert.deepEqual(nextChange(bc, 11, 0), { chord: 'C7', inBars: 1, bar: 0, slot: 0 }); // wraps around the form end
assert.deepEqual(nextChange(bc, 10, 0), { chord: 'G7', inBars: 1, bar: 11, slot: 0 });
const ta = forms['blues-c-ta'].bars;
assert.deepEqual(nextChange(ta, 10, 0), { chord: 'A7', inBars: 0, bar: 10, slot: 4 });
assert.deepEqual(nextChange(ta, 10, 4), { chord: 'Dm7', inBars: 1, bar: 11, slot: 0 });
assert.deepEqual(nextChange(ta, 11, 4), { chord: 'C7', inBars: 1, bar: 0, slot: 0 });
assert.equal(nextChange(['C7', 'C7'], 1, 0), null);

// ---------- default style ----------
assert.equal(defaultStyle(forms['blues-c']), 'slow-blues');
assert.equal(defaultStyle(forms['blue-bossa']), 'bossa');
assert.equal(defaultStyle(forms['std-f']), 'swing');

// ---------- style packs (jazzlab-jam/2) ----------
assert.ok(Array.isArray(jam.packs) && jam.packs.length > 0);
assert.deepEqual(jam.packs.map((p) => p.id), ['blues', 'swing', 'bossa']);
assert.equal(new Set(jam.packs.map((p) => p.id)).size, jam.packs.length, 'pack ids are unique');
const styleIds = jam.styles.map((s) => s.id);
jam.packs.forEach((p) => {
  assert.ok(p.title && p.title.ru && p.title.en, `${p.id}: title`);
  assert.ok(p.styles.length > 0, `${p.id}: styles`);
  p.styles.forEach((id) => assert.ok(styleIds.includes(id), `${p.id}: unknown style ${id}`));
});
styleIds.forEach((id) => assert.equal(jam.packs.filter((p) => p.styles.includes(id)).length, 1, `${id} belongs to exactly one pack`));
assert.equal(jam.packs.flatMap((p) => p.styles).length, styleIds.length, 'no style twice in a pack');
jam.styles.forEach((s) => assert.ok(s.does && s.does.ru && s.does.en && !/\n/.test(s.does.ru), `${s.id}: a one-line does`));
jam.forms.forEach((id) => {
  const d = defaultStyle(forms[id]);
  assert.ok(styleIds.includes(d) && jam.packs.some((p) => p.styles.includes(d)), `${id}: default style ${d} is in a pack`);
});
assert.equal(packOf(jam.packs, 'slow-blues').id, 'blues');
assert.equal(packOf(jam.packs, 'boogie').id, 'blues');
assert.equal(packOf(jam.packs, 'ballad').id, 'swing');
assert.deepEqual(jam.packs.map((p) => p.styles.length), [6, 5, 3]);
assert.ok(styles.every((s) => s.does.ru.length <= 140), 'a does line fits one line on the band screen');
assert.equal(packOf(jam.packs, 'bossa').id, 'bossa');
assert.equal(packOf(jam.packs, 'nope').id, 'blues'); // an unknown style: the first pack
// a form opens on its own genre's pack
assert.equal(packOf(jam.packs, defaultStyle(forms['blues-c'])).id, 'blues');
assert.equal(packOf(jam.packs, defaultStyle(forms['blue-bossa'])).id, 'bossa');
assert.equal(packOf(jam.packs, defaultStyle(forms['std-f'])).id, 'swing');

// ---------- the band's stored choices seeded from the old keys ----------
assert.deepEqual(seedBand(null, null), { bpm: {}, tab: 'solo' });
assert.deepEqual(seedBand({ style: 'boogie', form: 'blues-c', vol: 4, variety: 'high', mode: 'simple', bpm: { boogie: 100 }, open: true }, null),
  { bpm: { boogie: 100 }, tab: 'solo', form: 'blues-c', style: 'boogie', vol: 4, variety: 'high', mode: 'simple', open: true });
assert.deepEqual(seedBand(null, { form: 'std-f', style: 'ballad', vol: 2, format: 'fours', partner: 'drums', bpm: { ballad: 52 } }),
  { bpm: { ballad: 52 }, tab: 'partner', form: 'std-f', style: 'ballad', vol: 2, format: 'fours', partner: 'drums' });
assert.deepEqual(seedBand({ form: 'blues-c', style: 'slow-blues', bpm: { swing: 120 } }, { form: 'std-f', style: 'swing', vol: 5, partner: 'clarinet', bpm: { swing: 100, bossa: 90 } }),
  { bpm: { swing: 120, bossa: 90 }, tab: 'solo', form: 'blues-c', style: 'slow-blues', vol: 5, partner: 'clarinet' });

console.log('jam: all tests passed');
