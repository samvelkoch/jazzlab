// Lick feedback: score one repeat note by note, and say in plain words what went wrong (no note names).
// Used by the lick screen: stage «Ритм» (pitch ignored) and «Эхо» (the same key and the same time).
import { normalize } from './exercise.js';

const BLACK = new Set([1, 3, 6, 8, 10]);
export const isBlack = (m) => BLACK.has(((m % 12) + 12) % 12);

/**
 * exp:  expected notes, in time order: [{ t (s), m (midi), slot }]
 * taps: what was played: [{ t (s), m (midi) }]
 * opts: { win: s, a tap this close counts as on time; tight: s, closer = dead on; near: s, a tap this close to a missed
 *         note is shown as «early» / «late» for it (instead of «missed» + «extra»); pitch: false = rhythm only }
 * → { notes: [{ res, got, dt }], extra, clean }, res: ok | bitEarly | bitLate (on time, still clean) | early | late |
 *   wrong (the right time, another key) | miss.
 */
export function scoreRepeat(exp, taps, { win, tight, near, pitch = true }) {
  const notes = exp.map(() => ({ res: 'miss', got: null, dt: 0 }));
  const used = new Array(taps.length).fill(false);
  const order = taps.map((x, i) => i).sort((a, b) => taps[a].t - taps[b].t);
  // 1. each tap takes the nearest expected note still free within the window
  for (const i of order) {
    let best = -1;
    exp.forEach((e, k) => {
      if (notes[k].got !== null) return;
      const d = Math.abs(taps[i].t - e.t);
      if (d <= win && (best < 0 || d < Math.abs(taps[i].t - exp[best].t))) best = k;
    });
    if (best < 0) continue;
    used[i] = true;
    const dt = taps[i].t - exp[best].t;
    const n = notes[best];
    n.got = taps[i].m; n.dt = dt;
    n.res = pitch && taps[i].m !== exp[best].m ? 'wrong' : Math.abs(dt) <= tight ? 'ok' : dt < 0 ? 'bitEarly' : 'bitLate';
  }
  // 2. a missed note with a stray tap close by: that tap was meant for it, too early or too late
  exp.forEach((e, k) => {
    if (notes[k].got !== null) return;
    let best = -1;
    taps.forEach((x, i) => { if (!used[i] && Math.abs(x.t - e.t) <= near && (best < 0 || Math.abs(x.t - e.t) < Math.abs(taps[best].t - e.t))) best = i; });
    if (best < 0) return;
    used[best] = true;
    const dt = taps[best].t - e.t;
    notes[k] = { res: dt < 0 ? 'early' : 'late', got: taps[best].m, dt };
  });
  const extra = used.filter((u) => !u).length;
  const clean = exp.length > 0 && extra === 0 && notes.every((n) => n.res === 'ok' || n.res === 'bitEarly' || n.res === 'bitLate');
  return { notes, extra, clean };
}

/** Where the right key is, from the key that was pressed: { dir: 'left'|'right'|'same', keys: semitones, black } */
export function keyHint(want, got) {
  return { dir: want === got ? 'same' : want < got ? 'left' : 'right', keys: Math.abs(want - got), black: isBlack(want) };
}

/** Count word for a slot of eighths in 4/4: 0 → «раз», 1 → «и», 2 → «два» … (keys of the i18n table) */
export const beatKey = (slot) => (slot % 2 ? 'lqAnd' : 'lqBeat' + (Math.floor((slot % 8) / 2) + 1));

/**
 * Your own answer (stage «Свой ответ»): did it end at home? taps: [{ t, m }] of the answer window; homePc: pitch class
 * of home (0 = C). → { count, last (midi | null), home: bool, dir: 'left'|'right'|'same', keys: semitones to the nearest home key }
 */
