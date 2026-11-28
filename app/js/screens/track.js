// Track screen (the home screen) «Путь»: a poster (one yellow «Продолжить» block over the endless queue of next.js,
// «Дальше по пути», where you are on the path) and, beside it, three tabs: the path cut into steps, every exercise by section, progress panels. The path tab lists
// the course's chapters (blues → bossa → standards) as rows around the shown chapter's steps.
import { h, ICON, themeButton, langSwitch, midiChip, navTabs } from '../ui.js';
import { diagFmt } from './diag.js';
import { homePlan } from '../next.js';
import { stepsOf, stepProgress, stepDone, stepLocked, currentStepIndex, pathComplete, pathProgress, concertOf, unlockedOf, withUnlocked, firstSentence,
  chaptersOf, chapterOpen, unlockedChaptersOf, withUnlockedChapter } from '../path.js';
import { t, L, plural } from '../i18n.js';
import { wikiIndex, factOfDay } from './wiki.js';
import { markTerms } from '../glossary.js';
import * as audio from '../music/audio.js';
import { toMidi } from '../music/notes.js';
import { miniSvg } from '../music/minikb.js';
import { historyPanel, dataPanel, todayLine } from './history.js';
import { store, progress, exProgress, itemDone, practiceSeconds, reviews, dueReviews, longTerm, noteContinue } from '../store.js';

const fmtTime = (sec) => { const m = Math.round(sec / 60); return m < 60 ? `${m} ${t('min')}` : `${Math.floor(m / 60)}${t('h')} ${m % 60}${t('min')}`; };
const fill = (s, v) => Object.entries(v).reduce((a, [k, x]) => a.split(`{${k}}`).join(String(x)), s);
const p2 = (n) => String(n).padStart(2, '0');
// the chosen right-column tab, per browser session
const TABS = ['path', 'all', 'prog'];
const tabOf = () => { try { const v = sessionStorage.getItem('homeTab'); return TABS.includes(v) ? v : 'path'; } catch (e) { return 'path'; } };
const setTabOf = (v) => { try { sessionStorage.setItem('homeTab', v); } catch (e) { /* no storage: the default next time */ } };
// the other tracks' raw JSON (steps, items), fetched once for the chapter rows and the «due in other tracks» lines
const tracksBase = new URL('../../../content/tracks/', import.meta.url);
const otherTracks = {};
const trackJson = (id) => (otherTracks[id] = otherTracks[id] || fetch(new URL(`${id}.json`, tracksBase)).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }));

/** The form the accompaniment opens for a track: the first item's form (directly, or through its solo / melody). */
export const jamFormOf = (model) => Object.values(model.track.items).map((it) => it.form || (it.solo && model.solos[it.solo] && model.solos[it.solo].form) || (it.melody && model.melodies[it.melody] && model.melodies[it.melody].form)).find(Boolean) || null;

/** A chapter's one-line pitch: the first sentence of its `about`, without a short «…:» lead-in (an old «Goal:»). */
const pitchOf = (about) => { const s = firstSentence(L(about)).replace(/^[^:.]{1,20}:\s*/, ''); return s.charAt(0).toUpperCase() + s.slice(1); };

/** A check-up is due when there is none yet or the newest one is older than `item.every` days (default 30). */
export function diagDue(item, now = new Date()) {
  const last = store.get('diag', [])[0];
  if (!last) return true;
  return (now - new Date(last.date)) / 86400000 >= ((item && item.every) || 30);
}

/** The stage where the learner stopped on an item, as its label, or '' (no stages, or not started). Each kind keeps
 *  its stage its own way: the screen's last chosen stage (lickStage / melStage / qaStage / formStage:<id>), else the
 *  first stage not passed; a written exercise or a pattern keeps its passed stages under the exercise id. */
