// «Минусовки» (#/tracks; content/backing.json): recorded backing tracks, YouTube videos of their authors in the official
// embedded player (IFrame Player API). Nothing is judged or recorded; the keyboard shows the blues scale of a blues track.
// YouTube rules this screen keeps (developers.google.com/youtube/terms/required-minimum-functionality and the IFrame API
// reference): the player is always visible, at least 200×200, nothing is drawn over it, no audio-only / background play;
// playback starts by script only after the learner's tap and only while more than half of the player is on screen.
// No request goes to YouTube before a tap on a track: the API script and the player are created on the first pick,
// and no thumbnails are shown.
import { h, ICON, themeButton, midiChip } from '../ui.js';
import { t, plural } from '../i18n.js';
import { store, markActive } from '../store.js';
import { nameMode } from '../music/names.js';
import { createKeyboard } from '../music/keyboard.js';
import { endKeys } from '../music/jam.js';
import { paletteMarks } from './jam.js';
import * as audio from '../music/audio.js';
import { onNote } from '../music/midi.js';
import { filterTracks, keysOf, paletteOf, keyLabel, speedsOffered, SPEEDS, PACKS } from '../backing.js';

const KB_LO = 48, KB_HI = 84; // C3..C6, middle C in view
const API = 'https://www.youtube.com/iframe_api';
const DEAD_CODES = new Set([2, 5, 100, 101, 150, 153]);
const dead = new Set(); // videos that failed in this visit (removed, private, not embeddable, no Referer)
let apiP = null; // the IFrame API, loaded once per page

/** Load the IFrame Player API once (rejects when the script cannot load: offline, blocked). */
function loadApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (apiP) return apiP;
  apiP = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (typeof prev === 'function') prev(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = API; s.async = true;
    s.onerror = () => { apiP = null; s.remove(); reject(new Error('YouTube API did not load')); };
    document.head.append(s);
  });
  return apiP;
}

const fill = (s, v) => Object.entries(v).reduce((a, [k, x]) => a.split(`{${k}}`).join(String(x)), s);

