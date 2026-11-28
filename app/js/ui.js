// Small DOM helpers + shared header pieces.
import { t, getLang, setLang } from './i18n.js';
import { toggleTheme, currentTheme } from './theme.js';
import { midiState, onMidiState, connect } from './music/midi.js';
import { store, latencyMs, setLatencyMs } from './store.js';
import { nextAfter } from './next.js';
import { storedMode } from './music/names.js';
import { LATENCY } from './timing.js';

// Item screens register how to link to an item id and which track they belong to (set by main.js once the track is loaded).
let linkOf = () => null, linkTrack = null;
export function setItemLinks(fn, track = null) { linkOf = fn; linkTrack = track; }
export const itemHref = (id) => linkOf(id);

/** The quiet header link «Дальше →» of an item screen: the head of the queue other than this item (next.js). It is
 *  filled in when the queue is known and stays hidden when there is nothing to go to. */
export function nextLink(currentId) {
  const a = h('a.chip.nextlink', { hidden: true }, h('span', null, t('nextW')), h('b', { 'aria-hidden': 'true' }, '→'));
  nextAfter(currentId).then((e) => {
    if (!e) return;
    a.href = e.item.href; a.title = e.item.title;
    a.setAttribute('aria-label', `${t('nextW')}: ${e.item.title}`);
    a.hidden = false;
  });
  return a;
}

/** The end panel after a judged result (one for every item screen): a sheet over the screen.
 *  passed: cap «Засчитано», the screen's result line, the primary yellow block «Дальше: <title>», then «Ещё раз» and
 *  «На главную»; not passed: «Пока не засчитано», the reason line, primary «Ещё раз», then «Дальше: …», «На главную».
 *  `nextItem` = { item } or a Promise of it (null: no «Дальше»); compute it after the result is stored (nextAfter).
 *  `onAgain` runs after the panel closes on «Ещё раз». Returns the panel (already in the page); route changes remove it. */
export function endPanel({ passed, resultHtml = '', nextItem = null, onAgain = null, title = '' }) {
  closeEndPanel();
  const close = () => { panel.remove(); document.removeEventListener('keydown', onKey); };
  const again = () => { close(); if (onAgain) onAgain(); };
  const onKey = (e) => { if (e.key === 'Escape') again(); };
  const home = linkTrack ? `#/track/${linkTrack}` : '#/';
  const againBtn = (primary) => h(primary ? 'button.hot.endprim' : 'button.endsec', { type: 'button', onclick: again }, h('span', null, t('endAgain')));
  const nextSlot = h('div.endnext');
  const box = h('div.endbox', null,
    title ? h('div.cap.endtitle', null, title) : null,
    h('div.cap.endverdict', { 'data-ok': String(!!passed) }, t(passed ? 'endPassed' : 'endNotYet')),
    resultHtml ? h('p.endline', { html: resultHtml }) : null,
    passed ? nextSlot : againBtn(true),
    passed ? againBtn(false) : nextSlot,
    h('a.endhome', { href: home, onclick: close }, t('endHome')));
  const panel = h('div.endpanel', { role: 'dialog', 'aria-modal': 'true', 'aria-label': t(passed ? 'endPassed' : 'endNotYet') }, box);
  Promise.resolve(nextItem).catch(() => null).then((e) => {
    if (!e || !e.item || !panel.isConnected) return;
    const label = `${t('endNext')}: ${e.item.title}`;
    nextSlot.replaceChildren(h(passed ? 'a.hot.endprim' : 'a.endsec', { href: e.item.href, onclick: close }, h('span', null, label)));
    if (passed) nextSlot.firstChild.focus();
  });
  document.body.append(panel);
  document.addEventListener('keydown', onKey);
  panel._close = close;
  const first = box.querySelector('.endprim'); if (first) first.focus();
  return panel;
}
/** The end panel of a course item: «Дальше» = the head of the queue other than `itemId`, computed now (so call it
 *  after the result is stored). */
export const endPanelFor = (itemId, opts) => endPanel({ ...opts, nextItem: nextAfter(itemId) });
/** Remove an open end panel (main.js on every route change). */
export function closeEndPanel() { document.querySelectorAll('.endpanel').forEach((p) => (p._close ? p._close() : p.remove())); }