export function homeCheck(taps, homePc = 0) {
  if (!taps.length) return { count: 0, last: null, home: false, dir: 'same', keys: 0 };
  const last = taps.reduce((a, b) => (b.t >= a.t ? b : a)).m;
  const pc = ((last - homePc) % 12 + 12) % 12;
  const down = last - pc, up = down + 12; // the home keys around the last one
  const target = pc === 0 ? last : pc <= 6 ? down : up;
  return { count: taps.length, last, home: pc === 0, dir: target === last ? 'same' : target < last ? 'left' : 'right', keys: Math.abs(target - last) };
}

/**
 * A variation of a learned phrase (stage «Вариация»): start like the phrase (its first `head` keys, in order), change
 * something (not a clean repeat: other keys, another rhythm, shorter, shifted), and end by the phrase's role: an answer
 * comes home, a question does not. phraseM: the phrase's keys in time order; taps: [{ t, m }]; same: the taps were a
 * clean repeat of the phrase (scoreRepeat(...).clean).
 * → { ok, start, changed, endOk, end: homeCheck(...) }
 */
export function varyCheck(phraseM, taps, { role = 'answer', same = false, head = 2, homePc = 0 } = {}) {
  const seq = taps.slice().sort((a, b) => a.t - b.t).map((x) => x.m);
  const n = Math.min(head, phraseM.length);
  const start = seq.length >= n && phraseM.slice(0, n).every((m, i) => seq[i] === m);
  const end = homeCheck(taps, homePc);
  const endOk = end.count > 0 && (role === 'question' ? !end.home : end.home);
  const changed = !same && seq.length > 0;
  return { ok: start && changed && endOk, start, changed, endOk, end };
}

/**
 * The steps of a phrase in playing order, for the step ribbon: notes = lick notes ([{ t, m, f }], as lickNotes),
 * nameFn(note) = its name in the user's naming mode ('' = no names). A key played twice is two steps; notes on the same
 * slot keep their order. → [{ name, f (finger or null), m }]
 */
export function phraseSteps(notes, nameFn = () => '') {
  return notes.map((e, i) => ({ e, i })).sort((a, b) => a.e.t - b.e.t || a.i - b.i)
    .map(({ e }) => ({ name: nameFn(e) || '', f: e.f || null, m: e.m }));
}

/**
 * A phrase on the staff (the optional «Ноты» panel of the lick and question-and-answer screens): the phrase as a one-hand
 * exercise that createStaff draws (staves 't'). notes = lick notes ([{ t, d, m, f, stac }], t in eighths across the
 * phrase), spell(note) = its spelled pitch, 'Eb4' (the same spelling as the keys and the ribbon), bars = at least this many
 * bars (a lick: 2), beats per bar (x/4). Notes on one slot are one chord; a note is cut at the barline and at the next
 * onset. → { ex (normalized, no dynamics), at }, at[k] = the staff index (bar * per + slot) of step k (phraseSteps order).
 */
export function phraseToStaff(notes, spell = (e) => e.name, { bars = 2, beats = 4 } = {}) {
  const per = beats * 2;
  const order = notes.map((e, i) => ({ e, i })).sort((a, b) => a.e.t - b.e.t || a.i - b.i).map((x) => x.e);
  const nBars = Math.max(bars, ...order.map((e) => Math.floor(e.t / per) + 1));
  const raw = Array.from({ length: nBars }, () => ({ rh: [], lh: [] }));
  order.forEach((e) => {
    const bar = raw[Math.floor(e.t / per)].rh, slot = e.t % per, last = bar[bar.length - 1];
    if (last && last.t === slot) { last.n.push(spell(e)); if (e.f) last.f.push(e.f); last.d = Math.max(last.d, Math.min(e.d || 1, per - slot)); return; }
    bar.push({ t: slot, d: Math.min(e.d || 1, per - slot), n: [spell(e)], f: e.f ? [e.f] : [], stac: !!e.stac });
  });
  raw.forEach((b) => b.rh.forEach((x, k) => { const nx = b.rh[k + 1]; if (nx) x.d = Math.min(x.d, nx.t - x.t); }));
  const ex = normalize({ $format: 'jazzlab-exercise/1', time: [beats, 4], bars: raw });
  ex.dyn = [];
  return { ex, at: order.map((e) => e.t) };
}
