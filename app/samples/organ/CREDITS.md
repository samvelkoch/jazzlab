Organ samples: **Drawbar Organ Emulation** (version 2019-07-12) by Roberto (roberto@zenvoid.org) for the FreePats project,
an imitation of a Hammond-type electromechanical organ recorded from the setBfree software synthesizer (not a real Hammond).
Source: https://freepats.zenvoid.org/Organ/electric-organ.html
(archive https://freepats.zenvoid.org/Organ/DrawbarOrganEmulation/DrawbarOrganEmulation-SFZ-20190712.tar.xz).
Licence, as its readme.txt states: «Published under the terms of Creative Commons CC0 public domain dedication:
https://creativecommons.org/publicdomain/zero/1.0/» (CC0 1.0).
Changes: eight of the sixteen samples (G#2 to C5, every major third, mono 44.1 kHz WAV); each rendered to 6.5 s by
repeating the loop the instrument's SFZ gives (loop_start .. loop_end, sample-exact) so a held bar sustains down to 40 bpm,
leading silence trimmed, a 0.3 s fade at the end, peak-normalised, converted to mono MP3 (80 kbit/s), files named by the
sounding MIDI note. Jazzlab pitch-shifts to the notes in between. `map.json` holds each sample's tuning (cents, measured)
and level (dB). Rebuild: `scripts/band_samples.py`.
