// Print the band's styles (content/jam.json) as ASCII grids, for reviewing the music without playing it.
// Run: node scripts/print_grooves.mjs [styleId ...]   (no ids: every style)
// Every line is drawn on the bar's 48 ticks (music/jam.js TICKS: an eighth = 6 columns, a triplet eighth = 4, a sixteenth
// = 3), so the layers line up in time whatever their grid; a swung eighth stands where it sounds (the last triplet).
// Drums: one line per kind, x = loud (>= 0.6), o = medium (>= 0.4), . = soft. Bass: one line per cell, the degree above
// the chord root at the onset (R 2 b3 3 4 b5 5 6 b7 7 8), '=' while it is held. Comp / pad: one line per cell, '#' at
// the onset, '=' while held. A two-bar groove or cell prints two bars.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveStyle, slotTick, TICKS } from '../app/js/music/jam.js';
import { grooveBar } from '../app/js/music/drums.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const jam = read('content/jam.json');
const patterns = {};
readdirSync(join(root, 'content/patterns')).forEach((f) => { const p = read(`content/patterns/${f}`); patterns[p.id] = p; });

const DEG = { 0: 'R', 1: 'b2', 2: '2', 3: 'b3', 4: '3', 5: '4', 6: 'b5', 7: '5', 8: '#5', 9: '6', 10: 'b7', 11: '7', 12: '8' };
const degName = (d) => DEG[d] || (d < 0 ? `${DEG[((d % 12) + 12) % 12]}-` : `${d}`);
const W = 22; // label column

function ruler(nb) {
  let s = '';
  for (let b = 0; b < nb; b++) {
    const bar = Array(TICKS).fill(' ');
    [0, 12, 24, 36].forEach((k, i) => { bar[k] = String(i + 1); });
    s += '|' + bar.join('');
  }
  return s + '|';
}
/** A line of nb bars from marks [{ bar, at, end, text }] (end: the tick the sound stops, for '='). */
function line(nb, marks) {
  const cells = Array.from({ length: nb }, () => {
    const a = Array(TICKS).fill(' ');
    [0, 12, 24, 36].forEach((k) => { a[k] = ':'; });
    return a;
  });
  marks.forEach((m) => {
    const a = cells[m.bar];
    if (m.end != null) for (let k = m.at + 1; k < Math.min(TICKS, m.end); k++) a[k] = '=';
    [...m.text].forEach((ch, i) => { if (m.at + i < TICKS) a[m.at + i] = ch; });
  });
  return cells.map((a) => '|' + a.join('')).join('') + '|';
}
const pad = (s) => (s.length >= W ? s.slice(0, W - 1) + ' ' : s + ' '.repeat(W - s.length));
const velMark = (v) => (v >= 0.6 ? 'x' : v >= 0.4 ? 'o' : '.');

function printStyle(raw) {
  const s = resolveStyle(raw, patterns, jam.grooves), gr = s.groove, sw = !!s.swing;
  const cellBars = [...s.bass, ...s.comp, ...s.pad].reduce((a, c) => Math.max(a, c.bars || 1), 1);
  const nb = Math.max(gr.bars, cellBars);
  const pack = (jam.packs.find((p) => p.styles.includes(s.id)) || {}).id || '-';
  const out = [];
  out.push(`== ${s.id} «${s.title.ru}» (${s.title.en}) · pack ${pack} · ♩ ${s.tempo} · ${sw ? 'swing (grid-8 off-beats late)' : 'straight'} · drumGain ${s.drumGain}`);
  out.push(`   drums «${s.drums}» grid ${gr.grid}${gr.bars > 1 ? `, ${gr.bars} bars` : ''} · bass grid ${s.grids.bass}${s.walk ? ' (walking)' : ''} · comp grid ${s.grids.comp} ${s.compVoice || 'piano'}${s.pad.length ? ` · pad grid ${s.grids.pad} ${s.padVoice || s.compVoice || 'piano'}` : ''}`);
  out.push(`   ${s.does.ru}`);
  out.push(pad('') + ruler(nb));
  // drums
  const kinds = [];
  for (let b = 0; b < nb; b++) grooveBar(gr, b).forEach((x) => { if (!kinds.includes(x.kind)) kinds.push(x.kind); });
  kinds.forEach((kind) => {
    const marks = [];
    for (let b = 0; b < nb; b++) grooveBar(gr, b).filter((x) => x.kind === kind).forEach((x) => marks.push({ bar: b, at: slotTick(x.t, gr.grid, sw), text: velMark(x.v) }));
    out.push(pad(`drums ${kind}`) + line(nb, marks));
  });
  // bass
  const end = (t, d, g) => (t + d >= g ? TICKS : slotTick(t + d, g, sw));
  if (s.walk) out.push(pad('bass walk (generated)') + line(nb, Array.from({ length: nb }, (_, b) => [0, 2, 4, 6].map((t, i) => ({ bar: b, at: slotTick(t, 8, sw), end: slotTick(t + 2, 8, sw) - 1, text: i ? 'q' : 'R' }))).flat()));
  s.bass.forEach((c) => {
    const marks = [];
    for (let b = 0; b < nb; b++) c.events.forEach((e) => marks.push({ bar: b, at: slotTick(e.t, s.grids.bass, sw), end: e.stac ? null : end(e.t, e.d, s.grids.bass), text: degName(e.deg) }));
    out.push(pad(`bass ${c.id} L${c.level}`) + line(nb, marks));
  });
  ['comp', 'pad'].forEach((part) => s[part].forEach((c) => {
    const marks = [], g = s.grids[part];
    for (let b = 0; b < nb; b++) c.events.filter((e) => (e.bar || 0) === b % (c.bars || 1)).forEach((e) => marks.push({ bar: b, at: slotTick(e.t, g, sw), end: end(e.t, e.d, g), text: e.note != null ? String(e.note) : '#' }));
    out.push(pad(`${part} ${c.id} L${c.level}`) + line(nb, marks));
  }));
  return out.join('\n');
}

const want = process.argv.slice(2);
const list = jam.styles.filter((s) => !want.length || want.includes(s.id));
if (want.length && list.length !== want.length) console.error('unknown style ids:', want.filter((id) => !jam.styles.some((s) => s.id === id)).join(' '));
console.log('Legend: drums x loud / o medium / . soft; bass = degree above the root, \'=\' held; comp / pad # = shell, \'=\' held;');
console.log('        48 columns a bar (eighth 6, triplet eighth 4, sixteenth 3); \':\' marks the beats.\n');
console.log(list.map(printStyle).join('\n\n'));
