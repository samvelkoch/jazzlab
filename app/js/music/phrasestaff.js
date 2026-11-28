// The optional staff of a phrase («Ноты»), on the lick and question-and-answer screens: a text toggle next to «Показать»
// and a treble-staff panel between the text and the keys with the phrase the learner plays (its two bars, rhythm, fingers,
// note names per settings.names). Off by default; the choice is one setting for both screens, settings.phraseStaff.
// The screen says where the staff may show (setAllowed: never in a stage that trains the ear) and moves its cursor with
// the ribbon (setStep(k), k = the ribbon's step). The notes → staff shape is phraseToStaff (lickfb.js, DOM-free).
import { h } from '../ui.js';
import { t } from '../i18n.js';
import { store } from '../store.js';
import { createStaff } from './staff.js';
import { phraseToStaff } from './lickfb.js';

const KEY = 'phraseStaff';
const isOn = () => !!store.get('settings', {})[KEY];

/** names: the staff's naming mode (nameMode(settings, 'key')); onPick(k): a note on the staff was clicked (k = its step).
 *  → { panel, btn, set(notes, spell), setAllowed(bool), setStep(k), wrong(m), clearWrong(), mark(k, cls), clearMarks() } */
export function createPhraseStaff({ names, onPick } = {}) {
  let on = isOn(), allowed = false, staff = null, at = [], cur = -1;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'staff'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', t('phraseStaffAria'));
  const wrap = h('div.pstaffwrap', null, svg);
  const panel = h('section.panel.pstaff', null, wrap);
  const btn = h('button.notesbtn', { type: 'button', title: t('phraseStaffTitle'), 'aria-pressed': String(on), onclick: toggle }, t('phraseStaff'));

  function toggle() {
    on = !on;
    store.set('settings', { ...store.get('settings', {}), [KEY]: on });
    btn.setAttribute('aria-pressed', String(on));
    paint();
  }
  function paint() {
    panel.hidden = !(on && allowed);
    if (!panel.hidden) follow(false);
  }
  /** a phone: the staff scrolls sideways, keep the cursor in view (~35% from the left edge) */
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  function follow(smooth = true) {
    if (!staff || cur < 0 || wrap.scrollWidth <= wrap.clientWidth + 1) return;
    const b = staff.bandRect(), r = wrap.getBoundingClientRect(), x = b.left - r.left, vw = wrap.clientWidth;
    if (x >= vw * 0.1 && b.right - r.left <= vw * 0.6) return;
    wrap.scrollTo({ left: Math.max(0, wrap.scrollLeft + x - vw * 0.35), behavior: smooth && !calm.matches ? 'smooth' : 'auto' });
  }

  return {
    panel, btn,
    /** the phrase: notes = lick notes, spell(note) = its spelled pitch (the keys' and the ribbon's spelling) */
    set(notes, spell) {
      const r = phraseToStaff(notes, spell);
      at = r.at; cur = -1;
      staff = createStaff(svg, r.ex, { names, staves: 't', onPick: (i) => { const k = at.indexOf(i); if (k >= 0 && onPick) onPick(k); } });
    },
    setAllowed(v) { allowed = !!v; paint(); },
    setStep(k) {
      if (!staff || at[k] === undefined) return;
      if (k !== cur) staff.clearWrong();
      cur = k; staff.setCursor(at[k]);
      if (!panel.hidden) follow();
    },
    wrong(m) { if (staff) staff.wrong(m); },
    clearWrong() { if (staff) staff.clearWrong(); },
    mark(k, cls) { if (staff && at[k] !== undefined) staff.mark(at[k], cls); },
    clearMarks() { if (staff) staff.clearMarks(); }
  };
}
