// The band screen's «Один» mode (screens/band.js mounts it; content/jam.json): free play. A light band (bass, shell chords,
// drums) loops over a form in a chosen style until Stop; the learner improvises with the right hand. Nothing is judged or
// recorded. The keyboard shows the palette of the moment, the keys that end a phrase («дом») and the keys that hang («висит»).
// The band is generated a chorus at a time by music/jam.js (the next chorus at the start of the last bar of the current one)
// and scheduled on the audio clock by a look-ahead loop (25 ms timer, 150 ms ahead), as on the solo screen. The loop walks
// each bar in 48 ticks (music/jam.js TICKS): every layer sits on its own grid (eighths, triplets, sixteenths), bandEvents
// gives the bar's drums and notes with their tick.
// Form, style, tempo and volume belong to the band screen (ctx.st); this mode owns «Разнообразие» and «Подсветка».
import { h } from '../ui.js';
import { t, plural } from '../i18n.js';
import { store, markActive, idle } from '../store.js';
import { noteName } from '../music/notes.js';
import { nameMode } from '../music/names.js';
import { createKeyboard } from '../music/keyboard.js';
import { parseChord, patSpell } from '../music/forms.js';
import { paletteAt } from '../music/solo.js';
import { makeChorus, endKeys, nextChange, bandEvents, voiceFor, TICKS } from '../music/jam.js';
import * as audio from '../music/audio.js';
import { onNote, midiState, sendNote, silence } from '../music/midi.js';

export const VOL = [0.25, 0.45, 0.65, 0.85, 1]; // background volume, 5 steps
export const KB_LO = 60, KB_HI = 84; // C4..C6
const pcm = (m) => ((m % 12) + 12) % 12;

/** The keyboard marks of a palette (shared with the partner mode): home keys (yellow), hanging keys (framed),
 *  the rest of the palette (an ink chip), for the keys lo..hi. ek = endKeys(...), pal = paletteAt(...). */
export function paletteMarks(ek, pal, lo, hi) {
  const map = {};
  for (let m = lo; m <= hi; m++) {
    const pc = pcm(m);
    if (ek.home.has(pc)) map[m] = { cls: 'base', label: t('qaHomeKey') };
    else if (ek.hang.has(pc)) map[m] = { cls: 'seventh', label: t('qaHangKey') };
    else if (pal.pcs.has(pc)) map[m] = { cls: 'pal' };
  }
  return map;
}

/** A row of option buttons (the old accompaniment's seg). lock: refused while the band plays. */
export function seg(items, value, cb, label, isRunning, locked) {
  const w = h('div.seg', { role: 'group', 'aria-label': label });
  items.forEach(([v, text, dis]) => {
    const b = h('button', { type: 'button', 'data-v': v, 'aria-pressed': String(v === value), disabled: !!dis, title: dis || null, onclick: (e) => {
      if (locked && isRunning()) return;
      w.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === e.currentTarget))); cb(v);
    } }, text);
    if (locked) locked.push(b);
    w.append(b);
  });
  return w;
}

/** Mount «Один» into the band screen. ctx (band.js): { st: { style, vol, bpm }, bpmOf, band, save, jam, form, fid,
 *  body, kbEl, panel, header, footer, kbPanel, setHint, onRun }. Returns { toggle, halt, running, locks, settings, changed, destroy }. */
