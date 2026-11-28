#!/usr/bin/env python3
"""The band's sample sets for the speakers (C3): organ, nylon guitar, vibraphone, and a drum kit with brushes.

Every source is CC0 (see app/samples/<set>/CREDITS.md). Needs ffmpeg (and curl for `fetch`), numpy and scipy.
The downloads are untrusted data: keep them in their own directory outside the repo; this script only reads them
(ffmpeg decodes the audio, Python reads the organ's SFZ loop points) and never runs anything from there.

    python3 -I scripts/band_samples.py fetch DL_DIR    # download the source files into DL_DIR (an empty directory)
    python3 -I scripts/band_samples.py build DL_DIR    # cut, normalise, encode to app/samples/{organ,guitar,vibes,kit}, write map.json
    python3 -I scripts/band_samples.py check           # levels (volumedetect) and pitch (an independent method) of what was built

FFMPEG=/path/to/ffmpeg overrides the ffmpeg on PATH (ffprobe is not needed).

Pitched sets: files are named by the sounding MIDI number (measured, not taken from the source's labels: the VCSL
vibraphone's file names are an octave below what sounds). map.json: tune = cents to add at playback (measured from the
first harmonics' FFT peaks), vol = dB to add so every note of the set has the same loudness (K-weighted momentary
maximum, ITU-R BS.1770, 400 ms). The kit: one or two velocity layers per kind; vol = dB so the kind sounds as loud as the
synthesised audio.drum of that kind did against the double bass (SYNTH_REL below, measured in the browser), the bass's
own file and map as the shared reference. The one overall kit level to tune by ear is KIT_GAIN in app/js/music/audio.js.
"""
import json
import os
import shutil
import subprocess
import sys
import tarfile

import numpy as np
from scipy.signal import lfilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'app', 'samples')
FF = os.environ.get('FFMPEG') or shutil.which('ffmpeg') or 'ffmpeg'
SR = 44100
PEAK_DB = -2.0  # every file is peak-normalised here before MP3 encoding (the check wants <= -1 dBFS after it)
BITRATE = '80k'  # as the bass and clarinet sets

# ---------- sources ----------
ORGAN_TAR = 'https://freepats.zenvoid.org/Organ/DrawbarOrganEmulation/DrawbarOrganEmulation-SFZ-20190712.tar.xz'
GUITAR = 'https://raw.githubusercontent.com/freepats/spanish-classical-guitar/main/'
VCSL = 'https://raw.githubusercontent.com/sgossner/VCSL/master/'
UNRULY = 'https://raw.githubusercontent.com/sfzinstruments/karoryfer.unruly-drums/main/'

# organ: the SFZ's samples every major third (file name -> key centre, C4 = 60); the loop points come from the SFZ
ORGAN = {44: 'G#2', 48: 'C3', 52: 'E3', 56: 'G#3', 60: 'C4', 64: 'E4', 68: 'G#4', 72: 'C5'}
ORGAN_LEN = 6.5  # s: a held bar at 40 bpm (6 s x 0.92) plus the release
# guitar: one FLAC per note (the SFZ's key = the file's note, C4 = 60); about every minor third over 43..72
GUITAR_FILES = {43: 'G2', 45: 'A2', 48: 'C3', 52: 'E3', 54: 'F#3', 57: 'A3', 60: 'C4', 63: 'D#4', 66: 'F#4', 69: 'A4', 72: 'C5'}
GUITAR_LEN, GUITAR_FADE = 3.0, 0.6
# vibraphone, soft mallets, soft layer: VCSL label -> sounding MIDI (measured: the label + 12; the instrument starts at F3)
VIBES_FILES = {'F2_v1_rr1': 53, 'A2_v1_rr1': 57, 'C3_v1_rr2': 60, 'E3_v1_rr2': 64, 'G3_v1_rr1': 67, 'B3_v1_rr1': 71, 'D4_v1_rr1': 74}
VIBES_LEN, VIBES_FADE = 3.0, 0.8
VIBES_DIR = 'Idiophones/Struck Idiophones/Vibraphone/Soft Mallets/Vibes_soft_{}_Main.wav'