/** cat = content/backing.json. Returns the cleanup function. */
export function renderTracks(root, { cat }) {
  const tracks = cat.tracks;
  const byId = new Map(tracks.map((x) => [x.id, x]));
  const saved = store.get('tracks', {});
  const st = {
    pack: [...PACKS, 'fav'].includes(saved.pack) ? saved.pack : 'blues',
    key: typeof saved.key === 'string' ? saved.key : null,
    speed: SPEEDS.includes(saved.speed) ? saved.speed : 1,
    fav: Array.isArray(saved.fav) ? saved.fav.filter((id) => byId.has(id)) : [],
    last: byId.has(saved.last) ? saved.last : null
  };
  const save = () => store.set('tracks', { last: st.last, pack: st.pack, key: st.key, speed: st.speed, fav: st.fav });
  let cur = st.last ? byId.get(st.last) : null;
  let player = null, ready = false, playerId = null, gone = false, offered = null;

  const meta = (x) => {
    if (!x.key) return [t('trNoKey'), x.bpm ? `${x.bpm} BPM` : null, x.feel ? t('trFeel_' + x.feel) : null].filter(Boolean).join(' · ');
    return [keyLabel(x.key), x.bpm ? `${x.bpm} BPM` : null, x.feel ? t('trFeel_' + x.feel) : null].filter(Boolean).join(' · ');
  };

  // ---------- header ----------
  const header = h('header.top', null,
    h('a.iconbtn', { href: '#/play', 'aria-label': t('back'), title: t('back'), html: ICON.back }),
    h('div.titles', null, h('span.kicker', null, t('trKicker')), h('span.title', null, t('trTitle'))),
    h('div.grow'), midiChip(), themeButton());

  // ---------- player block ----------
  // .trvideo is the player's box: 16:9, never below 200×200, nothing inside it but the placeholder or the player
  const video = h('div.trvideo');
  const phText = h('p.trphtext'), phHint = h('p.trphhint.muted'), phBtn = h('button.btn', { type: 'button', onclick: () => cur && pick(cur) }, t('trLoadLast'));
  const placeholder = h('div.trph', null, phText, phHint, phBtn);
  const tTitle = h('h2.trtitle'), tChan = h('p.trchan.muted'), tMeta = h('p.trmeta.cap');
  const msg = h('p.trmsg', { role: 'status', 'aria-live': 'polite' });
  const speedBox = h('div.trspeed', { role: 'group', 'aria-label': t('trSpeed') });
  const favBtn = h('button.trtoggle', { type: 'button', onclick: () => toggleFav() });
  const openA = h('a.trlink', { target: '_blank', rel: 'noopener' }, t('trOpen'));
  const ctl = h('div.trctl', null, h('span.fvlabel', null, t('trSpeed')), speedBox, favBtn, openA);
  const info = h('div.trinfo', null, tTitle, tChan, tMeta, ctl, msg);
  const kbEl = h('div');
  const palLine = h('p.trpal.muted');
  const kbPanel = h('section.panel.kbpanel.trkb', null, kbEl, palLine);
  // the video and the track's lines: side by side when there is room, the lines under the video otherwise (flex-wrap)
  const playerCol = h('section.trplayer', null, h('div.trtop', null, video, info), kbPanel);

  // ---------- catalog ----------
  const packTabs = h('div.seg.big.trpacks', { role: 'group', 'aria-label': t('trPacks') });
  const keyTabs = h('div.trkeys', { role: 'group', 'aria-label': t('trKeys') });
  const count = h('p.trcount.cap');
  const list = h('ul.trlist');
  const note = h('p.trnote.muted', null, t('trNote'));
  // the list (and the note under it) scrolls inside its own box; the screen itself does not scroll (phone: it does)
  const scroller = h('div.trscroll', null, list, note);
  const catCol = h('section.trcat', null, packTabs, keyTabs, count, scroller);

  const screen = h('div.trscreen', null, header, h('main.trmain', null, playerCol, catCol));
  root.replaceChildren(screen);

  const settings = store.get('settings', {});
  const kb = createKeyboard(kbEl, [KB_LO, KB_HI], { names: nameMode(settings, 'key'), exact: true, center: 66, onPress: (m) => {
    audio.ensureAudio(); audio.pianoNote(m, audio.now() + 0.01, 0.5, 0.55); markActive();
  } });
  audio.preloadPiano(KB_LO, KB_HI);

  // ---------- painting ----------
  function paintPacks() {
    packTabs.replaceChildren(...[...PACKS, 'fav'].map((p) => h('button', { type: 'button', 'aria-pressed': String(st.pack === p),
      onclick: () => { if (st.pack === p) return; st.pack = p; st.key = null; save(); paintPacks(); paintKeys(); paintList(); } }, t('trPack_' + p))));
  }
  function paintKeys() {
    const ks = keysOf(tracks, st.pack, st.fav);
    if (st.key && !ks.includes(st.key)) st.key = null;
    const b = (k, label) => h('button', { type: 'button', 'aria-pressed': String(st.key === k),
      onclick: () => { if (st.key === k) return; st.key = k; save(); paintKeys(); paintList(); } }, label);
    keyTabs.replaceChildren(b(null, t('trAll')), ...ks.map((k) => b(k, keyLabel(k))));
    keyTabs.style.display = ks.length ? '' : 'none';
  }
  function paintList() {
    const rows = filterTracks(tracks, { pack: st.pack, key: st.key, favs: st.fav });
    count.textContent = fill(t('trCount'), { n: rows.length, w: plural(rows.length, 'trTrackW') });
    if (!rows.length) { list.replaceChildren(h('li.trempty.muted', null, st.pack === 'fav' ? t('trEmptyFav') : t('trEmpty'))); return; }
    list.replaceChildren(...rows.map((x) => h('li', null, h('button.trrow', {
      type: 'button', 'data-id': x.id, 'aria-pressed': String(!!cur && cur.id === x.id), class: 'trrow' + (dead.has(x.id) ? ' dead' : ''),
      onclick: () => pick(x)
    }, h('span.trrt', null, x.title), h('span.trrc', null, x.channel),
    h('span.trrm', null, dead.has(x.id) ? `${t('trDeadRow')} · ${meta(x)}` : meta(x))))));
  }
  const paintRowState = () => list.querySelectorAll('.trrow').forEach((b) => b.setAttribute('aria-pressed', String(!!cur && b.dataset.id === cur.id)));
  function paintInfo() {
    info.hidden = !cur;
    if (!cur) return;
    tTitle.textContent = cur.title;
    tChan.textContent = cur.channel;
    tMeta.textContent = meta(cur);
    openA.href = `https://www.youtube.com/watch?v=${encodeURIComponent(cur.id)}`;
    paintFav();
  }
  function paintFav() {
    const on = !!cur && st.fav.includes(cur.id);
    favBtn.setAttribute('aria-pressed', String(on));
    favBtn.textContent = on ? t('trFavOn') : t('trFav');
  }
  function paintSpeeds() {
    // before the player is ready the three speeds are shown, disabled; then only those the video offers
    const list2 = offered && offered.length ? offered : SPEEDS;
    const eff = list2.includes(st.speed) ? st.speed : 1;
    speedBox.replaceChildren(...list2.map((s) => h('button', { type: 'button', 'data-v': String(s), 'aria-pressed': String(s === eff), disabled: !ready,
      onclick: () => setSpeed(s) }, String(s))));
  }
  function paintKeyboard() {
    const pal = cur ? paletteOf(cur) : null;
    if (!pal) { kb.mark({}); palLine.textContent = cur ? t('trNoPalette') : ''; return; }
    const ek = endKeys('simple', { scale: pal.scale, root: pal.root });
    kb.mark(paletteMarks(ek, pal, KB_LO, KB_HI), { reveal: false });
    palLine.textContent = fill(t('trPalette'), { k: keyLabel(cur.key) });
  }
  function paintPlaceholder(textKey) {
    phText.textContent = cur ? '' : t('trPick'); // a remembered track: its title is right under the box
    phHint.textContent = textKey ? t(textKey) : t('trPickHint');
    phBtn.style.display = cur ? '' : 'none';
    if (!player && !video.contains(placeholder)) video.replaceChildren(placeholder);
  }

  // ---------- the player ----------
  /** More than half of the player is on screen (the rule for a scripted playback). */
  function halfVisible() {
    const r = video.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const vis = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) * Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    return vis / (r.width * r.height) > 0.5;
  }
  function applySpeed() {
    if (!player || !ready || typeof player.getAvailablePlaybackRates !== 'function') return;
    offered = speedsOffered(player.getAvailablePlaybackRates());
    const want = offered.includes(st.speed) ? st.speed : 1;
    if (player.getPlaybackRate() !== want) player.setPlaybackRate(want);
    paintSpeeds();
  }
  function setSpeed(s) {
    st.speed = s; save();
    if (player && ready) player.setPlaybackRate(s);
    paintSpeeds();
  }
  function markDead(code) {
    if (!cur) return;
    dead.add(cur.id);
    msg.textContent = `${t('trDead')} (${code})`;
    msg.classList.add('bad');
    paintList();
  }
  function start(id) {
    // a tap on a track: play it when the player is in view, otherwise only cue it (the learner presses play on the video)
    if (halfVisible()) player.loadVideoById(id); else player.cueVideoById(id);
    playerId = id;
  }
  function pick(x) {
    cur = x; st.last = x.id; save();
    msg.textContent = ''; msg.classList.remove('bad');
    paintInfo(); paintRowState(); paintKeyboard();
    if (!halfVisible()) video.scrollIntoView({ block: 'start' }); // phone: the list is below the player
    if (player && ready) { offered = null; start(x.id); return; }
    if (player) return; // being created: onReady loads the current track
    const holder = h('div');
    video.replaceChildren(holder);
    loadApi().then((YT) => {
      if (gone) return;
      playerId = cur.id;
      player = new YT.Player(holder, {
        width: '100%', height: '100%', videoId: cur.id,
        playerVars: { playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => {
            if (gone) return;
            ready = true;
            if (cur.id !== playerId) start(cur.id); // another track was picked while the player was loading
            else if (halfVisible()) player.playVideo();
            applySpeed();
          },
          onStateChange: (e) => {
            if (gone) return;
            if (e.data === 1 || e.data === 5) applySpeed(); // playing / cued: the rates of this video are known now
            if (e.data === 1) markActive();
          },
          onError: (e) => { if (!gone && DEAD_CODES.has(e.data)) markDead(e.data); }
        }
      });
    }).catch(() => {
      if (gone) return;
      msg.textContent = t('trNoNet'); msg.classList.add('bad');
      paintPlaceholder('trNoNet');
    });
  }
  function toggleFav() {
    if (!cur) return;
    st.fav = st.fav.includes(cur.id) ? st.fav.filter((id) => id !== cur.id) : [...st.fav, cur.id];
    save(); paintFav();
    if (st.pack === 'fav') { paintKeys(); paintList(); }
  }

  // ---------- input: light the keys, nothing is judged ----------
  const offNote = onNote((e) => { kb.down(e.note, e.type === 'on'); if (e.type === 'on') markActive(); });

  paintPacks(); paintKeys(); paintList(); paintInfo(); paintSpeeds(); paintKeyboard(); paintPlaceholder();
  // a remembered track: its row in view inside the list (the box scrolls, not the page)
  const row0 = cur && list.querySelector(`.trrow[data-id="${CSS.escape(cur.id)}"]`);
  if (row0) requestAnimationFrame(() => {
    const top = row0.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    if (scroller.scrollHeight > scroller.clientHeight) scroller.scrollTop = Math.max(0, top - 8);
  });

  return () => {
    gone = true;
    offNote();
    if (player && typeof player.destroy === 'function') { try { player.destroy(); } catch (e) { /* already gone */ } }
    player = null;
    header.querySelectorAll('.chip').forEach((c) => c._cleanup && c._cleanup());
  };
}
