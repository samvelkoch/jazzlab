// The band screen's «С партнёром» mode (screens/band.js mounts it; spec docs/specs/2026-11-22-jam-session-design.md): the
// band (music/jam.js) holds the form, a partner (tenor sax, clarinet, a second pianist, the double bass or the drummer) and the learner take turns.
// Formats: «Вопрос — ответ» (2 + 2 bars), «Четвёрки» (partner, you, drums, you), «Сессия» (head, partner solo, your solo,
// fours, head and ending; it stops by itself). Whose turn and what the partner plays: music/session.js (pure).
// Nothing is judged or recorded. Scheduling as jam.js: a look-ahead loop (25 ms timer, 150 ms ahead) on the audio clock,
// each bar walked in 48 ticks; the band's layers on their own grids (bandEvents), the partner, the drum turns and the
// ending in eighths (grid 8, swung with the style).
// Form, style, tempo and volume belong to the band screen (ctx.st); this mode owns the partner and the format.
import { h } from '../ui.js';
import { t } from '../i18n.js';
import { store, markActive, idle } from '../store.js';
import { nameMode } from '../music/names.js';
import { createKeyboard } from '../music/keyboard.js';
import { paletteAt } from '../music/solo.js';
import { makeChorus, endKeys, bandEvents, voiceFor, slotTick, TICKS } from '../music/jam.js';
import { turnAt, partnerTurn, drumTurn, endingOf, sessionBars, sessionMinutes, PARTNERS, FORMATS } from '../music/session.js';
import * as audio from '../music/audio.js';
import { onNote, midiState, sendNote, silence } from '../music/midi.js';
import { paletteMarks, VOL, KB_LO, KB_HI } from './jam.js';

const fill = (s, v) => Object.entries(v).reduce((a, [k, x]) => a.split(`{${k}}`).join(String(x)), s);

/** Mount «С партнёром» into the band screen. ctx (band.js): { st: { style, vol, bpm }, bpmOf, band, save, jam, form,
 *  fid, melody (the form's tune, jam.melodies, or null), ending (the form's ending exercise, normalized, or null),
 *  licks (the partner's course licks), body, kbEl, setHint, onRun }. Returns { toggle, halt, running, locks, settings,
 *  changed, destroy }. */
