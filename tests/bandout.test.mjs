// The band's output (music/bandout.js): the channel / program plan of every style × partner, the drum map, velocities,
// routing (outOff, no output → speakers), the speakers backend unchanged, the instrument check. Run: node --test tests/bandout.test.mjs
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveStyle, voiceFor } from '../app/js/music/jam.js';
import { drumTurn } from '../app/js/music/session.js';
import { bandPlan, kitOf, drumNote, vel127, volCC, routeOf, backendOf, createBandOut, checkPlan, playCheck, CHECKS, CH, TONES, DRUM_NOTES } from '../app/js/music/bandout.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const jam = JSON.parse(readFileSync(join(root, 'content/jam.json'), 'utf8'));
const patterns = {};
readdirSync(join(root, 'content/patterns')).forEach((f) => { const p = JSON.parse(readFileSync(join(root, 'content/patterns', f), 'utf8')); patterns[p.id] = p; });
const styles = jam.styles.map((s) => resolveStyle(s, patterns, jam.grooves));
const PARTNERS = [null, 'sax', 'clarinet', 'piano', 'bass', 'drums'];
const VOICE_TONE = { piano: [121, 0, 0], organ: [0, 70, 18], guitar: [121, 0, 24], vibes: [121, 0, 11] };

test('plan: every style × partner, channels and programs (PC − 1)', () => {
  assert.equal(styles.length, 14);
  styles.forEach((s) => PARTNERS.forEach((p) => {
    const plan = bandPlan(s, p), by = Object.fromEntries(plan.map((x) => [x.part, x]));
    const prog = (x) => [x.msb, x.lsb, x.pc];
    assert.deepEqual(prog(by.bass), [121, 0, 32], s.id);
    assert.equal(by.bass.ch, 1); assert.equal(by.comp.ch, 2); assert.equal(by.drums.ch, 9);
    assert.deepEqual(prog(by.comp), VOICE_TONE[s.compVoice || 'piano'], `${s.id} comp`);
    if (s.pad.length) { assert.equal(by.pad.ch, 3); assert.deepEqual(prog(by.pad), VOICE_TONE[s.padVoice || s.compVoice || 'piano'], `${s.id} pad`); } else assert.ok(!by.pad, `${s.id} no pad`);
    const brushes = s.groove.hits.some((b) => b.brush || b.tap);
    assert.deepEqual(prog(by.drums), brushes ? [120, 0, 40] : [120, 0, 32], `${s.id} kit`);
    const want = { sax: [121, 0, 66], clarinet: [121, 0, 71], piano: [121, 0, 0], bass: [121, 0, 32] }[p];
    if (want) { assert.equal(by.partner.ch, 4); assert.deepEqual(prog(by.partner), want, `${s.id} × ${p}`); } else assert.ok(!by.partner, `${s.id} × ${p}`);
    plan.forEach((x) => { assert.notEqual(x.ch, 0, 'never the learner\'s channel'); assert.ok(x.pc >= 0 && x.pc <= 127); });
    assert.equal(new Set(plan.map((x) => x.ch)).size, plan.length, 'a channel per part');
  }));
  assert.equal(styles.find((s) => s.id === 'ballad') && kitOf(styles.find((s) => s.id === 'ballad').groove), 'brushKit');
  assert.equal(kitOf(styles.find((s) => s.id === 'swing').groove), 'jazzKit');
});

test('drum map: every kind of every groove, fill and drum turn has a note', () => {
  const kinds = new Set();
  Object.values(jam.grooves).forEach((g) => g.hits.forEach((b) => Object.keys(b).forEach((k) => { kinds.add(k); assert.ok(drumNote(k, g.grid) != null, `${k} (grid ${g.grid})`); })));
  styles.forEach((s) => drumTurn(s, 4, () => 0.3).forEach((b) => b.hits.forEach((x) => { kinds.add(x.kind); assert.ok(drumNote(x.kind, 8) != null, x.kind); })));
  ['kick', 'hat', 'rim', 'ride', 'snare', 'brush', 'tap', 'clap', 'tom', 'cross', 'surdo', 'shaker'].forEach((k) => assert.ok(drumNote(k) >= 35 && drumNote(k) <= 82, k));
  assert.equal(drumNote('brush'), 38); assert.equal(drumNote('tap'), 40); assert.equal(drumNote('ride'), 51); assert.equal(drumNote('kick'), 36);
  assert.equal(drumNote('hat', 8), 44); assert.equal(drumNote('hat', 16), DRUM_NOTES.hatGrid16);
  assert.equal(drumNote('cowbell'), null);
});