/** h('button.btn.primary', {onclick, 'aria-label': ...}, ...children) */
export function h(sel, attrs, ...kids) {
  const [tag, ...cls] = sel.split('.');
  const el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  kids.flat().forEach((k) => { if (k !== null && k !== undefined && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k))); });
  return el;
}

const svg = (body, size = 20, extra = '') =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;
export const ICON = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  moon: svg('<path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  play: svg('<path d="M7 4v16l13-8z" fill="currentColor" stroke="none"/>', 18),
  stop: svg('<rect x="5" y="5" width="14" height="14" fill="currentColor" stroke="none"/>', 16),
  speaker: svg('<path d="M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 010 7M19 5a10 10 0 010 14"/>', 18),
  download: svg('<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>', 18),
  piano: svg('<rect x="2" y="6" width="20" height="12"/><path d="M7 6v7M12 6v7M17 6v7"/>', 16),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>'),
  prev: svg('<path d="M15 5l-7 7 7 7"/>', 18),
  next: svg('<path d="M9 5l7 7-7 7"/>', 18),
  check: svg('<path d="M5 12l5 5 9-10"/>', 16, 'stroke-width="3"'),
  lock: svg('<rect x="5" y="11" width="14" height="10"/><path d="M8 11V7a4 4 0 018 0v4"/>', 14),
  hand: svg('<path d="M8 13V5.5a1.5 1.5 0 013 0V12m0-1.5v-6a1.5 1.5 0 013 0V12m0-5.5a1.5 1.5 0 013 0V12m0-3.5a1.5 1.5 0 013 0V15a7 7 0 01-7 7h-1.5a7 7 0 01-5.7-3L4 15a1.5 1.5 0 012.3-1.9L8 15"/>', 40),
  help: svg('<circle cx="12" cy="12" r="9.5"/><path d="M9.1 9.3a3 3 0 015.8 1c0 2-3 2.5-3 4.2"/><path d="M12 17.8h.01" stroke-width="2.6"/>', 20),
  note: svg('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>', 18, 'stroke-width="2.2"')
};

/** Appearance popover: light / dark, note names and the timing offset (every screen has this popover). */
export function themeButton(onChange) {
  const sum = h('summary.iconbtn', { 'aria-label': t('theme'), title: t('theme') });
  const mode = h('div.seg', { role: 'group', 'aria-label': t('theme') });
  const paint = () => {
    const th = currentTheme();
    sum.innerHTML = th === 'dark' ? ICON.moon : ICON.sun;
    mode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === th)));
  };
  [['light', t('light')], ['dark', t('dark')]].forEach(([v, label]) => mode.append(h('button', { type: 'button', 'data-v': v,
    onclick: () => { if (currentTheme() !== v) toggleTheme(); paint(); if (onChange) onChange(); } }, label)));
  // timing offset: «my notes arrive late by N ms» (Bluetooth MIDI); subtracted from every input time (audio.toAudioTime)
  const latOut = h('output.latout', { 'aria-live': 'polite' });
  const paintLat = () => { const v = latencyMs(); latOut.textContent = `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} ${t('ms')}`; };
  const latStep = (dv) => { setLatencyMs(latencyMs() + dv); paintLat(); };
  const timing = h('div.popsec', null, h('span.pophead', null, t('timingW')),
    h('div.row.latrow', null,
      h('div.stepper', { role: 'group', 'aria-label': t('latencyW') },
        h('button', { type: 'button', 'aria-label': t('latLess'), onclick: () => latStep(-LATENCY.step) }, '−'), latOut,
        h('button', { type: 'button', 'aria-label': t('latMore'), onclick: () => latStep(LATENCY.step) }, '+')),
      h('button.btn.latreset', { type: 'button', onclick: () => { setLatencyMs(0); paintLat(); } }, t('latReset'))),
    h('small.pophint', null, t('latHint')));
  // note names (settings.names, music/names.js): a change re-renders the current screen (main.js listens for 'jl-names'),
  // which stops its playback through the screen's own cleanup
  const namesSeg = h('div.seg.namesseg', { role: 'group', 'aria-label': t('noteNames') });
  const paintNames = () => { const v = storedMode(store.get('settings', {})); namesSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v))); };
  [['en', 'C D E'], ['ru', 'До Ре Ми'], ['both', 'C (До)'], ['off', t('namesOff')]].forEach(([v, label]) => namesSeg.append(h('button', { type: 'button', 'data-v': v,
    onclick: () => {
      if (storedMode(store.get('settings', {})) === v) return;
      store.set('settings', { ...store.get('settings', {}), names: v }); paintNames();
      window.dispatchEvent(new CustomEvent('jl-names'));
    } }, label)));
  const names = h('div.popsec', null, h('span.pophead', null, t('noteNames')), namesSeg);
  const d = h('details.settings', null, sum, h('div.pop', null, h('div.popsec', null, h('span.pophead', null, t('theme')), mode), names, timing));
  d.addEventListener('toggle', () => { if (d.open) { paintLat(); paintNames(); } }); // the check-up may have changed it meanwhile
  paint(); paintLat(); paintNames();
  return d;
}

