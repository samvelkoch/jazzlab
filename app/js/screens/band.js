// The band screen (#/band, #/band/<formId>; spec docs/specs/2026-11-28-usage-round-design.md, part C): one screen in
// place of the accompaniment (#/jam) and the jam session (#/session), which redirect here. Text tabs «Один» (the band
// loops, you play alone: screens/jam.js mountSolo) and «С партнёром» (a partner trades turns with you: screens/session.js
// mountPartner). This shell owns the header, the tabs, the style packs (jam.json packs: pack tabs, the chosen pack's
// styles as a ruled list), «Настройки» (form, tempo, volume + the mode's own controls), the footer and Start. Form,
// style, tempo and volume are shared by both tabs and remembered in the store key `band`
// ({ form, style, vol, bpm: { [style]: n }, open, tab, variety, mode, format, partner, out, outOff }), seeded once from the
// old `jam` / `jamSession` keys (music/jam.js seedBand). Switching tabs while the band plays stops it.
// «Звук бэнда» (out: 'speakers' | 'piano', shown only while a MIDI output exists) and, on the piano, the instrument check
// (a two-bar test per instrument, «в колонки» per part = outOff): music/bandout.js; the modes take their backend from
// ctx.bandOut at Start.
import { h, ICON, themeButton, midiChip, trackFootH } from '../ui.js';
import { t, L } from '../i18n.js';
import { store } from '../store.js';
import { resolveStyle, defaultStyle, packOf, seedBand, voiceFor } from '../music/jam.js';
import { createBandOut, playCheck, backendOf } from '../music/bandout.js';
import * as audio from '../music/audio.js';
import { midiState, onMidiState, sendNote, sendCC, sendProgram, silence, bandLock } from '../music/midi.js';
import { mountSolo, VOL } from './jam.js';
import { mountPartner } from './session.js';

const TABS = ['solo', 'partner'];
const MIDI = { state: midiState, sendNote, sendCC, sendProgram, silence, bandLock };
// the instrument check: a row per part (outOff names), its test buttons (bandout.js CHECKS)
const CHECK_ROWS = [['bass', ['bass'], ['bass']], ['chords', ['organ', 'guitar', 'vibes'], ['comp', 'pad']], ['partner', ['sax', 'clarinet'], ['partner']], ['drums', ['drums', 'brushes'], ['drums']]];

/** The stored band choices; the first call on a profile without them reads the old two screens' keys once. */
export function loadBand() {
  const b = store.get('band', null);
  if (b && typeof b === 'object' && !Array.isArray(b)) return b;
  const seeded = seedBand(store.get('jam', null), store.get('jamSession', null));
  store.set('band', seeded);
  return seeded;
}
/** Merge into the stored band choices. */
export function saveBand(patch) { const b = { ...loadBand(), ...patch }; store.set('band', b); return b; }

/** jam = content/jam.json, forms = { id: form } (every id of jam.forms), patterns = the styles' patterns, fid = the form,
 *  melody / ending / licks = what the partner mode needs (see session.js). Returns the cleanup function. */