export function mountPartner(ctx) {
  const { jam, form, fid, melody, ending, licks, band } = ctx;
  const settings = { pianoSnd: true, ...store.get('settings', {}) };
  const bars = form.bars, NB = bars.length;
  const st = {
    get style() { return ctx.st.style; },
    get vol() { return ctx.st.vol; },
    format: FORMATS.includes(band.format) ? band.format : 'qa',
    partner: PARTNERS[band.partner] ? band.partner : 'sax'
  };
  const blues = !!(jam.simple && jam.simple[fid] && jam.simple[fid].palette && jam.simple[fid].palette.scale === 'blues');
  const bpmOf = ctx.bpmOf;
  const save = () => ctx.save({ format: st.format, partner: st.partner });
  const endBars = () => endingOf(bars, ending, PARTNERS[st.partner]).bars;

  // a text toggle / tab row: every change stops a running session and goes back to bar 1
  function choice(cls, items, value, cb, label, role) {
    const w = h(cls, { role: role === 'tab' ? 'tablist' : 'group', 'aria-label': label });
    const attr = role === 'tab' ? 'aria-selected' : 'aria-pressed';
    items.forEach(([v, text]) => w.append(h('button', { type: 'button', role: role === 'tab' ? 'tab' : null, 'data-v': v, [attr]: String(v === value), onclick: (e) => {
      w.querySelectorAll('button').forEach((x) => x.setAttribute(attr, String(x === e.currentTarget)));
      if (run) halt();
      cb(v);
    } }, text)));
    return w;
  }
  // the stage: band, partner, you; the one who plays now is yellow
  const bandLine = h('span.sline', null, t('sessBandLine'));
  const partnerSeg = choice('div.stoggle', [['sax', t('sessSax')], ['clarinet', t('sessClarinet')], ['piano', t('sessPiano')], ['bass', t('sessBass')], ['drums', t('sessDrums')]], st.partner, (v) => { st.partner = v; save(); paintIdle(); paintHint(); }, t('sessPartner'));
  const blocks = {
    drums: h('div.sblock', { 'data-who': 'band' }, h('b.sname', null, t('sessBand')), bandLine),
    partner: h('div.sblock', { 'data-who': 'partner' }, h('b.sname', null, t('sessPartner')), partnerSeg),
    you: h('div.sblock', { 'data-who': 'you' }, h('b.sname', null, t('sessYou')))
  };
  const stage = h('div.sstage', null, blocks.drums, blocks.partner, blocks.you);
  const fmtTabs = choice('div.seg.big.ptabs.sfmt', FORMATS.map((f) => [f, t('sessFmt_' + f)]), st.format, (v) => { st.format = v; save(); paintIdle(); paintHint(); }, t('sessFormat'), 'tab');

  // the turn strip: the big word, a square per bar of the turn, the chord, (session) the section and the chorus
  const word = h('b.sword', { 'aria-live': 'polite' });
  const squares = h('div.ssquares', { 'aria-hidden': 'true' });
  const chordEl = h('b.fvchord.schord');
  const secEl = h('span.ssec');
  const strip = h('div.fvnow.sstrip', null, h('div.sturn', null, word, squares), h('div.sside', null, h('span.fvlabel', null, t('fvNow')), chordEl, secEl));

  ctx.body.replaceChildren(stage, fmtTabs, strip);

  // ---------- keyboard: the palette of the moment + the partner's sounding keys ----------
  audio.preloadPiano(33, 98); // the band's chords, the second pianist up to C7
  audio.preloadVoice('bass'); audio.preloadVoice('clarinet');
  audio.preloadSax(PARTNERS.sax.lo, PARTNERS.sax.hi);
  const kb = createKeyboard(ctx.kbEl, [KB_LO, KB_HI], { names: nameMode(settings, 'key'), exact: true, center: 72, onPress: (m) => {
    audio.ensureAudio(); audio.pianoNote(m, audio.now() + 0.01, 0.5, 0.55); lastKey = performance.now(); markActive();
  } });
  let palMap = {}, palKey = '', lastKey = -1e9;
  const sounding = new Map(); // midi -> count of partner notes sounding
  function paintKeys() {
    const map = { ...palMap };
    sounding.forEach((n, m) => { if (n > 0 && m >= KB_LO && m <= KB_HI) map[m] = { cls: 'hit', label: '' }; });
    kb.mark(map, { reveal: false });
  }
  function paintPal(bar, slot) {
    const pal = paletteAt({}, bars, bar, slot);
    chordEl.textContent = pal.chord;
    const key = `${pal.chord}|${[...pal.pcs].sort().join(',')}`;
    if (key === palKey) return;
    palKey = key; palMap = paletteMarks(endKeys('chords', pal), pal, KB_LO, KB_HI); paintKeys();
  }

  // ---------- the strip and the stage ----------
  const partnerWord = () => t('sessPlays_' + st.partner);
  function secLabel(sec) {
    if (sec === 'partnerSolo' || ((!melody || st.partner === 'drums') && (sec === 'head' || sec === 'headOut'))) return t('sessSec_solo_' + st.partner);
    return t('sessSec_' + sec);
  }
  /** Paint the turn of absolute bar absBar (ending = the bar is one of the ending bars of a session). */
  function paintTurn(absBar, endingBar = -1) {
    const tn = endingBar >= 0 ? null : turnAt(st.format, NB, absBar);
    const who = tn ? tn.who : 'partner';
    Object.entries(blocks).forEach(([k, el]) => el.classList.toggle('hot', !!run && k === who));
    bandLine.textContent = who === 'drums' && run ? t('sessBandDrums') : t('sessBandLine');
    const ready = tn && who !== 'you' && tn.barsLeft === 1 && tn.next === 'you';
    word.textContent = ready ? t('sessReady') : who === 'you' ? t('sessYourTurn') : who === 'drums' ? t('sessPlays_drums') : partnerWord();
    const len = tn ? tn.turnLen : endBars(), at = tn ? absBar - tn.turnStart : endingBar;
    squares.replaceChildren(...Array.from({ length: len }, (_, k) => h('i' + (k <= at && run ? '.on' : ''))));
    if (st.format === 'session') {
      const c = tn ? tn.chorus : 4;
      secEl.textContent = `${secLabel(tn ? tn.section : 'headOut')} · ${fill(t('sessRound'), { n: c + 1, m: 5 })}`;
    } else secEl.textContent = '';
  }
  function paintIdle(doneMsg = false) {
    paintTurn(0);
    if (doneMsg) { word.textContent = t('sessDone'); squares.replaceChildren(); secEl.textContent = ''; }
    paintPal(0, 0);
  }
  function paintHint() {
    ctx.setHint(st.format === 'fours' ? t('sessHintFours')
      : st.format === 'session' ? fill(t('sessHintSession'), { n: sessionMinutes(NB, bpmOf(), endBars()) })
        : t('sessHint'));
  }

  function play1(m, time, dur, v) { // the band and the second pianist: the piano (or the MIDI piano, as jam.js)
    if (settings.pianoSnd && midiState().canPlay) { const onMs = performance.now() + (time - audio.now()) * 1000; if (sendNote(m, 25 + 130 * v, onMs, onMs + dur * 1000)) { sentMidi = true; return; } }
    audio.pianoNote(m, time, dur, v);
  }
  // the bass line is always the double bass, from the speakers like the drums, also when the chords go to a connected MIDI piano
  function bass1(m, time, dur, v) { audio.bassNote(m, time, dur, v); }
  // the comp and the pad: the style's voice (organ, guitar, vibes from C3 on), the piano until it has loaded
  function chord1(part, m, time, dur, v) {
    const voice = voiceFor(part === 'pad' ? run.style.padVoice || run.style.compVoice : run.style.compVoice, audio.voiceReady);
    if (voice === 'piano') play1(m, time, dur, v); else audio.voiceNote(voice, m, time, dur, v);
  }
  function partnerNote(m, time, dur, v) {
    if (run.partner === 'drums') return; // the drummer has no notes: his turns are drum fills
    if (run.partner === 'sax') audio.saxNote(m, time, dur, v); else if (run.partner === 'clarinet') audio.clarinetNote(m, time, dur, v);
    else if (run.partner === 'bass') audio.bassNote(m, time, dur, v); else play1(m, time, dur, v);
    queue.push({ t: time, kon: m }, { t: time + dur, koff: m });
  }

  // ---------- transport ----------
  let timer = 0, raf = 0, g = 0, queue = [], run = null, sentMidi = false;
  function start() {
    if (run || !audio.ensureAudio()) return;
    const bpm = bpmOf(), beat = 60 / bpm;
    let t0 = audio.now() + 0.12;
    for (let k = 0; k < 4; k++) { audio.click(t0 + k * beat, k === 0); queue.push({ t: t0 + k * beat, ci: k + 1 }); }
    t0 += 4 * beat;
    const inst = PARTNERS[st.partner];
    run = {
      t0, beat, barLen: 4 * beat, style: st.style, format: st.format, partner: st.partner,
      ctx: { bars, inst, licks, blues, melody }, ch: {}, pn: {}, made: new Set(), dt: {}, ev: [], ei: 0,
      end: st.format === 'session' ? { at: sessionBars(NB), ...endingOf(bars, ending, inst) } : null
    };
    [st.style.compVoice, st.style.padVoice].forEach((v) => { if (v && v !== 'piano') audio.preloadVoice(v); }); // C3: the sample sets
    g = 0; sentMidi = false;
    ctx.onRun(true);
    timer = setInterval(schedule, 25); schedule(); raf = requestAnimationFrame(tick);
  }
  const gen = (c) => makeChorus(run.style, bars, { chorus: c, variety: 'low', rng: Math.random, prev: run.ch[c - 1] ? run.ch[c - 1].prev : null });
  /** Make the partner's notes / the drum fills of the turn starting at absolute bar a (once). */
  function prepare(a) {
    if (run.made.has(a)) return;
    run.made.add(a);
    const tn = turnAt(run.format, NB, a);
    const drummer = tn.who === 'drums' || (tn.who === 'partner' && run.partner === 'drums');
    if (tn.who === 'partner' && !drummer) partnerTurn(run.ctx, run.format, a, Math.random).forEach((e) => { (run.pn[e.bar] = run.pn[e.bar] || []).push(e); });
    if (drummer) run.dt[a] = drumTurn(run.style, tn.turnLen, Math.random);
  }
  /** The events of absolute bar absBar on its 48 ticks: { at, play(time) } sorted by at. */
  function barPlan(absBar) {
    // the volume is read when a note plays, so a change follows at once
    const r = run, sw = !!r.style.swing, vg = () => VOL[st.vol - 1], dg = () => vg() * (r.style.drumGain == null ? 1 : r.style.drumGain);
    const at8 = (t) => slotTick(t, 8, sw);
    const noteDur = (d) => d * r.beat / 2 * 0.92;
    const dur = (e) => (e.stac ? Math.min(r.beat * 0.5, 0.25) : e.len * r.barLen * 0.92);
    const out = [];
    const band = (e) => {
      if (e.part === 'drums') return (time) => audio.drum(e.kind, time, e.v * dg());
      if (e.part === 'bass') return (time) => bass1(e.m, time, dur(e), e.v * vg());
      return (time) => chord1(e.part, e.m, time, dur(e), e.v * vg());
    };
    if (r.end && absBar >= r.end.at) { // the ending of a session: groove through its bars, beat 1 only on the last
      const e = absBar - r.end.at, last = e === r.end.bars - 1;
      bandEvents(r.style, null, absBar).forEach((x) => { if (!last || x.at === 0) out.push({ at: x.at, play: band(x) }); });
      r.end.band[e].forEach((n) => out.push({ at: at8(n.t), play: (time) => play1(n.m, time, noteDur(n.d), n.v * vg()) }));
      r.end.partner[e].forEach((n) => out.push({ at: at8(n.t), play: (time) => partnerNote(n.m, time, noteDur(n.d), n.v) }));
      return out.sort((a, b) => a.at - b.at);
    }
    const bar = absBar % NB, chorus = Math.floor(absBar / NB), cb = r.ch[chorus].bars[bar];
    const tn = turnAt(r.format, NB, absBar);
    if (tn.who === 'drums' || (tn.who === 'partner' && r.partner === 'drums')) { // the drummer: the chords rest
      bandEvents(r.style, null, absBar).forEach((x) => out.push({ at: x.at, play: band(x) }));
      const dt = r.dt[tn.turnStart];
      if (dt && dt[absBar - tn.turnStart]) dt[absBar - tn.turnStart].hits.forEach((x) => out.push({ at: at8(x.t), play: (time) => audio.drum(x.kind, time, x.v * dg()) }));
      // a short turn is the drummer alone; over a whole chorus the bass keeps walking, so the form stays audible
      if (tn.turnLen > 4) bandEvents(r.style, cb, absBar, { groove: false, fill: false }).forEach((x) => { if (x.part === 'bass') out.push({ at: x.at, play: band(x) }); });
    } else {
      const bassSolo = tn.who === 'partner' && r.partner === 'bass'; // the band's bass line rests while the bass has the turn
      bandEvents(r.style, cb, absBar).forEach((x) => { if (!(bassSolo && x.part === 'bass')) out.push({ at: x.at, play: band(x) }); });
    }
    (r.pn[absBar] || []).forEach((n) => out.push({ at: at8(n.t), play: (time) => partnerNote(n.m, time, noteDur(n.d) * (r.partner === 'piano' ? 1 : 1.04), n.v) }));
    return out.sort((a, b) => a.at - b.at);
  }
  function schedule() {
    if (!run) return;
    const r = run, now = audio.now(), ahead = now + 0.15;
    for (;;) {
      const k = g % TICKS, absBar = Math.floor(g / TICKS);
      const time = r.t0 + (absBar + k / TICKS) * r.barLen;
      if (time > ahead) break;
      const ending = r.end && absBar >= r.end.at;
      if (k === 0) {
        if (ending && absBar - r.end.at >= r.end.bars) { queue.push({ t: time, finish: true }); clearInterval(timer); timer = 0; return; }
        if (!ending) {
          const bar = absBar % NB, chorus = Math.floor(absBar / NB);
          if (!r.ch[chorus]) r.ch[chorus] = gen(chorus);
          if (bar === NB - 1 && !r.ch[chorus + 1]) { r.ch[chorus + 1] = gen(chorus + 1); delete r.ch[chorus - 1]; }
          prepare(turnAt(r.format, NB, absBar).turnStart); delete r.pn[absBar - 2];
        }
        r.ev = barPlan(absBar); r.ei = 0;
      }
      const live = time >= now - 0.03; // a tick already in the past (a throttled background tab) is skipped, not played late
      while (r.ei < r.ev.length && r.ev[r.ei].at <= k) { const e = r.ev[r.ei++]; if (live) e.play(time); }
      if (live) {
        if (ending) {
          if (k === 0) queue.push({ t: time, endBar: absBar - r.end.at });
          if (k % 24 === 0) queue.push({ t: time, pal: [0, 0] });
        } else {
          if (k === 0) queue.push({ t: time, bar: absBar });
          if (k % 24 === 0) queue.push({ t: time, pal: [absBar % NB, k / 6] });
          if (k % 12 === 0) queue.push({ t: time, beat: true });
        }
      }
      g++;
    }
  }
  function tick() {
    const now = audio.now(), due = [];
    queue = queue.filter((q) => (q.t <= now ? (due.push(q), false) : true));
    due.sort((a, b) => a.t - b.t).forEach(handle);
    if (run) raf = requestAnimationFrame(tick);
  }
  function handle(q) {
    if (!run) return;
    if (q.ci !== undefined) { word.textContent = `${t('countInLabel')}: ${q.ci}`; return; }
    if (q.finish) { halt(true); return; }
    if (q.bar !== undefined) paintTurn(q.bar);
    else if (q.endBar !== undefined) paintTurn(0, q.endBar);
    else if (q.pal) paintPal(q.pal[0], q.pal[1]);
    else if (q.kon !== undefined) { sounding.set(q.kon, (sounding.get(q.kon) || 0) + 1); paintKeys(); }
    else if (q.koff !== undefined) { sounding.set(q.koff, Math.max(0, (sounding.get(q.koff) || 0) - 1)); if (!sounding.get(q.koff)) sounding.delete(q.koff); paintKeys(); }
    else if (q.beat && performance.now() - lastKey < 8000) markActive(); // a band left alone is not practice
  }
  /** Stop and go back to bar 1 (done: the session played to its end). */
  function halt(done = false) {
    clearInterval(timer); cancelAnimationFrame(raf); queue = [];
    const was = run; run = null;
    if (was) { audio.hush(); if (sentMidi) silence(); }
    sounding.clear(); palKey = '';
    idle(); ctx.onRun(false); paintIdle(done);
  }
  function toggle() { if (run) halt(); else start(); }

  // ---------- input: the learner's notes sound and light, nothing is judged ----------
  const offNote = onNote((e) => { kb.down(e.note, e.type === 'on'); if (e.type === 'on') { lastKey = performance.now(); markActive(); } });

  paintHint(); paintIdle();

  return {
    toggle, halt: () => halt(), running: () => !!run,
    locks: false, // a change of form, style or tempo stops a running session and goes back to bar 1 (the jam session's rule)
    settings: [],
    changed: paintHint,
    destroy() { if (run) halt(); offNote(); }
  };
}