test('velocity and volume bounds', () => {
  assert.equal(vel127(0), 20); assert.equal(vel127(1), 127); assert.equal(vel127(5), 127); assert.equal(vel127(-3), 1); assert.equal(vel127(NaN), 20);
  for (let v = 0; v <= 1.0001; v += 0.01) { const x = vel127(v); assert.ok(Number.isInteger(x) && x >= 1 && x <= 127); }
  ['bass', 'comp', 'pad', 'partner', 'drums'].forEach((p) => [0, 0.25, 1, 3].forEach((vg) => { const x = volCC(p, vg); assert.ok(Number.isInteger(x) && x >= 0 && x <= 127); }));
  assert.ok(volCC('bass', 1) > volCC('bass', 0.25));
  assert.equal(volCC('partner', 0.25), volCC('partner', 1), 'the partner does not follow the band volume');
});

// ---------- the backends with a fake audio and a fake MIDI output ----------
function fakes(canPlay) {
  const log = { audio: [], midi: [] };
  const audio = { now: () => 10, voiceReady: () => false };
  ['bassNote', 'pianoNote', 'saxNote', 'clarinetNote'].forEach((f) => { audio[f] = (...a) => log.audio.push([f, ...a]); });
  audio.voiceNote = (...a) => log.audio.push(['voiceNote', ...a]);
  audio.drum = (...a) => log.audio.push(['drum', ...a]);
  const midi = {
    state: () => ({ canPlay }),
    sendNote: (...a) => { log.midi.push(['note', ...a]); return canPlay; },
    sendCC: (...a) => log.midi.push(['cc', ...a]),
    sendProgram: (...a) => log.midi.push(['pc', ...a]),
    silence: () => log.midi.push(['silence']),
    bandLock: (on) => log.midi.push(['lock', on])
  };
  return { log, audio, midi };
}
const swing = styles.find((s) => s.id === 'swing');
const play = (out) => { out.note('bass', 36, 11, 0.5, 0.3); out.note('comp', 60, 11, 0.5, 0.2); out.note('partner', 70, 11, 0.5, 0.6); out.drum('ride', 11, 0.5); };

test('no output: the speakers, whatever the setting', () => {
  assert.equal(backendOf('piano', false), 'speakers'); assert.equal(backendOf('piano', true), 'piano'); assert.equal(backendOf(undefined, true), 'speakers');
  const { log, audio, midi } = fakes(false);
  const out = createBandOut({ band: { out: 'piano' }, setup: { style: swing, partner: 'sax', pianoSnd: false }, audio, midi, voiceFor, perfNow: () => 1000 });
  assert.equal(out.kind, 'speakers');
  out.start(); play(out); out.stop();
  assert.deepEqual(log.midi, []);
  assert.deepEqual(log.audio.map((x) => x[0]), ['bassNote', 'pianoNote', 'saxNote', 'drum']);
});

test('speakers: the old calls, the piano voice to channel 1 when pianoSnd (as play1 did)', () => {
  const { log, audio, midi } = fakes(true);
  const out = createBandOut({ band: { out: 'speakers' }, setup: { style: swing, partner: 'piano', pianoSnd: true }, audio, midi, voiceFor, perfNow: () => 1000 });
  out.start(); play(out); out.stop();
  // comp and the piano partner to MIDI channel 0 with the old velocity curve; bass and drums on Web Audio
  assert.deepEqual(log.midi[0], ['note', 60, 25 + 130 * 0.2, 2000, 2500]);
  assert.deepEqual(log.midi[1], ['note', 70, 25 + 130 * 0.6, 2000, 2500]);
  assert.deepEqual(log.midi[2], ['silence']);
  assert.deepEqual(log.audio.map((x) => x[0]), ['bassNote', 'drum']);
});