# kit: name -> (mics [(path under Samples/, weight)], start s, length s, fade-out s, semitones to shift)
# close mic at 1, the overheads (summed to mono) at 0.7, as the instrument's default mix leans (close 80, OH 100 of 127)
def _mics(close, ohs, name):
    return [(f'{close}/rr1/{name}', 1.0)] + [(f'{oh}/rr1/{name}', 0.7 / len(ohs)) for oh in ohs]
S14 = lambda n: _mics('s14/top', ['s14/ohl', 's14/ohr'], n)
H14 = lambda n: _mics('h14/cl', ['h14/ohl', 'h14/ohr'], n)
K20 = lambda n: _mics('k20/out', ['k20/oh'], n)
R20 = lambda n: _mics('r20/cl', ['r20/oh'], n)
KIT = {
    'ride-1': (R20('ride_bow_vl3_rr1.flac'), 0, 1.5, 0.5, 0),
    'ride-2': (R20('ride_bow_vl6_rr1.flac'), 0, 1.5, 0.5, 0),
    'hat-1': (H14('hh_footchik_vl3_rr1.flac'), 0, 0.5, 0.2, 0),
    'hat-2': (H14('hh_footchik_vl5_rr1.flac'), 0, 0.5, 0.2, 0),
    'hat16-1': (H14('hh_closed_tip_vl3_rr1.flac'), 0, 0.4, 0.15, 0),
    'hat16-2': (H14('hh_closed_tip_vl6_rr1.flac'), 0, 0.4, 0.15, 0),
    'kick-1': (K20('kick_clean_vl3_rr1.flac'), 0, 0.6, 0.25, 0),
    'kick-2': (K20('kick_clean_vl6_rr1.flac'), 0, 0.6, 0.25, 0),
    'snare-1': (S14('s14_center_vl3_rr1.flac'), 0, 0.8, 0.3, 0),
    'snare-2': (S14('s14_center_vl6_rr1.flac'), 0, 0.8, 0.3, 0),
    'tap-1': (S14('s14_b_center_vl3_rr1.flac'), 0, 0.6, 0.25, 0),
    'tap-2': (S14('s14_b_center_vl5_rr1.flac'), 0, 0.6, 0.25, 0),
    'cross-1': (S14('s14_sstick_vl3_rr1.flac'), 0, 0.5, 0.2, 0),
    'cross-2': (S14('s14_sstick_vl5_rr1.flac'), 0, 0.5, 0.2, 0),
    'tom-1': (S14('s14_tom_clean_vl4_rr1.flac'), 0, 1.0, 0.4, 0),
    # a brush stir (9 s of circling on the snare): 0.7 s of it, faded in and out, is one swish
    'brush-1': (S14('s14_stir_dl2_rr1.wav'), 3.2, 0.7, 0.45, 0),
    # no surdo in any CC0 set: the kick, a fourth lower and longer
    'surdo-1': (K20('kick_clean_vl5_rr1.flac'), 0, 1.0, 0.4, -5),
    'clap-1': ([('VCSL/Clap_rr1.wav', 1.0)], 0, 0.6, 0.25, 0),
    'shaker-1': ([('VCSL/Mid_ShakerHighFaster_Down_rr1.wav', 1.0)], 0, 0.3, 0.1, 0),
    'shaker-2': ([('VCSL/Mid_ShakerHighFaster_Up_rr1.wav', 1.0)], 0, 0.3, 0.1, 0),
}
VCSL_KIT = {'Clap_rr1.wav': 'Idiophones/Struck Idiophones/Claps/Clap_rr1.wav',
            'Mid_ShakerHighFaster_Down_rr1.wav': 'Idiophones/Struck Idiophones/Shaker, Small/Mid_ShakerHighFaster_Down_rr1.wav',
            'Mid_ShakerHighFaster_Up_rr1.wav': 'Idiophones/Struck Idiophones/Shaker, Small/Mid_ShakerHighFaster_Up_rr1.wav'}