export function mountSolo(ctx) {
  const { st, jam, form, fid, band } = ctx;
  const bars = form.bars, NB = bars.length;
  const settings = { pianoSnd: true, ...store.get('settings', {}) };
  const kbNames = nameMode(settings, 'key'); // keys: letters for 'both', 'off' stays off
  const txtNames = nameMode(settings, 'short'); // the strip and the palette line: 'off' and 'both' → letters
  const simple = jam.simple[fid] || null;
  const own = {
    variety: band.variety === 'high' ? 'high' : 'low',
    mode: band.mode === 'simple' && simple ? 'simple' : 'chords'
  };
  // a form without a simple palette keeps the stored «одна гамма» for the others
  const saveOwn = () => ctx.save({ variety: own.variety, mode: !simple && band.mode === 'simple' ? 'simple' : own.mode });

  // ---------- this mode's settings: variety and the key marks ----------
  const locked = []; // controls that change only while stopped
  const isRunning = () => !!run;
  const varSeg = seg([['low', t('jamVarLow')], ['high', t('jamVarHigh')]], own.variety, (v) => { own.variety = v; saveOwn(); }, t('jamVariety'), isRunning, locked);
  const modeSeg = seg([['chords', t('jamModeChords')], ['simple', t('jamModeSimple'), simple ? null : t('jamNoSimple')]], own.mode, (v) => { own.mode = v; saveOwn(); palKey = ''; paintAt(curBar, curSlot); }, t('jamMode'), isRunning, null);
  const lab = (text, el) => h('div.jamctl', null, h('span.fvlabel', null, text), el);

  // the «Now / Next» strip
  const nowChord = h('b.fvchord'), endLine = h('div.jamends'), palLine = h('div.solopal.jampal');
  const nowCard = h('div.fvnow.jamnow', null, h('div.jamnowhead', null, h('span.fvlabel', null, t('fvNow')), nowChord), h('div.jamnowbody', null, endLine, palLine));
  const nextChordEl = h('b.fvchord'), nextWhen = h('span.fvnotes'), nextHome = h('span.fvnotes');
  const nextCard = h('div.fvnext.jamnext', null, h('span.fvlabel', null, t('fvNext')), nextChordEl, nextWhen, nextHome);
  const strip = h('div.fvstrip.jamstrip', null, nowCard, nextCard);

  const chorusEl = h('span.barno');
  const fbEl = h('span.fb', { 'aria-live': 'polite' });
  const barEls = bars.map((c, k) => h('div.fcell', { 'data-bar': k }, h('span.fno', null, String(k + 1)), h('b.fchord', null, c),
    h('div.fbeats', null, ...Array.from({ length: 4 }, () => h('i')))));
  const grid = h('div.fgrid.jamgrid' + (NB > 16 ? '.long' : ''), null, ...barEls);
  ctx.body.replaceChildren(strip, h('div.staffhead', null, chorusEl, h('div.grow'), fbEl), grid);
  const { panel, header, footer, kbPanel } = ctx;

  // the current bar stays in view (as solo.js): inside a scrolling grid, then inside the panel (desktop) or the page (phone)
  const scrolls = (el) => el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY);
  const keepInView = (k) => {
    const c = barEls[k]; if (!c) return;
    if (scrolls(grid) && (c.offsetTop < grid.scrollTop || c.offsetTop + c.offsetHeight > grid.scrollTop + grid.clientHeight)) grid.scrollTop = Math.max(0, c.offsetTop - 8);
    const r = c.getBoundingClientRect(), inPanel = scrolls(panel);
    let top, bottom;
    if (inPanel) { const pr = panel.getBoundingClientRect(); top = pr.top; bottom = pr.bottom; }
    else {
      top = Math.max(0, header.getBoundingClientRect().bottom);
      bottom = Math.min(innerHeight, footer.getBoundingClientRect().top, getComputedStyle(kbPanel).position === 'sticky' ? kbPanel.getBoundingClientRect().top : Infinity);
    }
    const dy = r.bottom > bottom ? r.bottom - bottom + 8 : r.top < top ? r.top - top - 8 : 0;
    if (!dy) return;
    if (inPanel) panel.scrollTop += dy; else window.scrollBy(0, dy);
  };

  // ---------- keyboard: palette, home and hanging keys ----------
  audio.preloadPiano(33, KB_HI + 2); // the band's bass from A1, the keys up to C6
  audio.preloadVoice('bass'); // the band's bass: a double bass (the piano until it has loaded)
  const kb = createKeyboard(ctx.kbEl, [KB_LO, KB_HI], { names: kbNames, exact: true, center: 72, onPress: (m) => {
    audio.ensureAudio(); audio.pianoNote(m, audio.now() + 0.01, 0.5, 0.55); lastKey = performance.now(); markActive();
  } });
  const flats = !!form.flats;
  const nameOf = (pc, chordName) => { const ch = parseChord(chordName); return noteName(patSpell(60 + pc, pcm(pc - ch.pc), ch, flats).replace(/-?\d+$/, '') + '4', txtNames); };
  const palOf = (bar, slot) => paletteAt(own.mode === 'simple' && simple ? simple : {}, bars, bar, slot);
  const names = (set, chordName, from) => [...set].sort((a, b) => pcm(a - from) - pcm(b - from)).map((pc) => nameOf(pc, chordName)).join(' ');
  // a seven-note palette is spelt one letter per note from its root (A dorian: F♯, not G♭); otherwise per note (solo.js)
  const LET = 'CDEFGAB', NAT = [0, 2, 4, 5, 7, 9, 11];
  function scaleSpelling(pcs, pal) {
    if (pcs.length !== 7 || pcs[0] !== pal.root) return null;
    const ch = parseChord(pal.chord), start = LET.indexOf(patSpell(60 + pal.root, pcm(pal.root - ch.pc), ch, flats)[0]);
    const out = [];
    for (let i = 0; i < 7; i++) {
      const l = LET[(start + i) % 7], alt = pcm(pcs[i] - NAT[LET.indexOf(l)]);
      if (alt !== 0 && alt !== 1 && alt !== 11) return null;
      out.push(noteName(l + (alt === 1 ? '#' : alt === 11 ? 'b' : '') + '4', txtNames));
    }
    return out;
  }
  let palKey = '', curBar = 0, curSlot = 0, lastKey = -1e9;
  function paintAt(bar, slot) {
    curBar = bar; curSlot = slot;
    const pal = palOf(bar, slot);
    paintNext(bar, slot, pal);
    const key = `${own.mode}|${pal.chord}|${[...pal.pcs].sort().join(',')}|${pal.root}`;
    if (key === palKey) return;
    palKey = key;
    const ek = endKeys(own.mode, pal);
    kb.mark(paletteMarks(ek, pal, KB_LO, KB_HI), { reveal: false });
    // now: the chord, home / hang, the palette line
    nowChord.textContent = pal.chord;
    const from = own.mode === 'simple' ? pal.root : parseChord(pal.chord).pc;
    endLine.replaceChildren(...[h('span.jamhome', null, `${t('qaHomeKey')}: `, h('b', null, names(ek.home, pal.chord, from))),
      ek.hang.size ? h('span.jamhang', null, ` · ${t('qaHangKey')}: `, h('b', null, names(ek.hang, pal.chord, from))) : null].filter(Boolean));
    const pcs = [...pal.pcs].sort((a, b) => pcm(a - pal.root) - pcm(b - pal.root));
    const spelt = scaleSpelling(pcs, pal);
    palLine.replaceChildren(h('b', null, `${t('soPalette')}:`), ' ',
      ...pcs.flatMap((pc, i) => [h('span' + (pal.chordPcs.has(pc) ? '.ct' : ''), null, spelt ? spelt[i] : nameOf(pc, pal.chord)), ' ']));
  }
  function paintNext(bar, slot, pal) {
    // next: the next different chord, when, and its home keys
    const nx = nextChange(bars, bar, slot);
    if (!nx) { nextChordEl.textContent = pal.chord; nextWhen.textContent = t('jamNoChange'); nextHome.textContent = ''; return; }
    const np = palOf(nx.bar, nx.slot), nek = endKeys(own.mode, np);
    nextChordEl.textContent = nx.chord;
    nextWhen.textContent = nx.inBars === 0 ? t('jamThisBar') : t('jamInBars').replace('{n}', nx.inBars).replace('{w}', plural(nx.inBars, 'jamBarsW'));
    nextHome.textContent = `${t('qaHomeKey')}: ${names(nek.home, np.chord, own.mode === 'simple' ? np.root : parseChord(np.chord).pc)}`;
  }

  function play1(m, time, dur, v) {
    if (settings.pianoSnd && midiState().canPlay) { const onMs = performance.now() + (time - audio.now()) * 1000; if (sendNote(m, 25 + 130 * v, onMs, onMs + dur * 1000)) { sentMidi = true; return; } }
    audio.pianoNote(m, time, dur, v);
  }
  // the bass line is always the double bass, from the speakers like the drums, also when the chords go to a connected MIDI piano
  function bass1(m, time, dur, v) { audio.bassNote(m, time, dur, v); }
  const fb = (html) => { fbEl.innerHTML = html; };
  function paintHint() { ctx.setHint(run ? t('jamHintPlay') : t('jamHint')); }
  function paintChorus(k) { chorusEl.textContent = `${t('chorusW')} ${k + 1}`; }
  function paintLocks() { locked.forEach((el) => { el.disabled = !!run; }); }

  // ---------- transport ----------
  let timer = 0, raf = 0, g = 0, queue = [], run = null, sentMidi = false;
  function gen(c, prev) { return makeChorus(run.style, bars, { chorus: c, variety: run.variety, rng: Math.random, prev }); }
  function start() {
    if (run || !audio.ensureAudio()) return;
    const bpm = ctx.bpmOf(), beat = 60 / bpm;
    let t0 = audio.now() + 0.12;
    for (let k = 0; k < 4; k++) { audio.click(t0 + k * beat, k === 0); queue.push({ t: t0 + k * beat, ci: k + 1 }); }
    t0 += 4 * beat;
    run = { t0, beat, barLen: 4 * beat, style: st.style, variety: own.variety, ch: {}, ev: [], ei: 0 };
    [st.style.compVoice, st.style.padVoice].forEach((v) => { if (v && v !== 'piano') audio.preloadVoice(v); }); // C3: the sample sets
    const c0 = gen(0, null);
    run.ch[0] = c0;
    g = 0; sentMidi = false;
    ctx.onRun(true); paintHint(); paintLocks(); paintChorus(0);
    timer = setInterval(schedule, 25); schedule(); raf = requestAnimationFrame(tick);
  }
  /** One event of bandEvents at its time: drums, the bass, or the comp / pad on the style's voice (the piano until loaded). */
  function playEv(e, time, r) {
    const vg = VOL[st.vol - 1];
    if (e.part === 'drums') { audio.drum(e.kind, time, e.v * vg * (r.style.drumGain == null ? 1 : r.style.drumGain)); return; }
    const dur = e.stac ? Math.min(r.beat * 0.5, 0.25) : e.len * r.barLen * 0.92;
    if (e.part === 'bass') { bass1(e.m, time, dur, e.v * vg); return; }
    const voice = voiceFor(e.part === 'pad' ? r.style.padVoice || r.style.compVoice : r.style.compVoice, audio.voiceReady);
    if (voice === 'piano') play1(e.m, time, dur, e.v * vg); else audio.voiceNote(voice, e.m, time, dur, e.v * vg);
  }
  function schedule() {
    if (!run) return;
    const r = run, now = audio.now(), ahead = now + 0.15;
    for (;;) {
      const k = g % TICKS, barG = Math.floor(g / TICKS), bar = barG % NB, chorus = Math.floor(barG / NB);
      const time = r.t0 + (barG + k / TICKS) * r.barLen;
      if (time > ahead) break;
      if (k === 0) {
        // the next chorus is made at the start of the last bar of this one
        if (bar === NB - 1 && !r.ch[chorus + 1]) { r.ch[chorus + 1] = gen(chorus + 1, r.ch[chorus].prev); delete r.ch[chorus - 1]; }
        if (!r.ch[chorus]) r.ch[chorus] = gen(chorus, r.ch[chorus - 1] ? r.ch[chorus - 1].prev : null); // safety (a one-bar form)
        r.ev = bandEvents(r.style, r.ch[chorus].bars[bar], barG); r.ei = 0;
      }
      const live = time >= now - 0.03; // a tick already in the past (a throttled background tab) is skipped, not played late
      while (r.ei < r.ev.length && r.ev[r.ei].at <= k) { const e = r.ev[r.ei++]; if (live) playEv(e, time, r); }
      if (live) {
        if (k === 0) queue.push({ t: time, barStart: bar, chorus });
        if (k % 12 === 0) queue.push({ t: time, bar, slot: k / 6 }); // every beat (slot = the eighth of the beat)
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
    if (q.ci !== undefined) fb(`${t('countInLabel')}: <b>${q.ci}</b>`);
    else if (q.barStart !== undefined) {
      if (q.barStart === 0 && q.chorus === 0) fb('');
      barEls.forEach((c, k) => { c.classList.toggle('cur', k === q.barStart); if (k !== q.barStart) c.querySelectorAll('.fbeats i').forEach((i) => i.classList.remove('on')); });
      keepInView(q.barStart); paintChorus(q.chorus);
    } else if (q.slot !== undefined) {
      const { slot, bar } = q;
      barEls[bar].querySelectorAll('.fbeats i').forEach((i, b) => i.classList.toggle('on', b <= slot >> 1));
      if (slot === 0 || slot === 4) paintAt(bar, slot);
      if (performance.now() - lastKey < 8000) markActive(); // a band left alone is not practice
    }
  }
  function halt() {
    clearInterval(timer); cancelAnimationFrame(raf); queue = [];
    const was = run; run = null;
    if (was) { audio.hush(); if (sentMidi) silence(); }
    barEls.forEach((c) => { c.classList.remove('cur'); c.querySelectorAll('.fbeats i').forEach((i) => i.classList.remove('on')); });
    idle(); fb(''); ctx.onRun(false); paintHint(); paintLocks(); paintChorus(0); paintAt(0, 0);
  }
  function toggle() { if (run) halt(); else start(); }

  // ---------- input: light the keys, nothing is judged ----------
  const offNote = onNote((e) => { kb.down(e.note, e.type === 'on'); if (e.type === 'on') { lastKey = performance.now(); markActive(); } });

  paintHint(); paintChorus(0); paintAt(0, 0);

  return {
    toggle, halt, running: isRunning,
    locks: true, // style, form and tempo change only while stopped (the accompaniment's rule)
    settings: [lab(t('jamVariety'), varSeg), lab(t('jamMode'), modeSeg)],
    changed: paintHint,
    destroy() { if (run) halt(); offNote(); }
  };
}