export function stageLabel(item, prog) {
  if (!item) return '';
  const p = prog[item.id] || null;
  const saved = (key, list, label) => {
    const v = store.get(key + item.id, null);
    if (list.includes(v)) return t(label + v);
    if (!p || !p.stages) return '';
    const s = list.find((x) => !p.stages[x]);
    return s && list.some((x) => p.stages[x]) ? t(label + s) : '';
  };
  if (item.kind === 'lick') return saved('lickStage:', ['rhythm', 'notes', 'echo'], 'lq_');
  if (item.kind === 'melody') return saved('melStage:', ['echo', 'fingers', 'memory'], 'lk_');
  if (item.kind === 'qa') return saved('qaStage:', ['ear', 'answer', 'vary', 'own'], 'qa_');
  if (item.kind === 'form') return saved('formStage:', ['notes', 'tempo'], 'fvSt_');
  if (item.kind === 'exercise' || item.kind === 'pattern') {
    const e = item.kind === 'exercise' ? exProgress(item.ex) : exProgress(item.id);
    const list = item.kind === 'pattern' ? ['rhythm', 'notes', 'tempo', 'memory'] : ['notes', 'tempo', 'memory'];
    if (!list.some((x) => e.stages[x])) return '';
    const s = list.find((x) => !e.stages[x]);
    return s ? t('st' + s.charAt(0).toUpperCase() + s.slice(1)) : '';
  }
  return '';
}