# the band's drum kinds (audio.drum) -> layers [file, upper velocity bound]; rim and cross are the same side-stick
KINDS = {
    'ride': [('ride-1', 0.7), ('ride-2', None)], 'hat': [('hat-1', 0.6), ('hat-2', None)],
    'hat16': [('hat16-1', 0.6), ('hat16-2', None)], 'kick': [('kick-1', 0.45), ('kick-2', None)],
    'snare': [('snare-1', 0.6), ('snare-2', None)], 'tap': [('tap-1', 0.6), ('tap-2', None)],
    'cross': [('cross-1', 0.6), ('cross-2', None)], 'rim': [('cross-1', 0.6), ('cross-2', None)],
    'tom': [('tom-1', None)], 'brush': [('brush-1', None)], 'surdo': [('surdo-1', None)],
    'clap': [('clap-1', None)], 'shaker': [('shaker-1', 0.5), ('shaker-2', None)],
}
# loudness of audio.drum(kind, t, 1) relative to audio.bassNote(36, t, 1, 1), dB: K-weighted, the loudest 100 ms (a hit is
# shorter than the 400 ms momentary window), both rendered in the browser through the app's own bus (OfflineAudioContext,
# the master compressor bypassed), 2026-11-28. hat16 = the same synthesised hat.
SYNTH_REL = {'ride': -11.3, 'hat': -23.1, 'hat16': -23.1, 'kick': -6.1, 'rim': -32.3, 'shaker': -27.4, 'snare': -18.7,
             'brush': -24.6, 'tap': -29.5, 'clap': -30.6, 'tom': -8.5, 'cross': -31.0, 'surdo': -4.7}
KIT_WIN = 0.1  # s, the loudness window for the kit (and its bass reference)


