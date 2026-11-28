// Step ribbon: one row of a phrase's steps in playing order under the keyboard, «1 ми♭ п.2 → 2 ми п.3 → …» (the lick and
// question-and-answer screens). The keys show only now + next; the ribbon shows the whole order. Ink rules, the current
// step on --hot; a click on a step calls onPick(i). On a phone the row scrolls sideways and keeps the current step in view.
// The steps come from phraseSteps (lickfb.js, DOM-free). runSteps drives «Показать»: the phrase once on the audio clock.
import { t } from '../i18n.js';

/** el: an empty element; onPick(i): a step was clicked. → { set(steps), setCurrent(i), mark(i, cls|null) }
 *  steps = [{ name, f }] (name already in the user's naming mode, '' = none; f = finger or null); cls = 'bad' | 'ok'. */
export function createStepRibbon(el, { onPick } = {}) {
  el.classList.add('ribbon');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', t('ribbonAria'));
  let btns = [], cur = -1;

  function set(steps) {
    btns = []; cur = -1;
    const kids = [];
    steps.forEach((s, i) => {
      if (i) { const a = document.createElement('span'); a.className = 'rarr'; a.setAttribute('aria-hidden', 'true'); a.textContent = '→'; kids.push(a); }
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'rstep';
      const n = document.createElement('b'); n.className = 'rn'; n.textContent = String(i + 1); b.append(n);
      if (s.name) { const nm = document.createElement('span'); nm.className = 'rnm'; nm.textContent = s.name; b.append(nm); }
      if (s.f) { const f = document.createElement('small'); f.textContent = t('fingerAbbr') + s.f; b.append(f); }
      b.setAttribute('aria-label', [t('ribbonStep').replace('{i}', i + 1), s.name, s.f ? `${t('fingerW')} ${s.f}` : ''].filter(Boolean).join(', '));
      b.addEventListener('click', () => { if (onPick) onPick(i); });
      btns.push(b); kids.push(b);
    });
    el.replaceChildren(...kids);
  }

  /** the step now: on --hot, scrolled into view inside the row (never scrolls the page) */
  function setCurrent(i) {
    btns.forEach((b, k) => { b.classList.toggle('cur', k === i); if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
    cur = i;
    const b = btns[i];
    if (!b || el.scrollWidth <= el.clientWidth + 1) return;
    const x = b.offsetLeft, vw = el.clientWidth; // .ribbon is position: relative, so this is from the row's own left edge
    if (x >= el.scrollLeft + 8 && x + b.offsetWidth <= el.scrollLeft + vw - 8) return; // already in view
    el.scrollLeft = Math.max(0, x - vw * 0.3);
  }

  function mark(i, cls) {
    const b = btns[i]; if (!b) return;
    b.classList.remove('bad', 'ok');
    if (cls) b.classList.add(cls);
  }

  return { set, setCurrent, mark, current: () => cur };
}

/** «Показать»: times = the audio-clock time of each step (ascending), end = when the last note ends, now() = the audio
 *  clock. onStep(i) when the step sounding changes (-1 before the first), onDone() once after the end. → stop() */
export function runSteps(times, end, now, onStep, onDone) {
  let k = -2, raf = 0, live = true;
  const frame = () => {
    if (!live) return;
    const T = now();
    let i = -1; while (i + 1 < times.length && times[i + 1] <= T) i++;
    if (i !== k) { k = i; onStep(i); }
    if (T > end) { live = false; onDone(); return; }
    raf = requestAnimationFrame(frame);
  };
  frame();
  return () => { live = false; cancelAnimationFrame(raf); };
}