export async function renderTrack(root, { model, index, rerender }) {
  const { track, items } = model;
  const melodies = model.melodies || {};
  const prog = progress(), rev = reviews();
  // a melody item's phrases with 3+ clean echo repeats: [learned, total]
  const melPhrases = (id) => { const m = melodies[items[id].melody], echo = (prog[id] && prog[id].echo) || {}; const n = m ? m.phrases.length : 0; return [m ? m.phrases.filter((_, i) => (echo[i] || 0) >= 3).length : 0, n]; };
  const done = (id) => !!items[id] && itemDone(items[id], prog[id]); // a pattern needs «by heart» (see store.js)
  // the endless queue (next.js): what «Продолжить» opens and «Дальше по пути»; reviews due in this track
  const plan = await homePlan(track.id).catch(() => ({ target: null, list: [], scope: null }));
  const target = plan.target;
  const dueHere = dueReviews().filter((id) => items[id]);
  const diagDueIds = track.sections.flatMap((s) => s.items).filter((id) => items[id].kind === 'diag' && diagDue(items[id])).slice(0, 1);
  const order = track.sections.flatMap((s) => s.items);
  const doneCount = order.filter(done).length;
  const longCount = order.filter((id) => longTerm(rev[id])).length;
  const diagList = store.get('diag', []), lastDiag = diagList[0] || null;
  const diagId = order.find((id) => items[id].kind === 'diag');

  // ---- the path: steps, the current one, the soft locks ----
  const steps = stepsOf(track).map((s) => ({ ...s, items: s.items.filter((id) => items[id]) }));
  const curK = currentStepIndex(steps, done);
  const complete = pathComplete(steps, done);
  const total = pathProgress(steps, done);
  const settings = store.get('settings', {});
  const unlocked = new Set(unlockedOf(settings, track.id));
  const stepTitle = (s) => L(s.title) || L(track.title);
  // the one item the primary block opens; the yellow «сейчас» row is that item when the path shows it open
  // (the current step or one opened ahead), else the first new item of the queue shown open (a review in a finished
  // step is not drawn on the path's open steps)
  const nextId = target ? target.id : null;
  const stepOfId = {}; steps.forEach((s, k) => s.items.forEach((id) => { stepOfId[id] = k; }));
  const openByDefault = (k) => k === curK || (k > curK && unlocked.has(steps[k].id));
  const shownOpen = (id) => id in stepOfId && openByDefault(stepOfId[id]);
  const nowId = nextId && shownOpen(nextId) ? nextId : (plan.list.find((e) => !e.review && shownOpen(e.id)) || {}).id || null;

  const header = h('header.top', null,
    h('div.brand', { role: 'img', 'aria-label': 'Jazzlab' }, h('span.brandname', { 'aria-hidden': 'true' }, 'jazz', h('span.key'), 'lab')),
    navTabs('course'),
    h('div.grow'), midiChip(), langSwitch(rerender),
    h('a.iconbtn.helpbtn', { href: '#/help', 'aria-label': t('helpTitle'), title: t('helpTitle'), html: ICON.help }), themeButton());

  // ---- chapters: each one's steps, progress and whether it is open (a chapter that cannot load counts as open) ----
  const chapters = chaptersOf(index);
  const raws = await Promise.all(chapters.map((c) => (c.id === track.id ? Promise.resolve(track) : trackJson(c.id).catch(() => null))));
  const unlockedCh = unlockedChaptersOf(settings);
  const chap = chapters.map((c, i) => {
    const raw = raws[i];
    if (!raw) return { c, raw: null };
    const isCur = c.id === track.id;
    const dn = isCur ? done : (id) => !!(raw.items && raw.items[id]) && itemDone(raw.items[id], prog[id]);
    const st2 = isCur ? steps : stepsOf(raw).map((s) => ({ ...s, items: s.items.filter((id) => raw.items && raw.items[id]) }));
    return { c, raw, done: dn, steps: st2, total: pathProgress(st2, dn), complete: pathComplete(st2, dn), progress: st2.some((s) => s.items.some(dn)) };
  });
  chap.forEach((x) => {
    const rule = x.c.opensAfter, prev = rule ? chap.find((y) => y.c.id === rule.track) : null;
    x.open = !x.raw || chapterOpen(rule, prev && prev.steps, prev ? prev.done : () => false, x.progress, unlockedCh.includes(x.c.id));
  });
  const curChap = chap.find((x) => x.c.id === track.id) || null;

  // ---- item state (one word) and the details line of the old cards ----
  const status = (id) => {
    if (id === nowId || diagDueIds.includes(id)) return 'now'; // a due check-up is only listed in «Все упражнения»
    if (dueHere.includes(id)) return 'review';
    if (done(id)) return 'done';
    return prog[id] || (items[id].kind === 'exercise' && prog[items[id].ex]) ? 'meh' : 'none';
  };
  const stateWord = (id, s) => ({ done: items[id].kind === 'perform' ? t('recordedW') : t('pPassed'), now: t('now'), review: t('pReview'), meh: t('inProgress'), none: '' }[s]);
  const meta = (id) => {
    const p = prog[id] || {}, it = items[id];
    if (it.kind === 'drill' && p.best) return `${Math.round(p.best.acc * 100)}% · ${(p.best.avgMs / 1000).toFixed(1)} ${t('sec')}`;
    if (it.kind === 'ear' && typeof p.best === 'number') return `${Math.round(p.best * 100)}%`;
    if (it.kind === 'form' && p.choruses) return `${p.cleanChoruses || 0} ${t('fCleanOf')} ${p.choruses} · ${t('bestStreak')} ${p.bestStreak || 0}`;
    if (it.kind === 'form' && !done(id) && p.stages && p.stages.notes) return `${t('stagesW')} 1/2`; // stage «Ноты» passed, no chorus in tempo yet
    if (it.kind === 'lick' && !done(id) && p.stages) { const n = ['rhythm', 'notes'].filter((s) => p.stages[s]).length; return n ? `${t('stagesW')} ${n}/3` : ''; }
    if (it.kind === 'melody' && !done(id)) { const [n, all] = melPhrases(id); return p.echo ? t('melEchoMeta').replace('{n}', n).replace('{m}', all) : ''; }
    if (it.kind === 'perform' && p.runs) return `${p.runs} ${plural(p.runs, 'perfRecs')} · ${t('perfBest')} ${p.bestPct || 0}%`;
    if (it.kind === 'diag' && lastDiag) return `${t('dgLastW')}: ${new Date(lastDiag.date).toLocaleDateString()}`;
    if (it.kind === 'pattern' && p.stages) { const n = ['rhythm', 'notes', 'tempo', 'memory'].filter((s) => p.stages[s]).length; return n ? `${t('stagesW')} ${n}/4` : ''; }
    // an exercise item keeps its stages under the exercise id (the item only gets `done`); no rhythm stage here
    if (it.kind === 'exercise' && !done(id)) { const e = prog[it.ex]; const n = e && e.stages ? ['notes', 'tempo', 'memory'].filter((s) => e.stages[s]).length : 0; return n ? `${t('stagesW')} ${n}/3` : ''; }
    return '';
  };
  const wiki = await wikiIndex().catch(() => null);
  const wikiOf = (it) => (it.kind === 'melody' && wiki && wiki.tunes && wiki.tunes[it.melody]) || null;

  // ---- one item row on the path: [number · title + one line] is the link; the state and «Зачем» sit beside it ----
  let uid = 0;
  const itemRow = (id, n, concert) => {
    const it = items[id], s = status(id);
    const line = it.does || firstSentence(it.about);
    const rest = it.does ? it.about : it.about.slice(firstSentence(it.about).length).trim();
    const r = rev[id];
    const metaLine = [meta(id), r && !dueHere.includes(id) && r.due ? `${t('nextReview')} ${new Date(r.due).toLocaleDateString()}` : ''].filter(Boolean).join(' · ');
    const art = wikiOf(it);
    const word = stateWord(id, s);
    const link = h('a.plink', { href: it.href },
      h('span.pn', { 'aria-hidden': 'true' }, concert ? '★' : String(n)),
      h('span.pitembody', null,
        h('span.ptitle', null, concert ? `${t('pConcert')}: ` : null, markTerms(it.title, undefined, 'span')),
        line ? h('span.pline', null, markTerms(line, undefined, 'span')) : null));
    const side = h('div.pside', null, word ? h('span.pstate', null, word) : null);
    const kids = [link, side];
    if (rest || metaLine || art) {
      const bid = `why-${track.id}-${++uid}`;
      const body = h('div.pwhybody', { id: bid, hidden: true });
      let built = false;
      const btn = h('button.pwhy', { type: 'button', 'aria-expanded': 'false', 'aria-controls': bid, onclick: () => {
        const open = btn.getAttribute('aria-expanded') !== 'true';
        if (open && !built) {
          built = true;
          body.append(...[rest ? h('p', null, markTerms(rest)) : null, metaLine ? h('p.pmeta', null, metaLine) : null,
            art ? h('a.sklink', { href: `#/wiki/${art}` }, t('aboutTune')) : null].filter(Boolean));
        }
        btn.setAttribute('aria-expanded', String(open)); body.hidden = !open;
      } }, t('pWhy'));
      side.append(btn); kids.push(body);
    }
    return h('li.pitem' + (concert ? '.concert' : ''), { 'data-status': s }, ...kids);
  };

  // ---- a «Новое слово» card: not an exercise (no state, no number, never «now»); a row before its `before` item ----
  const listen = (groups) => {
    if (!audio.ensureAudio()) return; // inside the tap: unlocks and resumes the AudioContext
    audio.hush();
    const ms = groups.map((g) => g.map(toMidi)), all = ms.flat();
    // the sampled piano once its notes are loaded (a cold first tap would otherwise get the synth fallback)
    audio.preloadPiano(Math.min(...all), Math.max(...all)).then(() => {
      const t0 = audio.now() + 0.06;
      ms.forEach((g, i) => g.forEach((m) => audio.pianoNote(m, t0 + i * 0.5, i === ms.length - 1 ? 1.2 : 0.48, 0.5)));
    });
  };
  const wordRow = (w) => {
    const keys = Array.isArray(w.keys) ? w.keys.filter((g) => Array.isArray(g) && g.length) : [];
    return h('li.pword', null,
      h('span.pwcap', null, t('pNewWord')),
      h('div.pwbody', null,
        h('span.pwword', null, L(w.word)),
        h('span.pwtext', null, markTerms(L(w.text), undefined, 'button', [w.term, ...(w.covers || [])]),
          keys.length ? [' ', h('button.pwlisten', { type: 'button', onclick: () => listen(keys) }, t('pListen'))] : null),
        // optional `circle`: a tune of content/circle.json where the word can be seen on the circle of fifths
        w.circle ? h('a.pwcircle', { href: `#/circle/${w.circle}` }, t('circleSee')) : null),
      keys.length ? h('div.pwkb', { html: miniSvg(keys.flat()) }) : null);
  };

  // ---- one step: a heading whose button opens / closes it; rows are built on first open ----
  const stepNode = (s, k) => {
    const sd = stepDone(s, done), pr = stepProgress(s, done);
    const locked = !sd && stepLocked(steps, k, done, [...unlocked]);
    const kind = sd ? 'done' : k === curK ? 'cur' : locked ? 'lock' : 'open';
    const bid = `step-${track.id}-${s.id}`;
    const body = h('div.pstepbody', { id: bid });
    const m = sd ? `✓ ${fill(t('pOf'), { k: pr.total, n: pr.total })}` : kind === 'lock' ? `${pr.total} ${plural(pr.total, 'pExW')}` : fill(t('pOf'), { k: pr.done, n: pr.total });
    const btn = h('button.pstephead', { type: 'button', 'aria-controls': bid },
      h('span.pstepnum', null, p2(k + 1)), h('span.ptitle2', null, stepTitle(s)), h('span.pmeta2', null, m));
    const node = h('section.pstep', { 'data-kind': kind, 'aria-labelledby': bid + '-h' }, h('h3', { id: bid + '-h' }, btn), body);
    let built = false;
    const build = () => {
      if (built) return; built = true;
      if (kind === 'lock') {
        body.append(h('p.popen', null, L(s.goal) ? markTerms(L(s.goal)) : null, ' ',
          h('button.plinkbtn', { type: 'button', onclick: () => {
            store.set('settings', withUnlocked(store.get('settings', {}), track.id, s.id));
            unlocked.add(s.id);
            const fresh = stepNode(s, k); node.replaceWith(fresh);
            const b = fresh.querySelector('.pstephead'); if (b) b.focus();
          } }, t('pOpenAnyway'))));
        return;
      }
      const goal = kind === 'open' ? L(s.goal) : ''; // the current step's goal is on the poster
      if (goal) body.append(h('p.pgoal', null, markTerms(goal)));
      const words = Array.isArray(s.words) ? s.words : [];
      body.append(h('ol.pitems', null, ...s.items.flatMap((id, i) => [...words.filter((w) => w.before === id).map(wordRow),
        itemRow(id, i + 1, i === s.items.length - 1 && !s.synthetic && id === concertOf(s))])));
    };
    const set = (open) => { if (open) build(); btn.setAttribute('aria-expanded', String(open)); body.hidden = !open; };
    btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
    set(kind === 'cur' || kind === 'open');
    return node;
  };

  // ---- one chapter row: the shown one heads its steps; an open one is a link; a closed one opens a pitch + «open anyway» ----
  const chapLabel = (c) => `${fill(t('pChapter'), { k: c.chapter })} · ${L(c.title)}`;
  const chapMeta = (x) => (!x.raw ? '' : x.complete ? `✓ ${t('pChapDone')}` : fill(t('pOf'), { k: x.total.done, n: x.total.total }));
  const chapRow = (x) => {
    const { c } = x;
    if (c.id === track.id) return h('h2.pchap', { 'data-kind': 'cur' }, h('span.pchapt', null, chapLabel(c)), h('span.pmeta2', null, chapMeta(x)));
    if (x.open) return h('h2.pchap', { 'data-kind': 'open' }, h('a.pchapa', { href: `#/track/${c.id}`, onclick: () => store.set('settings', { ...store.get('settings', {}), chapter: c.id }) }, h('span.pchapt', null, chapLabel(c)), h('span.pmeta2', null, `${chapMeta(x)} →`)));
    const rule = c.opensAfter, n = p2(rule.step);
    const cap = rule.track === track.id ? fill(t('pChapAfter'), { n }) : fill(t('pChapAfterOf'), { n, g: t('pGen_' + rule.track) });
    const bid = `chap-${c.id}`;
    const body = h('div.pchapbody', { id: bid, hidden: true },
      h('p.popen', null, pitchOf(x.raw.about), ' ',
        h('button.plinkbtn', { type: 'button', onclick: () => {
          store.set('settings', { ...withUnlockedChapter(store.get('settings', {}), c.id), chapter: c.id });
          location.hash = `#/track/${c.id}`;
        } }, t('pOpenAnyway'))));
    const btn = h('button.pchapa', { type: 'button', 'aria-expanded': 'false', 'aria-controls': bid, onclick: () => {
      const open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(open)); body.hidden = !open;
    } }, h('span.pchapt', null, chapLabel(c)), h('span.pmeta2', null, cap));
    return h('div.pchapbox', { 'data-kind': 'lock' }, h('h2.pchap', { 'data-kind': 'lock' }, btn), body);
  };

  // free play (accompaniment, riffs, chords, reference) lives in «Играть»
  const playRow = h('a.pjam', { href: '#/play' }, `${t('pJam')} →`);

  const pathTab = () => {
    if (!curChap) return h('div.ppath', null, ...steps.map(stepNode), playRow);
    const before = chap.filter((x) => x.c.chapter < curChap.c.chapter), after = chap.filter((x) => x.c.chapter > curChap.c.chapter);
    return h('div.ppath', null, ...before.map(chapRow), chapRow(curChap), ...steps.map(stepNode), ...after.map(chapRow), playRow);
  };

  // ---- every exercise by section: compact ruled rows, title + state ----
  const allTab = () => h('div.pall', null, ...track.sections.map((sec) => h('section.psec', null,
    h('h2.psechead', null, h('span', null, L(sec.title)), h('span.pmeta2', null, `${sec.items.filter(done).length}/${sec.items.length}`)),
    h('ul.pcrows', null, ...sec.items.map((id) => {
      const s = status(id), word = stateWord(id, s);
      return h('li', { 'data-status': s }, h('a.pcrow', { href: items[id].href }, h('span.pctitle', null, markTerms(items[id].title, undefined, 'span')), word ? h('span.pstate', null, word) : null));
    })))));

  // ---- progress: skills, stats, history, goal, fact, data (ruled sections) ----
  const progTab = () => {
    const stats = h('section.panel.stats.two', null,
      h('div', null, h('b', null, String(doneCount), h('small', null, '/' + order.length)), h('span', null, t('itemsDone'))),
      h('div', null, h('b', null, fmtTime(practiceSeconds())), h('span', null, t('practiceTime'))));
    const lickIds = order.filter((id) => items[id].kind === 'lick');
    const lickDone = lickIds.filter(done).length;
    const melIds = order.filter((id) => items[id].kind === 'melody');
    const melSum = melIds.map(melPhrases).reduce((a, [n, m]) => [a[0] + n, a[1] + m], [0, 0]);
    const cleanRounds = order.filter((id) => items[id].kind === 'form').reduce((a, id) => a + ((prog[id] && prog[id].cleanChoruses) || 0), 0);
    const num = (v) => typeof v === 'number';
    const rhythmTxt = lastDiag && num(lastDiag.rhythmMs) ? [diagFmt.rhythm(lastDiag.rhythmMs), num(lastDiag.rhythmBias) ? diagFmt.bias(lastDiag.rhythmBias) : ''].filter(Boolean).join(' · ') : '—';
    const row = (label, value) => h('div.skrow', null, h('span', null, label), h('b', null, value));
    const skills = h('section.panel.skills', null,
      h('div.row', null, h('b.skhead', null, t('skillsTitle')), h('div.grow'), lastDiag ? h('small.muted', null, `${t('skMeasured')} ${new Date(lastDiag.date).toLocaleDateString()}`) : null),
      row(t('skRhythm'), rhythmTxt),
      row(t('skNames'), lastDiag && num(lastDiag.nameMs) ? diagFmt.names(lastDiag.nameMs) : '—'),
      row(t('skEar'), lastDiag && num(lastDiag.earAcc) ? diagFmt.pct(lastDiag.earAcc) : '—'),
      row(t('skChords'), lastDiag && num(lastDiag.chordAcc) ? diagFmt.pct(lastDiag.chordAcc) : '—'),
      !lastDiag && diagId ? h('a.sklink', { href: items[diagId].href }, t('skDoCheck') + ' →') : null,
      lickIds.length ? row(t('skLicks'), `${lickDone}/${lickIds.length}`) : null,
      melIds.length ? row(t('skMelody'), `${melSum[0]}/${melSum[1]}`) : null,
      row(t('skChoruses'), String(cleanRounds)),
      row(t('skRecs'), String(store.get('recordings', []).length)),
      row(t('longTermW'), String(longCount)));
    const goal = h('section.panel.tip', null, h('b.skhead', null, t('trackGoal')), h('p', null, markTerms(L(track.about))));
    // fact of the day: filled in when its article arrives; stays hidden if the reference cannot load
    const fact = h('section.panel.tip.factcard', { hidden: true });
    factOfDay().then((f) => {
      if (!f) return;
      fact.replaceChildren(h('b.skhead', null, t('factOfDay')), h('p', null, L(f.fact)),
        h('a.sklink', { href: `#/wiki/${f.article.id}` }, `${L(f.article.title)} →`));
      fact.hidden = false;
    }).catch(() => {});
    return h('div.pprog', null, skills, stats, historyPanel(), goal, fact, dataPanel());
  };

  // ---- the right column: text tabs, the chosen panel built on demand (built ones are kept) ----
  const panels = {}, builders = { path: pathTab, all: allTab, prog: progTab };
  const panelBox = h('div.ptabpanel', { role: 'tabpanel', id: `ptab-${track.id}` });
  let curTab = tabOf();
  const tabBtns = TABS.map((k) => h('button', { type: 'button', role: 'tab', id: `ptab-${track.id}-${k}`, 'aria-controls': `ptab-${track.id}`,
    onclick: () => { if (k !== curTab) { curTab = k; setTabOf(k); showTab(); } } }, t('pTab_' + k)));
  const showTab = () => {
    tabBtns.forEach((b, i) => { const on = TABS[i] === curTab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    panelBox.setAttribute('aria-labelledby', `ptab-${track.id}-${curTab}`);
    panels[curTab] = panels[curTab] || builders[curTab]();
    panelBox.replaceChildren(panels[curTab]);
  };
  const tabs = h('div.seg.big.ptabs', { role: 'tablist', 'aria-label': t('pTabsAria'), onkeydown: (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const k = (TABS.indexOf(curTab) + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
    curTab = TABS[k]; setTabOf(curTab); showTab(); tabBtns[k].focus();
  } }, ...tabBtns);
  showTab();

  // ---- the poster: the one primary block, «Дальше по пути», where you are on the path ----
  const st = steps[curK];
  const segs = h('div.psegs', { 'aria-hidden': 'true', style: `--n: ${steps.length}` }, ...steps.map((s, k) => {
    const pr = stepProgress(s, done);
    const f = stepDone(s, done) ? 100 : k === curK ? Math.round((pr.done / Math.max(1, pr.total)) * 100) : 0;
    return h('i', { style: `--fill: ${f}%` });
  }));
  // ---- the one primary block: «Продолжить» -> the target (homePlan: warm-up review, the item left unfinished, the head) ----
  const chapTitle = (cid) => { const c = chapters.find((x) => x.id === cid); return c ? L(c.title) : L(track.title); };
  const stepCap = (e) => {
    const k = plan.scope ? plan.scope.chapters.findIndex((c) => c.id === e.chapter) : -1;
    const raw = k >= 0 ? plan.scope.raws[k] : null;
    const st2 = raw ? stepsOf(raw) : [];
    const j = st2.findIndex((x) => x.items.includes(e.id));
    return j >= 0 && !st2[j].synthetic ? `${chapTitle(e.chapter)} · ${fill(t('pStepOf'), { k: j + 1, n: st2.length })}` : chapTitle(e.chapter);
  };
  const reviewWord = (e) => t(e.early ? 'pReviewEarly' : 'reviewW');
  const fresh = !Object.keys(prog).length;
  const stop = target ? (target.review ? reviewWord(target) : (() => { const l = stageLabel(target.item, prog); return l ? fill(t('pStoppedAt'), { s: l }) : ''; })()) : '';
  const go = target ? h('a.hot.pcont', { href: target.item.href, onclick: () => noteContinue() },
    h('span.cap', null, stepCap(target)),
    h('span.pcontword', null, fresh ? t('pStart') : t('pContinue')),
    h('span.pcontex', null, markTerms(target.item.title, undefined, 'span')),
    stop ? h('span.pcontstop', null, stop) : null) : null;
  // «Дальше по пути»: the next 3 of the queue, title and its one line; reviews marked
  const upList = plan.list.length ? h('section.pup', { 'aria-label': t('pUpNext') },
    h('div.cap', null, t('pUpNext')),
    h('ol.puprows', null, ...plan.list.map((e, i) => h('li', null,
      h('a.puprow', { href: e.item.href },
        h('span.pupn', { 'aria-hidden': 'true' }, String(i + 1)),
        h('span.pupbody', null,
          e.review ? h('span.puptag', null, reviewWord(e)) : null,
          h('span.puptitle', null, markTerms(e.item.title, undefined, 'span')),
          e.item.does || e.item.about ? h('span.pupline', null, markTerms(e.item.does || firstSentence(e.item.about), undefined, 'span')) : null)))))) : null;
  // reviews due in the other ready tracks: one line each, filled in when their track files arrive (silent on failure)
  const others = h('div.todayothers', { hidden: true });
  const dueAll = dueReviews();
  const otherIds = dueAll.length ? index.courses.filter((c) => c.kind === 'track' && c.ready && c.id !== track.id) : [];
  Promise.all(otherIds.map((c) => trackJson(c.id).then((tj) => ({ c, n: dueAll.filter((id) => tj.items && tj.items[id]).length })).catch(() => null))).then((rows) => {
    const lines = rows.filter((r) => r && r.n > 0).map(({ c, n }) => h('a.todayother', { href: `#/track/${c.id}` },
      `${t('dueElsewhere')}: ${L(c.title)} · ${n} →`));
    if (!lines.length || !others.isConnected) return;
    others.replaceChildren(...lines); others.hidden = false;
  }).catch(() => {});
  // where you are on the path: the step, its goal, one cell per step
  const where = h('section.pwhere', { 'aria-label': fill(t('pStepAria'), { k: curK + 1, n: steps.length }) },
    h('div.cap', null, curChap ? `${L(curChap.c.title)} · ${fill(t('pChapterOf'), { k: curChap.c.chapter, n: chapters.length })}` : L(track.title)),
    h('h2.pstitle', null, h('span.pstepno', null, `${p2(curK + 1)}/${p2(steps.length)}`), ' ', stepTitle(st)),
    st.goal ? h('p.pgoalbig', null, markTerms(L(st.goal))) : null,
    segs,
    h('div.cap', null, fill(t('pDoneOf'), { x: total.done, y: total.total }) + (complete ? ' · ' + t('pAllDone') : '')));
  const poster = h('section.pposter', { 'aria-label': t('pToday') },
    go || h('div.pnothingbox', null, h('p.pnothing', null, t('nothingToday')), (() => { const line = todayLine(); return line ? h('p.pnextline', null, line) : null; })()),
    upList, others, where);

  root.replaceChildren(header,
    h('main.home', null, poster,
      h('div.plist', null, tabs, panelBox)));
}
