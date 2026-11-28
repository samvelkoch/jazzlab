// «Минусовки» (#/tracks): the catalog of recorded backing tracks (content/backing.json, YouTube videos of their authors).
// Pure (no DOM): filtering, the key tabs, the keyboard palette of a track and the catalog check. Tested in tests/backing.test.mjs.
import { scalePcs, pcOf } from './music/scales.js';

export const FORMAT = 'jazzlab-backing/1';
export const PACKS = ['blues', 'swing', 'bossa'];
export const FEELS = ['slow', 'shuffle', 'boogie', 'funk', 'gospel', 'neworleans', 'swing', 'ballad', 'bossa', 'samba'];
/** A key as the uploader states it: a root (C, Bb, F#) and «m» for minor. */
export const KEY_RE = /^[A-G](b|#)?m?$/;
export const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const FORM_RE = /^(12-bar|minor-blues|ii-V-I|turnaround|tune:.+)$/;
// the key tabs: majors in the order a beginner pianist meets them, then minors; anything else after, alphabetically
const ORDER = ['C', 'F', 'G', 'D', 'A', 'E', 'Bb', 'Eb', 'Ab', 'B', 'Db', 'F#', 'Gb', 'Am', 'Dm', 'Em', 'Cm', 'Gm', 'Bm', 'Fm', 'F#m', 'Bbm'];

export const isMinor = (key) => typeof key === 'string' && key.endsWith('m');
/** «Bb» → «B♭», «F#m» → «F♯m» (display only; the catalog keeps ASCII). */
export const keyLabel = (key) => (key ? key.replace(/^([A-G])b/, '$1♭').replace(/^([A-G])#/, '$1♯') : '');

/** The tracks of a tab: pack = 'blues' | 'swing' | 'bossa' | 'fav' (the favourites, any pack); key = null for all. */
export function filterTracks(tracks, { pack, key = null, favs = [] }) {
  const fav = new Set(favs);
  return tracks.filter((t) => (pack === 'fav' ? fav.has(t.id) : t.pack === pack) && (!key || t.key === key));
}

/** The keys present in a tab (for the key tabs, «Все» comes first on the screen), in ORDER. */
export function keysOf(tracks, pack, favs = []) {
  const ks = new Set(filterTracks(tracks, { pack, favs }).map((t) => t.key).filter(Boolean));
  const rank = (k) => { const i = ORDER.indexOf(k); return i < 0 ? ORDER.length : i; };
  return [...ks].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** The keyboard palette of a track: the blues scale of its key (a minor key: the minor blues scale, the same six notes
 *  on the minor root), home = the tonic. Only a blues-pack track with a stated key has one; otherwise null.
 *  Returns { root: pc, minor, scale: 'blues', pcs: Set } — the same shape the jam screen's simple palette uses. */
export function paletteOf(track) {
  if (!track || track.pack !== 'blues' || !track.key || !KEY_RE.test(track.key)) return null;
  const minor = isMinor(track.key);
  const root = pcOf(minor ? track.key.slice(0, -1) : track.key);
  return { root, minor, scale: 'blues', pcs: scalePcs('blues', root) };
}

/** Problems of a catalog (an empty array = fine): format, unique 11-character ids, title + channel, known pack / feel,
 *  key format, bpm a positive number, form. */
export function validateCatalog(cat) {
  const err = [];
  if (!cat || cat.format !== FORMAT) err.push(`format must be ${FORMAT}`);
  if (!cat || !Array.isArray(cat.tracks)) return err.concat('tracks must be an array');
  const seen = new Set();
  cat.tracks.forEach((t, i) => {
    const at = `track ${i} (${t && t.id})`;
    if (!t || typeof t !== 'object') { err.push(`${at}: not an object`); return; }
    if (typeof t.id !== 'string' || !ID_RE.test(t.id)) err.push(`${at}: id is not an 11-character YouTube id`);
    if (seen.has(t.id)) err.push(`${at}: duplicate id`);
    seen.add(t.id);
    if (typeof t.title !== 'string' || !t.title.trim()) err.push(`${at}: no title`);
    if (typeof t.channel !== 'string' || !t.channel.trim()) err.push(`${at}: no channel`);
    if (!PACKS.includes(t.pack)) err.push(`${at}: unknown pack ${t.pack}`);
    if (t.feel !== null && !FEELS.includes(t.feel)) err.push(`${at}: unknown feel ${t.feel}`);
    if (t.key !== null && !(typeof t.key === 'string' && KEY_RE.test(t.key))) err.push(`${at}: bad key ${t.key}`);
    if (t.bpm !== null && !(Number.isInteger(t.bpm) && t.bpm >= 30 && t.bpm <= 320)) err.push(`${at}: bad bpm ${t.bpm}`);
    if (t.form !== null && !(typeof t.form === 'string' && FORM_RE.test(t.form))) err.push(`${at}: bad form ${t.form}`);
  });
  return err;
}

/** The speeds offered: the wanted ones (0.75 · 0.85 · 1) that the player says it can play (getAvailablePlaybackRates). */
export const SPEEDS = [0.75, 0.85, 1];
export const speedsOffered = (available) => SPEEDS.filter((s) => (available || []).some((a) => Math.abs(a - s) < 1e-6));
