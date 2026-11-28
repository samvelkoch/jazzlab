// The exercise screens' drummer (solo, perform, form, lick, melody, qa, improv): one call per eighth slot of a 4/4 bar, the
// basic grooves of music/drums.js (swing, straight, bossa) played through audio.drum. The band (#/band) does not use this:
// it plays its styles' grooves from content/jam.json on their own grids (music/jam.js bandEvents).
// swing = the swing groove (else straight); style 'bossa' = the 2-bar bossa groove (`swing` ignored); bar = the 0-based bar
// from the start of the run (its parity picks bar A or B of the clave); gain multiplies every velocity (default 1).
import * as audio from './audio.js';
import { grooveBar, basicGroove } from './drums.js';

export function groove(slot, time, { swing = false, style = null, bar = 0, gain = 1 } = {}) {
  grooveBar(basicGroove({ swing, style }), bar).forEach((x) => { if (x.t === slot) audio.drum(x.kind, time, x.v * gain); });
}