# ---------- audio helpers (ffmpeg decodes and encodes; numpy does the rest) ----------
def load(path, sr=SR):
    raw = subprocess.run([FF, '-v', 'error', '-i', path, '-ac', '1', '-ar', str(sr), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype='<f4').astype(np.float64)


def load_mono(path):
    """Decode; a stereo file is summed to mono at half each (-ac 1 does exactly that)."""
    return load(path)


def encode(x, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    pcm = np.clip(x, -1, 1).astype('<f4').tobytes()
    subprocess.run([FF, '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-',
                    '-c:a', 'libmp3lame', '-b:a', BITRATE, '-ar', str(SR), '-ac', '1', path], input=pcm, check=True)


def onset(x, rel_db=-40.0, pre=0.004):
    """The first sample louder than rel_db under the peak, minus a few ms."""
    th = np.abs(x).max() * 10 ** (rel_db / 20)
    i = int(np.argmax(np.abs(x) > th))
    return max(0, i - int(pre * SR))


def fade_out(x, secs):
    n = min(len(x), int(secs * SR))
    if n > 0:
        x = x.copy(); x[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    return x


def fade_in(x, secs):
    n = min(len(x), int(secs * SR))
    if n > 0:
        x = x.copy(); x[:n] *= np.sin(np.linspace(0, np.pi / 2, n)) ** 2
    return x


def peak_norm(x, db=PEAK_DB):
    return x * (10 ** (db / 20) / np.abs(x).max())


def shift(x, semis):
    """Pitch (and length) by resampling: the sound a tape slowed down makes."""
    if not semis:
        return x
    r = 2 ** (semis / 12)
    n = int(len(x) / r)
    return np.interp(np.arange(n) * r, np.arange(len(x)), x)


def _kw_coefs(fs=SR):
    # ITU-R BS.1770 K-weighting at any rate (the analogue prototypes as pyloudnorm derives them)
    G, Q, fc = 3.999843853973347, 0.7071752369554196, 1681.974450955533
    A = 10 ** (G / 40); w0 = 2 * np.pi * fc / fs; al = np.sin(w0) / (2 * Q); c = np.cos(w0)
    b1 = [A * ((A + 1) + (A - 1) * c + 2 * np.sqrt(A) * al), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - 2 * np.sqrt(A) * al)]
    a1 = [(A + 1) - (A - 1) * c + 2 * np.sqrt(A) * al, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - 2 * np.sqrt(A) * al]
    Q2, fc2 = 0.5003270373238773, 38.13547087602444
    w0 = 2 * np.pi * fc2 / fs; al = np.sin(w0) / (2 * Q2); c = np.cos(w0)
    b2 = [(1 + c) / 2, -(1 + c), (1 + c) / 2]
    a2 = [1 + al, -2 * c, 1 - al]
    return (np.array(b1) / a1[0], np.array(a1) / a1[0]), (np.array(b2) / a2[0], np.array(a2) / a2[0])


KW = _kw_coefs()


def loudness(x, win=0.4):
    """K-weighted maximum over `win`-second windows (0.4 = the BS.1770 momentary loudness; 10 ms hop), LUFS. A clip
    shorter than the window is zero-padded."""
    y = lfilter(*KW[0], x); y = lfilter(*KW[1], y)
    w, hop = int(win * SR), int(0.01 * SR)
    if len(y) < w:
        y = np.concatenate([y, np.zeros(w - len(y))])
    sq = np.concatenate([[0], np.cumsum(y * y)])
    ms = [(sq[i + w] - sq[i]) / w for i in range(0, len(y) - w + 1, hop)]
    return -0.691 + 10 * np.log10(max(ms) + 1e-20)


def pitch_fft(x, midi, harmonics, start=0.1, dur=0.8):
    """Cents off `midi`: FFT peaks (zero-padded x8, parabolic on log magnitude) near the first harmonics, f_k / k, weighted
    by magnitude. Searched within +-70 cents of each expected harmonic."""
    i0 = int(start * SR); seg = x[i0:i0 + int(dur * SR)]
    seg = seg * np.hanning(len(seg)); N = 8 * len(seg)
    sp = np.abs(np.fft.rfft(seg, N)); df = SR / N
    f0 = 440 * 2 ** ((midi - 69) / 12)
    ests, ws = [], []
    for k in harmonics:
        lo, hi = int(k * f0 * 2 ** (-70 / 1200) / df), int(k * f0 * 2 ** (70 / 1200) / df) + 1
        j = lo + int(np.argmax(sp[lo:hi]))
        a, b, c = np.log(sp[j - 1] + 1e-12), np.log(sp[j] + 1e-12), np.log(sp[j + 1] + 1e-12)
        p = 0.5 * (a - c) / (a - 2 * b + c) if (a - 2 * b + c) != 0 else 0
        ests.append((j + p) * df / k); ws.append(sp[j])
    f = float(np.average(ests, weights=ws))
    return 1200 * np.log2(f / f0)


def pitch_acf(x, midi, dur=0.5):
    """Cents off `midi` by autocorrelation (time domain, independent of the FFT peaks): the ACF peak near one period
    (parabolic), in 0.5 s windows every 0.4 s over the first 2.5 s; the median of the windows (the organ's rotary speaker
    moves the pitch of any one window)."""
    f0 = 440 * 2 ** ((midi - 69) / 12); T = SR / f0
    lo, hi = int(T * 2 ** (-70 / 1200)), int(T * 2 ** (70 / 1200)) + 2
    n = int(dur * SR); ests = []
    for st in np.arange(0.1, min(2.5, len(x) / SR - dur) + 1e-9, 0.4):
        seg = x[int(st * SR):int(st * SR) + n]; seg = seg - seg.mean()
        r = np.fft.irfft(np.abs(np.fft.rfft(seg, 2 * n)) ** 2)[:hi + 2] / (n - np.arange(hi + 2))
        j = lo + int(np.argmax(r[lo:hi]))
        a, b, c = r[j - 1], r[j], r[j + 1]
        p = 0.5 * (a - c) / (a - 2 * b + c) if (a - 2 * b + c) != 0 else 0
        ests.append(1200 * np.log2((SR / (j + p)) / f0))
    return float(np.median(ests))


# ---------- fetch ----------
def curl(url, dest):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    subprocess.run(['curl', '-fsSL', '-o', dest, url.replace(' ', '%20').replace('#', '%23').replace(',', '%2C')], check=True)


def fetch(dl):
    curl(ORGAN_TAR, os.path.join(dl, 'organ', 'organ.tar.xz'))
    with tarfile.open(os.path.join(dl, 'organ', 'organ.tar.xz')) as t:
        t.extractall(os.path.join(dl, 'organ'), filter='data')
    for f in ['LICENSE', 'README.md', 'SpanishClassicalGuitar-20190618.sfz']:
        curl(GUITAR + f, os.path.join(dl, 'guitar', f))
    for m, n in GUITAR_FILES.items():
        curl(GUITAR + f'samples/{n}.flac', os.path.join(dl, 'guitar', f'{m}.flac'))
    curl(VCSL + 'LICENSE', os.path.join(dl, 'vcsl', 'LICENSE'))
    curl(VCSL + 'README.md', os.path.join(dl, 'vcsl', 'README.md'))
    for lab in VIBES_FILES:
        curl(VCSL + VIBES_DIR.format(lab), os.path.join(dl, 'vibes', lab + '.wav'))
    for f, p in VCSL_KIT.items():
        curl(VCSL + p, os.path.join(dl, 'vcsl', f))
    curl(UNRULY + 'LICENSE', os.path.join(dl, 'drums', 'LICENSE'))
    for mics, *_ in KIT.values():
        for p, _w in mics:
            if not p.startswith('VCSL/'):
                curl(UNRULY + 'Samples/' + p, os.path.join(dl, 'drums', 'S', p))
    print('fetched into', dl)


# ---------- build ----------
def organ_dir(dl):
    base = os.path.join(dl, 'organ')
    d = [x for x in os.listdir(base) if x.startswith('DrawbarOrganEmulation-SFZ')]
    return os.path.join(base, d[0])


def organ_loops(sfz_path):
    """{sample file name: (loop_start, loop_end)} from the SFZ (plain text: key=value per line)."""
    loops, cur = {}, {}
    for line in open(sfz_path, encoding='utf-8', errors='replace'):
        line = line.strip()
        if line.startswith('<region>'):
            cur = {}
        elif '=' in line and not line.startswith('//'):
            k, v = line.split('=', 1); cur[k.strip()] = v.strip()
            if 'sample' in cur and 'loop_start' in cur and 'loop_end' in cur:
                loops[os.path.basename(cur['sample'])] = (int(cur['loop_start']), int(cur['loop_end']))
    return loops


def build_organ(dl):
    d = organ_dir(dl)
    sfz = [f for f in os.listdir(d) if f.endswith('.sfz')][0]
    loops = organ_loops(os.path.join(d, sfz))
    out, seams = {}, {}
    for m, name in ORGAN.items():
        x = load(os.path.join(d, 'samples', name + '.wav'))
        ls, le = loops[name + '.wav']
        # in these files the sample at loop_end repeats the one at loop_start, so the loop is [loop_start, loop_end):
        # after x[le - 1] comes x[ls] = x[le], the recording's own next sample
        body, loop = x[:le], x[ls:le]
        y = body
        while len(y) < ORGAN_LEN * SR + SR:
            y = np.concatenate([y, loop])
        seams[m] = abs(x[le] - x[ls])  # 0 = the join is sample-exact
        i0 = onset(y)
        y = fade_out(y[i0:i0 + int(ORGAN_LEN * SR)], 0.3)
        out[m] = peak_norm(y)
    return out, seams


def build_guitar(dl):
    out = {}
    for m in GUITAR_FILES:
        x = load(os.path.join(dl, 'guitar', f'{m}.flac'))
        i0 = onset(x)
        out[m] = peak_norm(fade_out(x[i0:i0 + int(GUITAR_LEN * SR)], GUITAR_FADE))
    return out


def build_vibes(dl):
    out = {}
    for lab, m in VIBES_FILES.items():
        x = load(os.path.join(dl, 'vibes', lab + '.wav'))
        i0 = onset(x)
        out[m] = peak_norm(fade_out(x[i0:i0 + int(VIBES_LEN * SR)], VIBES_FADE))
    return out


def build_kit(dl):
    out = {}
    for name, (mics, start, length, fade, semis) in KIT.items():
        mix = None
        for p, w in mics:
            src = os.path.join(dl, 'vcsl', p[5:]) if p.startswith('VCSL/') else os.path.join(dl, 'drums', 'S', p)
            x = load_mono(src) * w
            mix = x if mix is None else (np.pad(mix, (0, max(0, len(x) - len(mix)))) + np.pad(x, (0, max(0, len(mix) - len(x)))))
        mix = shift(mix, semis)
        i0 = int(start * SR) if start else onset(mix)
        y = mix[i0:i0 + int(length * SR)]
        if start:
            y = fade_in(y, 0.06)
        out[name] = peak_norm(fade_out(y, fade))
    return out


def write_map(path, note, keys):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump({'$note': note, **keys}, f, ensure_ascii=False, indent=0)
        f.write('\n')


NOTES = {
    'organ': 'Drawbar organ (an emulation recorded from setBfree), a sample every major third (MIDI number = sounding pitch), each 6.5 s: the SFZ loop rendered into the file, so a held bar sustains down to 40 bpm; other notes are pitch-shifted from the nearest one. tune = cents to add at playback (measured), vol = dB to add so every note has the same loudness. From FreePats «Drawbar Organ Emulation» 2019-07-12 (Roberto), CC0 1.0: https://freepats.zenvoid.org/Organ/electric-organ.html',
    'guitar': 'Spanish classical (nylon-string) guitar, plucked, about every minor third (MIDI number = sounding pitch), 3 s with a fade; other notes are pitch-shifted from the nearest one. tune = cents to add at playback (measured), vol = dB to add so every note has the same loudness. From FreePats «Spanish classical guitar» 2019-06-18 (Roberto), CC0 1.0: https://github.com/freepats/spanish-classical-guitar',
    'vibes': 'Vibraphone, soft mallets, soft layer, every three or four semitones (MIDI number = sounding pitch, measured: the source names them an octave lower), 3 s with a fade; other notes are pitch-shifted from the nearest one (below F3, the instrument\'s lowest bar, from F3). tune = cents to add at playback (measured), vol = dB to add so every note has the same loudness. From the Versilian Community Sample Library (Versilian Studios), CC0 1.0: https://github.com/sgossner/VCSL',
    'kit': 'The band\'s drum kit (speakers only). kinds: an audio.drum kind -> its layers, the first whose `below` is above the velocity plays (else the last); vol = dB to add so the kind is as loud against the double bass as the synthesised drum of that kind was; the overall kit level to tune by ear is KIT_GAIN in app/js/music/audio.js. Karoryfer «Unruly Drums» (CC0 1.0, https://github.com/sfzinstruments/karoryfer.unruly-drums) and VCSL clap and shaker (CC0 1.0, https://github.com/sgossner/VCSL); surdo = the kick a fourth lower.',
}


def pitched(name, files, harmonics):
    d = os.path.join(OUT, name)
    if os.path.isdir(d):
        for f in os.listdir(d):
            if f.endswith('.mp3'):
                os.remove(os.path.join(d, f))
    louds = {}
    for m, x in files.items():
        encode(x, os.path.join(d, f'{m}.mp3'))
    keys = {}
    for m in sorted(files):
        y = load(os.path.join(d, f'{m}.mp3'))
        louds[m] = loudness(y)
        keys[str(m)] = {'tune': int(round(-pitch_fft(y, m, harmonics)))}
    ref = float(np.median(list(louds.values())))
    for m in sorted(files):
        keys[str(m)]['vol'] = round(ref - louds[m], 1)
    write_map(os.path.join(d, 'map.json'), NOTES[name], {'keys': keys})
    print(name, 'reference loudness %.1f LUFS' % ref, {k: v for k, v in keys.items()})


def kit(files):
    d = os.path.join(OUT, 'kit')
    if os.path.isdir(d):
        for f in os.listdir(d):
            if f.endswith('.mp3'):
                os.remove(os.path.join(d, f))
    for n, x in files.items():
        encode(x, os.path.join(d, f'{n}.mp3'))
    louds = {n: loudness(load(os.path.join(d, f'{n}.mp3')), KIT_WIN) for n in files}
    # the reference: the double bass's key 36 as audio.bassNote plays it at vel 1 (x gain 1.5, + its map vol)
    bmap = json.load(open(os.path.join(OUT, 'bass', 'map.json'), encoding='utf-8'))['keys']
    bass = loudness(load(os.path.join(OUT, 'bass', '36.mp3')), KIT_WIN) + 20 * np.log10(1.5) + bmap['36']['vol']
    kinds = {}
    for kind, layers in KINDS.items():
        target = bass + SYNTH_REL[kind]
        kinds[kind] = [dict(file=f, **({'below': b} if b is not None else {}), vol=round(target - louds[f], 1)) for f, b in layers]
    write_map(os.path.join(d, 'map.json'), NOTES['kit'], {'kinds': kinds})
    print('kit: bass reference %.1f LUFS' % bass, json.dumps(kinds))


def build(dl):
    o, seams = build_organ(dl)
    print('organ loop joins, |x[loop_end] - x[loop_start]|:', {k: round(float(v), 5) for k, v in seams.items()})
    pitched('organ', o, [1, 2, 3, 4])
    pitched('guitar', build_guitar(dl), [1, 2, 3, 4, 5, 6])
    pitched('vibes', build_vibes(dl), [1])
    kit(build_kit(dl))


# ---------- check ----------
def volumedetect(path):
    err = subprocess.run([FF, '-hide_banner', '-nostats', '-i', path, '-af', 'volumedetect', '-f', 'null', '-'],
                         capture_output=True, text=True).stderr
    mean = float(err.split('mean_volume:')[1].split('dB')[0]); mx = float(err.split('max_volume:')[1].split('dB')[0])
    return mean, mx


def check():
    bad, worst = [], {}
    for name in ['organ', 'guitar', 'vibes', 'kit']:
        d = os.path.join(OUT, name)
        mp = json.load(open(os.path.join(d, 'map.json'), encoding='utf-8'))
        for f in sorted(os.listdir(d), key=lambda s: (len(s), s)):
            if not f.endswith('.mp3'):
                continue
            p = os.path.join(d, f); mean, mx = volumedetect(p)
            x = load(p); dur = len(x) / SR
            line = f'{name}/{f}: {dur:.2f} s, {os.path.getsize(p) // 1024} KB, mean {mean} dB, max {mx} dB'
            if mx > -1 or mean < -45:
                bad.append(line)
            if name != 'kit':
                m = int(f[:-4]); tune = mp['keys'][str(m)]['tune']
                acf = pitch_acf(x, m) + tune
                worst[name] = max(worst.get(name, 0), abs(acf))
                line += f', tune {tune:+d}, after it {acf:+.1f} cents (autocorrelation)'
            print(line)
        size = sum(os.path.getsize(os.path.join(d, f)) for f in os.listdir(d))
        print(f'== {name}: {size / 1024:.0f} KB')
    print('worst pitch after tune (cents):', {k: round(v, 1) for k, v in worst.items()})
    print('level problems:', bad or 'none')


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd in ('fetch', 'build') and len(sys.argv) == 3:
        (fetch if cmd == 'fetch' else build)(os.path.abspath(sys.argv[2]))
    elif cmd == 'check':
        check()
    else:
        print(__doc__); sys.exit(2)