test('piano: programs once, notes on channels 1 / 2 / 4 / 9, nothing to the speakers; outOff routes a part back', () => {
  const { log, audio, midi } = fakes(true);
  const out = createBandOut({ band: { out: 'piano' }, setup: { style: swing, partner: 'sax', pianoSnd: true }, audio, midi, voiceFor, vg: 0.5, perfNow: () => 1000 });
  assert.equal(out.kind, 'piano');
  out.start(); play(out); out.stop();
  const pcs = log.midi.filter((x) => x[0] === 'pc');
  assert.deepEqual(pcs.map((x) => x[1]).sort((a, b) => a - b), [1, 2, 4, 9]);
  assert.deepEqual(pcs.find((x) => x[1] === 4).slice(2, 5), [121, 0, 66]);
  const notes = log.midi.filter((x) => x[0] === 'note');
  assert.deepEqual(notes.map((x) => x[5]), [CH.bass, CH.comp, CH.partner, CH.drums]);
  assert.deepEqual(notes[0], ['note', 36, vel127(0.6), 2000, 2500, 1]); // the band velocity unscaled by the volume (0.3 / 0.5)
  assert.deepEqual(notes[2].slice(1, 3), [70, vel127(0.6)]); // the partner's velocity as it comes
  assert.deepEqual(notes[3].slice(1, 6), [51, vel127(1), 2000, 2100, 9]);
  assert.ok(log.midi.some((x) => x[0] === 'cc' && x[1] === 9 && x[2] === 7));
  assert.ok(!log.midi.some((x) => x[0] !== 'lock' && x[1] === 0 && (x[0] === 'cc' || x[0] === 'pc')), 'channel 0 untouched');
  assert.deepEqual(log.midi.filter((x) => x[0] === 'silence').length, 1);
  assert.deepEqual(log.audio, []);

  const f2 = fakes(true);
  const o2 = createBandOut({ band: { out: 'piano', outOff: ['drums'] }, setup: { style: swing, partner: 'sax', pianoSnd: false }, audio: f2.audio, midi: f2.midi, voiceFor, perfNow: () => 1000 });
  o2.start(); play(o2);
  assert.ok(!f2.log.midi.some((x) => (x[0] === 'pc' || x[0] === 'note') && x[1] === 9 || (x[0] === 'note' && x[5] === 9)));
  assert.deepEqual(f2.log.audio.map((x) => x[0]), ['drum']);
  assert.equal(routeOf('drums', { mode: 'piano', canPlay: true, outOff: ['drums'] }), 'speakers');
  assert.equal(routeOf('bass', { mode: 'piano', canPlay: true, outOff: ['drums'] }), 'piano');
  assert.equal(routeOf('bass', { mode: 'piano', canPlay: false }), 'speakers');
});

test('piano: a note the output refuses goes to the speakers', () => {
  const { log, audio, midi } = fakes(true);
  const out = createBandOut({ band: { out: 'piano' }, setup: { style: swing, partner: null, pianoSnd: false }, audio, midi, voiceFor, perfNow: () => 1000 });
  out.start();
  midi.sendNote = () => false;
  out.note('bass', 36, 11, 0.5, 0.3); out.drum('kick', 11, 0.4);
  assert.deepEqual(log.audio.map((x) => x[0]), ['bassNote', 'drum']);
});

test('instrument check: a program and two bars of notes on the part\'s channel', () => {
  CHECKS.forEach((id) => {
    const p = checkPlan(id, jam.grooves);
    assert.ok(p && p.notes.length >= 4, id);
    assert.equal(p.ch, CH[p.part]);
    assert.deepEqual([p.msb, p.lsb, p.pc + 1], TONES[p.tone]);
    p.notes.forEach((n) => { assert.ok(n.at >= 0 && n.at < 2 * 4 * 60 / 112 + 1e-9 && n.v >= 1 && n.v <= 127, id); });
  });
  assert.equal(checkPlan('brushes', jam.grooves).tone, 'brushKit'); assert.equal(checkPlan('vibes').ch, 3);
  assert.ok(checkPlan('brushes', jam.grooves).notes.some((n) => n.m === 38));
  const { log, midi } = fakes(true);
  playCheck('organ', { midi, grooves: jam.grooves, perfNow: () => 1000 });
  assert.deepEqual(log.midi.find((x) => x[0] === 'pc'), ['pc', 2, 0, 70, 18, 1000]);
  assert.ok(log.midi.filter((x) => x[0] === 'note').every((x) => x[5] === 2 && x[3] >= 1150));
  assert.equal(playCheck('organ', { midi: fakes(false).midi, grooves: jam.grooves }), null);
});