export function langSwitch(onChange) {
  const wrap = h('div.seg', { role: 'group', 'aria-label': t('language') });
  ['ru', 'en'].forEach((l) => {
    wrap.append(h('button', {
      type: 'button', 'aria-pressed': String(getLang() === l),
      onclick: () => { if (getLang() !== l) { setLang(l); onChange(); } }
    }, l.toUpperCase()));
  });
  return wrap;
}

/** Top-level sections: the course (chapters, `#/`) and free play (`#/play`: jam, riffs, chords, reference). */
export function navTabs(active) {
  const a = (id, href, label) => h('a', { href, 'aria-current': id === active ? 'page' : null }, label);
  return h('nav.seg.big.navtabs', { 'aria-label': t('sections') }, a('course', '#/', t('navCourse')), a('play', '#/play', t('navPlay')));
}

/** Phone layout: the keyboard panel / tap pad stick right above the footer, so CSS needs the footer height (--foot-h). */
export function trackFootH(screen, footer) {
  const set = () => { if (footer.offsetHeight) screen.style.setProperty('--foot-h', footer.offsetHeight + 'px'); };
  set(); // the screen is already in the DOM: measure now, then follow size changes
  if (typeof ResizeObserver !== 'function') return null;
  const ro = new ResizeObserver(set);
  ro.observe(footer);
  return ro;
}

const VIRTUAL = /midiweb|session|сеть|network|iac|virtual/i;

/** MIDI status chip; tapping it connects (and opens MIDIWeb's Bluetooth dialog on iPad). */
export function midiChip() {
  const b = h('button.chip', { type: 'button' });
  const paint = (s) => {
    b.className = 'chip' + (s.connected ? ' ok' : s.error ? ' bad' : '');
    // MIDIWeb also lists its own virtual/network ports ("MIDIWeb Out", "Session 1"): show the real instrument
    const label = s.connected ? (s.names.find((n) => !VIRTUAL.test(n)) || s.names[0])
      : s.error === 'unsupported' ? t('midiUnsupported')
      : s.error === 'denied' ? t('midiDenied')
      : s.supported ? t('midiConnect') : t('midiNone');
    b.innerHTML = ICON.piano + '<span></span>';
    b.querySelector('span').textContent = label;
    b.title = s.connected ? s.names.join(', ') : label;
  };
  // no Web MIDI: after a tap, a short note under the header with the message and a link to the help
  let note = null;
  const onOutside = (e) => { if (note && !note.contains(e.target) && !b.contains(e.target)) dropNote(); };
  function dropNote() { if (note) { note.remove(); note = null; } document.removeEventListener('pointerdown', onOutside, true); }
  const showNote = (s) => {
    dropNote();
    if (s.error !== 'unsupported' || !b.isConnected || !b.parentNode) return;
    note = h('div.midinote', { role: 'status' }, h('span', null, t('midiUnsupported')), ' ', h('a', { href: '#/help', onclick: dropNote }, t('helpConnect')));
    b.parentNode.append(note);
    document.addEventListener('pointerdown', onOutside, true);
  };
  b.addEventListener('click', () => connect(true));
  const off0 = onMidiState((s) => { paint(s); showNote(s); });
  const off = () => { off0(); dropNote(); };
  b._cleanup = off;
  paint(midiState());
  return b;
}

// Close an open popover (details.settings) on outside tap or Escape.
document.addEventListener('pointerdown', (e) => {
  document.querySelectorAll('details.settings[open]').forEach((d) => { if (!d.contains(e.target)) d.removeAttribute('open'); });
}, { capture: true });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelectorAll('details.settings[open]').forEach((d) => d.removeAttribute('open'));
});