export function renderBand(root, { jam, forms, patterns, fid, melody, ending, licks }) {
  const styles = jam.styles.map((s) => resolveStyle(s, patterns, jam.grooves));
  const packs = jam.packs || [{ id: 'all', title: { ru: '', en: '' }, styles: styles.map((s) => s.id) }];
  const form = forms[fid];
  let band = loadBand();
  const styleOk = (id) => styles.some((s) => s.id === id);
  // the stored style holds while the form is the stored one; a new form starts with its default style
  const styleId = band.form === fid && styleOk(band.style) ? band.style : defaultStyle(form);
  const st = {
    style: styles.find((s) => s.id === styleId) || styles[0],
    vol: Math.max(1, Math.min(5, band.vol || 3)),
    bpm: { ...(band.bpm || {}) },
    open: !!band.open,
    tab: TABS.includes(band.tab) ? band.tab : 'solo'
  };
  let viewPack = packOf(packs, st.style.id);
  const bpmOf = () => st.bpm[st.style.id] || st.style.tempo;
  const save = (patch = {}) => { band = saveBand({ form: fid, style: st.style.id, vol: st.vol, bpm: st.bpm, open: st.open, tab: st.tab, ...patch }); };
  save();

  // ---------- layout ----------
  const header = h('header.top', null,
    h('a.iconbtn', { href: '#/play', 'aria-label': t('back'), title: t('back'), html: ICON.back }),
    h('div.titles', null, h('span.kicker', null, t('jamKicker')), h('span.title', null, `${t('bandTitle')} · ${L(form.title)}`)),
    h('div.grow'), midiChip(), themeButton());

  // a change of a shared setting: refused while the solo band plays (its controls are disabled), else it stops the partner mode
  const guard = () => { if (!mode || !mode.running()) return true; if (mode.locks) return false; mode.halt(); return true; };
  const lockable = []; // the form, the tempo (and every pack / style button)

  // «Один» / «С партнёром»: text tabs
  const tabBar = h('div.seg.big.btabs', { role: 'tablist', 'aria-label': t('bandHow') },
    ...TABS.map((v) => h('button', { type: 'button', role: 'tab', 'data-v': v, 'aria-selected': String(v === st.tab), onclick: () => setTab(v) }, t(v === 'solo' ? 'bandSolo' : 'bandPartner'))));

  // the style packs: pack tabs, the chosen pack's styles under them (a ruled list, the selected one ink)
  const packBar = h('div.bpacks', { role: 'tablist', 'aria-label': t('bandPacks') });
  const styleList = h('ul.bstyles', { 'aria-label': t('jamStyle') });
  function paintPacks() {
    packBar.replaceChildren(...packs.map((p) => {
      return h('button', { type: 'button', role: 'tab', 'data-v': p.id, 'aria-selected': String(p === viewPack), onclick: () => pickPack(p) }, L(p.title));
    }));
    styleList.replaceChildren(...viewPack.styles.map((id) => styles.find((s) => s.id === id)).filter(Boolean).map((s) => {
      const b = h('button.bstyle', { type: 'button', 'data-v': s.id, 'aria-pressed': String(s === st.style), onclick: () => pickStyle(s.id) },
        h('b.bsname', null, L(s.title)), s.does ? h('span.bsdoes', null, L(s.does)) : null);
      return h('li', null, b);
    }));
    styleNote.textContent = st.style.does ? L(st.style.does) : '';
    paintLocks();
  }
  function pickPack(p) {
    if (p === viewPack) return;
    if (!p.styles.includes(st.style.id) && !guard()) return;
    viewPack = p;
    if (!p.styles.includes(st.style.id)) setStyle(p.styles[0]); else paintPacks();
  }
  function pickStyle(id) {
    if (id === st.style.id || !guard()) return;
    setStyle(id);
  }
  function setStyle(id) {
    st.style = styles.find((s) => s.id === id) || st.style; viewPack = packOf(packs, st.style.id);
    save(); paintPacks(); paintBpm(); if (mode) mode.changed();
  }
  // a short window (app.css): the styles stand in one row after the packs, the chosen style's line under them
  const styleNote = h('p.bsnote');
  const styleBox = h('div.bstylebox', null, packBar, styleList, styleNote);

  // «Настройки»: form, tempo, volume, then the mode's own controls
  const formSel = h('select.jamform', { 'aria-label': t('jamForm'), onchange: () => {
    if (!guard()) { formSel.value = fid; return; }
    const nf = formSel.value;
    saveBand({ form: nf, style: defaultStyle(forms[nf]) });
    location.replace(`#/band/${nf}`); // the route renders the new form (no new history entry)
  } }, ...jam.forms.filter((id) => forms[id]).map((id) => h('option', { value: id, selected: id === fid }, L(forms[id].title))));
  lockable.push(formSel);
  const bpmOut = h('output.bpm');
  const slower = h('button', { type: 'button', 'aria-label': t('slower'), onclick: () => setBpm(bpmOf() - 4) }, '−');
  const faster = h('button', { type: 'button', 'aria-label': t('faster'), onclick: () => setBpm(bpmOf() + 4) }, '+');
  lockable.push(slower, faster);
  const tempoBox = h('div.stepper', null, slower, bpmOut, faster);
  const volOut = h('output.jamvol', { 'aria-live': 'polite' });
  const volBox = h('div.stepper.jamvolbox', { role: 'group', 'aria-label': t('jamVol') },
    h('button', { type: 'button', 'aria-label': t('jamVolDown'), onclick: () => setVol(st.vol - 1) }, '−'), volOut,
    h('button', { type: 'button', 'aria-label': t('jamVolUp'), onclick: () => setVol(st.vol + 1) }, '+'));
  const lab = (text, el) => h('div.jamctl', null, h('span.fvlabel', null, text), el);
  const setRow = h('div.jamrow');

  // «Звук бэнда: колонки / пианино» + (piano) the instrument check; only while a MIDI output exists
  const outOff = () => (Array.isArray(band.outOff) ? band.outOff : []);
  const outTabs = h('div.bpacks.bouttabs', { role: 'tablist', 'aria-label': t('bandOut') },
    ...['speakers', 'piano'].map((v) => h('button', { type: 'button', role: 'tab', 'data-v': v, onclick: () => setOut(v) }, t(v === 'piano' ? 'bandOutPiano' : 'bandOutSpk'))));
  const chkRows = CHECK_ROWS.map(([row, ids, parts]) => {
    const off = h('button.boff', { type: 'button', 'data-parts': parts.join(' '), onclick: () => toggleOff(parts) }, t('bandToSpk'));
    const btns = ids.map((id) => h('button.bchk', { type: 'button', 'data-v': id, onclick: (e) => check(id, e.currentTarget) }, t('bandChk_' + id)));
    return h('div.bchkrow', null, h('span.bchkpart', null, t('bandPart_' + row)), h('div.bchkbtns', null, ...btns), off);
  });
  const chkBox = h('div.bchkbox', null, h('span.fvlabel', null, t('bandCheck')), h('p.muted.bchknote', null, t('bandCheckNote')), ...chkRows);
  const outBox = h('div.jamctl.boutbox', null, h('span.fvlabel', null, t('bandOut')), outTabs, chkBox);
  function paintOut() {
    const can = !!midiState().canPlay, cur = backendOf(band.out, can);
    outBox.hidden = !can;
    outTabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.v === cur)));
    chkBox.hidden = cur !== 'piano';
    chkRows.forEach((r) => { const b = r.querySelector('.boff'); b.setAttribute('aria-pressed', String(b.dataset.parts.split(' ').every((p) => outOff().includes(p)))); });
  }
  const stopBand = () => { if (mode && mode.running()) mode.halt(); };
  function setOut(v) {
    if (v === backendOf(band.out, !!midiState().canPlay)) return;
    stopBand(); save({ out: v }); paintOut();
  }
  function toggleOff(parts) {
    stopBand();
    const has = parts.every((p) => outOff().includes(p));
    save({ outOff: has ? outOff().filter((p) => !parts.includes(p)) : [...new Set([...outOff(), ...parts])] });
    paintOut();
  }
  let chkTimer = 0;
  function check(id, btn) {
    stopBand();
    const p = playCheck(id, { midi: MIDI, grooves: jam.grooves || {}, vg: VOL[st.vol - 1] });
    if (!p) return;
    chkBox.querySelectorAll('.bchk').forEach((b) => b.classList.toggle('now', b === btn));
    const end = p.notes.reduce((a, n) => Math.max(a, n.at + n.dur), 0);
    clearTimeout(chkTimer); chkTimer = setTimeout(() => btn.classList.remove('now'), 150 + end * 1000);
  }
  const offMidi = onMidiState(() => paintOut());
  // the backend of a run (the mode calls it at Start); kept to follow the volume
  let curOut = null;
  const bandOut = (setup) => (curOut = createBandOut({ band, setup, audio, midi: MIDI, voiceFor, vg: VOL[st.vol - 1] }));
  const shared = [lab(t('jamForm'), formSel), lab(t('jamTempo'), tempoBox), lab(t('jamVol'), volBox)];
  const setBox = h('details.jamset', { open: st.open, ontoggle: () => { st.open = setBox.open; save(); } }, h('summary', null, t('settings')), setRow);

  const body = h('div.bandbody');
  const panel = h('section.panel.formpanel.jampanel.bandpanel', null, tabBar, styleBox, setBox, body);
  const kbEl = h('div');
  const kbPanel = h('section.panel.kbpanel', null, kbEl);
  const footHint = h('span.foothint');
  const primary = h('button.btn.accent.xl', { type: 'button', onclick: () => mode && mode.toggle() });
  const footer = h('footer.actions', null, footHint, h('div.grow'), primary);
  const screen = h('div.exscreen.formscreen.jamscreen.bandscreen', null, header, h('main.ex', null, panel, kbPanel), footer);
  root.replaceChildren(screen);
  const footRO = trackFootH(screen, footer);

  function paintBpm() { bpmOut.innerHTML = `♩ ${bpmOf()}`; }
  function setBpm(v) { if (!guard()) return; st.bpm[st.style.id] = Math.max(40, Math.min(200, Math.round(v))); save(); paintBpm(); if (mode) mode.changed(); }
  function setVol(v) { st.vol = Math.max(1, Math.min(5, v)); save(); volOut.textContent = `${st.vol} / 5`; if (curOut) curOut.setVol(VOL[st.vol - 1]); } // the volume follows at once, also while playing
  function paintPrimary(run) { primary.innerHTML = run ? ICON.stop + `<span>${t('stop')}</span>` : ICON.play + `<span>${t('play')}</span>`; }
  function paintLocks() { const off = !!(mode && mode.locks && mode.running()); [...lockable, ...styleBox.querySelectorAll('button')].forEach((el) => { el.disabled = off; }); }

  // ---------- the two modes ----------
  let mode = null;
  const ctx = {
    st, bpmOf, jam, forms, form, fid, melody, ending, licks,
    get band() { return band; },
    bandOut,
    save: (patch) => save(patch),
    body, kbEl, panel, header, footer, kbPanel,
    setHint: (text) => { footHint.textContent = text; },
    onRun: (run) => { screen.classList.toggle('playing', run); paintPrimary(run); paintLocks(); }
  };
  function mount() {
    screen.classList.toggle('sessionscreen', st.tab === 'partner');
    panel.classList.toggle('sesspanel', st.tab === 'partner');
    // the styles and «Настройки» where each old screen had them: above the strip when alone; with a partner the stage,
    // the formats and the turn strip come first (the jam session kept its style under «Настройки»)
    if (st.tab === 'partner') panel.replaceChildren(tabBar, body, styleBox, setBox); else panel.replaceChildren(tabBar, styleBox, setBox, body);
    kbEl.replaceChildren();
    mode = (st.tab === 'partner' ? mountPartner : mountSolo)(ctx);
    setRow.replaceChildren(...shared, ...mode.settings, outBox);
    paintPrimary(false); paintLocks();
  }
  function setTab(v) {
    if (v === st.tab) return;
    if (mode) { mode.destroy(); mode = null; } // a running band stops
    st.tab = v; save();
    tabBar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.v === v)));
    mount();
  }

  const onKey = (e) => { if (e.code === 'Space' && !(e.target.closest && e.target.closest('input,select,textarea,summary,button'))) { e.preventDefault(); if (mode) mode.toggle(); } };
  document.addEventListener('keydown', onKey);

  paintPacks(); paintBpm(); setVol(st.vol); mount();

  return () => {
    if (mode) { mode.destroy(); mode = null; }
    if (footRO) footRO.disconnect();
    offMidi(); clearTimeout(chkTimer);
    document.removeEventListener('keydown', onKey);
    header.querySelectorAll('.chip').forEach((c) => c._cleanup && c._cleanup());
  };
}
