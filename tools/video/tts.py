"""Step 1 of the learning video: narrate every beat of script.json with an Indonesian AI voice,
then build the soundtrack.

Writes:
  out/audio/<scene>-<beat>-<hash>.mp3  one file per spoken line (cached)
  out/timeline.json                    start time and length of every beat (studio sync)
  out/mouth.json                       speech loudness per video frame (presenter lip sync)
  out/soundtrack.wav                   narration + sound effects + soft background music
Needs: pip install edge-tts imageio-ffmpeg numpy
The music is generated here (plucked-string synthesis), so it is original and free to publish.
"""
import asyncio
import hashlib
import json
import re
import os
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

import edge_tts
import imageio_ffmpeg
import numpy as np

HERE = Path(__file__).parent
OUT = HERE / 'out'
AUDIO = OUT / 'audio'
RATE = 44100
FPS = 25
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

# Timing (seconds): a short lead-in when a scene starts and a breath after each sentence.
SCENE_LEAD = {'class': 0.5, 'family': 0.3, 'test': 0.3, 'story': 0.8}
CARD_LEAD = 2.2  # a 'KEESOKAN HARINYA...' card before the scene
BEAT_GAP = 0.18
SCENE_TAIL = 0.35
MORPH_TIME = 1.6  # the studio animates a shape change over this long; give it time


def decode(mp3: Path) -> np.ndarray:
    raw = subprocess.run([FFMPEG, '-v', 'error', '-i', str(mp3), '-f', 's16le', '-ac', '1', '-ar', str(RATE), '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768


REKAMAN = HERE / 'rekaman'
REC_EXT = ('.wav', '.mp3', '.m4a', '.aac', '.ogg', '.opus', '.3gp', '.amr', '.webm')


def recording(n: int) -> Path | None:
    """A human recording for line n (e.g. rekaman/07.m4a), if the user added one."""
    for ext in REC_EXT:
        for name in (f'{n:02d}', f'{n}'):
            f = REKAMAN / f'{name}{ext}'
            if f.exists():
                return f
    return None


def decode_recording(path: Path) -> np.ndarray:
    """Decode a phone recording: trim silence at both ends and bring it to a steady loudness."""
    trim = 'silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.08'
    af = f'highpass=f=80,{trim},areverse,{trim},areverse,loudnorm=I=-18:TP=-2'
    raw = subprocess.run([FFMPEG, '-v', 'error', '-i', str(path), '-af', af, '-f', 's16le', '-ac', '1', '-ar', str(RATE), '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768


# ---------- expressive speech ----------
# The free Indonesian voices sound flat when every line has the same speed and pitch.
# Each line gets a speed/pitch from its acting hint, and each sentence is spoken separately
# so questions and exclamations keep their own intonation.
EMOTIONS = [
    (('panik', 'kaget', 'girang', 'heboh'), 18, 8),
    (('semangat', 'ceria', 'senang', 'bangga', 'kagum', 'puas'), 12, 5),
    (('sok', 'yakin', 'menantang', 'iseng', 'licik', 'becanda', 'ketawa', 'gemas'), 10, 3),
    (('curiga', 'polos', 'mikir', 'baru paham'), 4, -2),
    (('pasrah',), 0, -4),
    (('pelan', 'langkah', 'jelas', 'sabar', 'menjelaskan', 'guru', 'tenang', 'menunjuk', 'tegas', 'mengajak', 'rahasia', 'memuji'), 4, 0),
]


def prosody(hint: str, base_rate: int) -> tuple[int, int]:
    h = hint.lower()
    for words, rate, pitch in EMOTIONS:
        if any(w in h for w in words):
            return base_rate + rate - 10, pitch
    return base_rate, 0


def sentences(text: str) -> list[tuple[str, float]]:
    """Split a line into sentences with the pause that follows each (longer after '...')."""
    parts = re.findall(r'[^.!?…]+(?:\.\.\.|…|[.!?]+)?', text)
    out = []
    for p in parts:
        p = p.strip()
        if not p:
            continue
        pause = 0.38 if p.endswith(('...', '…')) else 0.16
        out.append((p.rstrip('.…').strip() + ('.' if p.endswith(('...', '…')) else '') if p.endswith(('...', '…')) else p, pause))
    return out


# ---------- ElevenLabs (expressive voices, chosen by the owner 2026-11-29) ----------
# The key is read from tools/video/elevenlabs-key.txt (git-ignored) or ELEVENLABS_API_KEY.
# It is only used by this local tool, never by the app.
KEY_FILE = HERE / 'elevenlabs-key.txt'
EL_API = 'https://api.elevenlabs.io/v1'
EL_MODEL = 'eleven_multilingual_v2'
# Preferred premade voices (young, lively); overridable in script.json "elevenlabs": {"atik": "<name or id>"}.
EL_DEFAULT = {'atik': 'Jessica', 'russel': 'Liam'}


def el_key() -> str | None:
    key = os.environ.get('ELEVENLABS_API_KEY', '').strip()
    if not key and KEY_FILE.exists():
        key = KEY_FILE.read_text(encoding='utf-8-sig').strip()
    return key or None


def el_request(path: str, key: str, body: dict | None = None) -> bytes:
    req = urllib.request.Request(EL_API + path, headers={'xi-api-key': key, 'Content-Type': 'application/json', 'Accept': '*/*'},
                                 data=json.dumps(body).encode() if body is not None else None, method='POST' if body is not None else 'GET')
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode('utf-8', 'replace')[:300]
        if e.code == 401:
            sys.exit('ElevenLabs: API key ditolak (401). Periksa isi elevenlabs-key.txt. ' + detail)
        if e.code in (402, 429) or 'quota' in detail:
            sys.exit('ElevenLabs: jatah karakter habis atau terlalu banyak permintaan. ' + detail)
        raise


def el_voices(key: str, wanted: dict) -> dict:
    """Resolve voice names to ids from the account's voices; list them in out/elevenlabs-voices.txt."""
    data = json.loads(el_request('/voices', key))['voices']
    (OUT / 'elevenlabs-voices.txt').write_text(
        '\n'.join(f"{v['name']:<24} {v['voice_id']}  {v.get('labels', {})}" for v in data), encoding='utf-8')
    out = {}
    for who, want in wanted.items():
        match = next((v for v in data if v['voice_id'] == want or v['name'].lower().startswith(want.lower())), None)
        if not match:
            gender = 'female' if who == 'atik' else 'male'
            match = next((v for v in data if v.get('labels', {}).get('gender') == gender), data[0])
        out[who] = match['voice_id']
        print(f"ElevenLabs: {who} = {match['name']}", flush=True)
    return out


# Acting directions for Eleven v3, from each line's hint (v3 understands English audio tags).
V3_TAGS = [
    (('panik',), 'panicked'), (('kaget',), 'surprised'), (('girang', 'semangat', 'ceria'), 'excited'),
    (('ketawa',), 'laughs'), (('licik',), 'mischievously'), (('menantang', 'iseng', 'becanda'), 'playfully'),
    (('sok', 'yakin'), 'confidently'), (('gemas',), 'exasperated'), (('curiga',), 'suspicious'),
    (('polos',), 'curious'), (('mikir', 'baru paham'), 'thoughtfully'), (('pasrah',), 'sighs'),
    (('bangga', 'puas'), 'proudly'), (('kagum',), 'amazed'), (('memuji',), 'warmly'),
    (('pelan', 'langkah', 'jelas', 'sabar', 'menjelaskan', 'guru', 'tenang', 'menunjuk', 'tegas', 'mengajak', 'rahasia'), 'warmly, like a friendly tutor'),
]


def v3_tag(hint: str) -> str:
    h = hint.lower()
    return next((f'[{tag}] ' for words, tag in V3_TAGS if any(w in h for w in words)), '')


def el_speak(text: str, voice_id: str, key: str, prev_text: str, next_text: str, path: Path, model: str = EL_MODEL, hint: str = '') -> None:
    if model == 'eleven_v3':
        # v3 takes acting tags in the text; it does not support previous/next context.
        body = {'text': v3_tag(hint) + text, 'model_id': model, 'voice_settings': {'stability': 0.5, 'similarity_boost': 0.8}}
        path.write_bytes(el_request(f'/text-to-speech/{voice_id}?output_format=mp3_44100_128', key, body))
        return
    body = {
        'text': text,
        'model_id': model,
        # Lower stability = more emotion in the delivery; style adds acting.
        'voice_settings': {'stability': 0.32, 'similarity_boost': 0.78, 'style': 0.55, 'use_speaker_boost': True},
        'previous_text': prev_text,
        'next_text': next_text,
    }
    for attempt in range(4):
        try:
            path.write_bytes(el_request(f'/text-to-speech/{voice_id}?output_format=mp3_44100_128', key, body))
            return
        except urllib.error.HTTPError:
            if attempt == 3:
                raise
        except urllib.error.URLError:
            if attempt == 3:
                raise


async def speak_line(text: str, hint: str, v: dict, path_base: Path) -> np.ndarray:
    """Speak a line sentence by sentence with emotion-based speed and pitch; returns PCM."""
    # Free fallback: plain voice (the pitch tricks sounded off-key to the owner).
    rate, pitch = int(v['rate'].rstrip('%')), 0
    chunks = []
    for k, (sent, pause) in enumerate(sentences(text)):
        r, ptc = rate, pitch
        vv = {'voice': v['voice'], 'rate': f'{r:+d}%', 'pitch': f'{ptc:+d}Hz'}
        key = hashlib.sha1(f"{vv}|{sent}".encode()).hexdigest()[:10]
        mp3 = path_base.parent / f'{path_base.name}-{k}-{key}.mp3'
        if not mp3.exists():
            await speak(sent, vv, mp3)
        try:
            pcm = decode(mp3)
        except subprocess.CalledProcessError:
            mp3.unlink()
            await speak(sent, vv, mp3)
            pcm = decode(mp3)
        chunks += [trim(pcm), np.zeros(int(pause * RATE), np.float32)]
    return np.concatenate(chunks[:-1]) if chunks else np.zeros(1, np.float32)


def trim(pcm: np.ndarray, thr: float = 0.01) -> np.ndarray:
    """Cut the silence the voice service adds before and after each sentence (keep 40 ms)."""
    idx = np.where(np.abs(pcm) > thr)[0]
    if len(idx) == 0:
        return pcm
    pad = int(0.04 * RATE)
    return pcm[max(0, idx[0] - pad): idx[-1] + pad]


async def speak(text: str, v: dict, path: Path) -> None:
    # The online voice service sometimes drops a connection: try a few times.
    for attempt in range(5):
        try:
            await edge_tts.Communicate(text, v['voice'], rate=v['rate'], pitch=v['pitch']).save(str(path))
            return
        except Exception:  # noqa: BLE001 - network errors of several kinds
            path.unlink(missing_ok=True)
            if attempt == 4:
                raise
            await asyncio.sleep(2 + attempt * 2)


# ---------- sound effects ----------
def env(n: int, attack: float, decay: float) -> np.ndarray:
    t = np.arange(n) / RATE
    return np.minimum(1, t / max(attack, 1e-4)) * np.exp(-t / decay)


def tone(freq: float, dur: float, decay: float, vol: float) -> np.ndarray:
    n = int(dur * RATE)
    t = np.arange(n) / RATE
    return (np.sin(2 * np.pi * freq * t) * env(n, 0.004, decay) * vol).astype(np.float32)


def chime() -> np.ndarray:
    # Two bright bell notes (correct answer).
    a = tone(1046.5, 0.9, 0.35, 0.22) + tone(2093, 0.9, 0.2, 0.06)
    b = tone(1568, 1.0, 0.45, 0.22) + tone(3136, 1.0, 0.25, 0.05)
    out = np.zeros(int(1.2 * RATE), np.float32)
    out[: len(a)] += a
    s = int(0.12 * RATE)
    out[s: s + len(b)] += b
    return out


def tick() -> np.ndarray:
    return tone(1800, 0.06, 0.012, 0.12)


def pop() -> np.ndarray:
    n = int(0.12 * RATE)
    t = np.arange(n) / RATE
    freq = 500 + 900 * t / 0.12
    return (np.sin(2 * np.pi * np.cumsum(freq) / RATE) * env(n, 0.002, 0.03) * 0.13).astype(np.float32)


def buzzer() -> np.ndarray:
    # A playful "tetot" for Beru's wrong guesses: two low notes.
    def part(f: float, d: float) -> np.ndarray:
        n = int(d * RATE)
        t = np.arange(n) / RATE
        w = np.sign(np.sin(2 * np.pi * f * t)) * 0.6 + np.sin(2 * np.pi * f * t) * 0.4
        return (w * env(n, 0.005, d * 0.8) * 0.09).astype(np.float32)
    return np.concatenate([part(330, 0.16), part(247, 0.32)])


def morph_sweep() -> np.ndarray:
    n = int(0.9 * RATE)
    t = np.arange(n) / RATE
    freq = 300 + 700 * (t / 0.9) ** 1.5
    shape = np.sin(np.pi * t / 0.9)
    return (np.sin(2 * np.pi * np.cumsum(freq) / RATE) * shape * 0.06).astype(np.float32)


def whoosh() -> np.ndarray:
    n = int(0.45 * RATE)
    rng = np.random.default_rng(7)
    noise = rng.standard_normal(n).astype(np.float32)
    # Smooth the noise (low-pass) and shape it as a swell.
    k = 24
    noise = np.convolve(noise, np.ones(k) / k, mode='same')
    shape = np.sin(np.pi * np.arange(n) / n) ** 2
    return noise * shape * 0.18


# ---------- background music ----------
def pluck(freq: float, dur: float) -> np.ndarray:
    """Karplus-Strong plucked string."""
    n = int(dur * RATE)
    period = int(RATE / freq)
    rng = np.random.default_rng(int(freq))
    buf = rng.uniform(-1, 1, period).astype(np.float32)
    out = np.empty(n, np.float32)
    for i in range(n):
        j = i % period
        out[i] = buf[j]
        buf[j] = 0.497 * (buf[j] + buf[(j + 1) % period])
    return out


def music(length: float) -> np.ndarray:
    bpm = 112
    eighth = 60 / bpm / 2
    # C - G - Am - F, one bar each; arpeggio of chord tones.
    note = lambda m: 440 * 2 ** ((m - 69) / 12)  # noqa: E731
    chords = [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]]
    pattern = [0, 1, 2, 1, 3, 1, 2, 1]  # index into chord (3 = root an octave up)
    cache: dict[int, np.ndarray] = {}

    def p(m: int) -> np.ndarray:
        if m not in cache:
            cache[m] = pluck(note(m), 1.2)
        return cache[m]

    out = np.zeros(int((length + 2) * RATE), np.float32)
    bar = 8 * eighth
    t = 0.0
    k = 0
    while t < length:
        chord = chords[k % 4]
        for i, idx in enumerate(pattern):
            m = chord[idx] + 12 if idx < 3 else chord[0] + 24
            s = int((t + i * eighth) * RATE)
            w = p(m) * (0.55 if i % 2 else 0.75)
            out[s: s + len(w)] += w[: len(out) - s]
        # Soft bass on beats 1 and 3.
        for beat in (0, 4):
            b = tone(note(chord[0] - 12), 0.8, 0.35, 0.5)
            s = int((t + beat * eighth) * RATE)
            out[s: s + len(b)] += b[: len(out) - s]
        t += bar
        k += 1
    out = out[: int(length * RATE)]
    out /= np.max(np.abs(out)) + 1e-9
    fade_in = np.minimum(1, np.arange(len(out)) / (1.5 * RATE))
    fade_out = np.minimum(1, (len(out) - np.arange(len(out))) / (3 * RATE))
    return out * fade_in * fade_out


async def main() -> None:
    script = json.loads((HERE / 'script.json').read_text(encoding='utf-8'))
    AUDIO.mkdir(parents=True, exist_ok=True)
    voices = script['voices']
    key = el_key()
    el_ids = el_voices(key, {**EL_DEFAULT, **script.get('elevenlabs', {})}) if key else {}
    el_model = script.get('elevenlabs_model', EL_MODEL)
    flat = [b['say'] for sc in script['scenes'] for b in sc['beats']]
    print('Suara: ' + ('ElevenLabs' if key else 'Edge (gratis, tanpa ElevenLabs key)'), flush=True)
    timeline = []
    speaker_track: dict[str, list[np.ndarray]] = {who: [] for who in voices}
    t = 0.0
    track = []
    line_no = 0
    used_recordings = 0
    for scene in script['scenes']:
        lead = CARD_LEAD if scene.get('card') else SCENE_LEAD.get(scene['type'], 0.3)
        scene_start = t
        track.append(np.zeros(int(lead * RATE), np.float32))
        for who in voices:
            speaker_track[who].append(np.zeros(int(lead * RATE), np.float32))
        t += lead
        beats = []
        for i, beat in enumerate(scene['beats']):
            line_no += 1
            rec = recording(line_no)
            # The file name holds a hash of the text and speed, so edited lines are spoken again.
            v = voices[beat['who']]
            if rec:
                pcm = decode_recording(rec)
            elif key:
                vid = el_ids[beat['who']]
                h = hashlib.sha1(f"{vid}|{el_model}|{beat.get('hint', '')}|{beat['say']}".encode()).hexdigest()[:10]
                mp3 = AUDIO / f"el-{scene['id']}-{i}-{h}.mp3"
                if not mp3.exists():
                    prev_t = flat[line_no - 2] if line_no > 1 else ''
                    next_t = flat[line_no] if line_no < len(flat) else ''
                    el_speak(beat['say'], vid, key, prev_t, next_t, mp3, el_model, beat.get('hint', ''))
                pcm = trim(decode(mp3))
            else:
                pcm = await speak_line(beat['say'], beat.get('hint', ''), v, AUDIO / f"{scene['id']}-{i}")
            speech = len(pcm) / RATE
            pause = float(beat.get('quiz', {}).get('seconds', 0))
            if beat.get('verdict'):
                pause += 0.5
            # A shape change needs time to be seen before the next line.
            if beat.get('fig', {}).get('morph'):
                pause += max(0.0, MORPH_TIME + 0.3 - speech)
            gap = BEAT_GAP + pause
            length = speech + gap
            beats.append({'start': round(t, 3), 'speech': round(speech, 3), 'length': round(length, 3)})
            # Keep sample count exact so the timeline never drifts.
            silence = np.zeros(int(round((t + length) * RATE)) - int(round(t * RATE)) - len(pcm), np.float32)
            track += [pcm, silence]
            for who in voices:
                speaker_track[who] += [pcm if who == beat['who'] else np.zeros_like(pcm), silence]
            t += length
            used_recordings += 1 if rec else 0
            print(f"{line_no:02d} {scene['id']:>13} {i}: {speech:5.1f}s {'(rekaman)' if rec else ''}", flush=True)
        tail = np.zeros(int(round((t + SCENE_TAIL) * RATE)) - int(round(t * RATE)), np.float32)
        track.append(tail)
        for who in voices:
            speaker_track[who].append(tail)
        t += SCENE_TAIL
        timeline.append({'id': scene['id'], 'type': scene['type'], 'start': round(scene_start, 3), 'lead': lead, 'end': round(t, 3), 'beats': beats})

    voice_track = np.concatenate(track)
    total = len(voice_track)

    # Lip sync: loudness per video frame and speaker, 0..1.
    hop = RATE // FPS
    frames = total // hop

    def loudness(x: np.ndarray) -> np.ndarray:
        rms = np.sqrt(np.mean(x[: frames * hop].reshape(frames, hop) ** 2, axis=1))
        return np.clip(rms / (np.percentile(rms[rms > 0.01], 90) + 1e-9), 0, 1)

    mouths = {who: loudness(np.concatenate(parts)) for who, parts in speaker_track.items()}
    mouth = np.maximum.reduce(list(mouths.values()))
    (OUT / 'mouth.json').write_text(json.dumps({who: [round(float(x), 2) for x in m] for who, m in mouths.items()}), encoding='utf-8')

    # Sound effects at moments the studio animates.
    sfx = np.zeros(total + RATE * 2, np.float32)

    def put(at: float, clip: np.ndarray) -> None:
        s = int(at * RATE)
        sfx[s: s + len(clip)] += clip[: len(sfx) - s]

    for scene, timed in zip(script['scenes'], timeline):
        if timed['start'] > 0:
            put(max(0, timed['start'] - 0.2), whoosh())
        for beat, tb in zip(scene['beats'], timed['beats']):
            if beat.get('quiz'):
                for k in range(int(beat['quiz']['seconds'])):
                    put(tb['start'] + tb['speech'] + k, tick())
            if beat.get('verdict') == 'right':
                put(tb['start'] + tb['speech'], chime())
            if beat.get('verdict') == 'wrong':
                put(tb['start'] + tb['speech'], buzzer())
            if beat.get('fig', {}).get('morph'):
                put(tb['start'] + 0.2, morph_sweep())
        if scene.get('title'):
            put(timed['start'] + 0.15, pop())
            put(timed['start'] + 0.45, pop())
        if scene['type'] == 'family':
            seen = 0
            for beat, tb in zip(scene['beats'], timed['beats']):
                if beat.get('reveal', 0) > seen:
                    seen = beat['reveal']
                    put(tb['start'] + 0.3, pop())
    sfx = sfx[:total]

    # Music, ducked while the characters speak.
    bg = music(total / RATE)
    # Smooth at frame rate (cheap), then stretch to samples.
    # Music only in longer pauses (scene changes, intro, outro): near silent while anyone speaks.
    talking = np.convolve((mouth > 0.05).astype(np.float32), np.ones(31) / 31, mode='same')
    duck_frames = 1 - 0.93 * np.clip(talking * 4, 0, 1)
    duck = np.repeat(duck_frames, hop)
    duck = np.pad(duck, (0, total - len(duck)), constant_values=1.0)[:total]
    mix = voice_track * 0.95 + sfx + bg * 0.11 * duck
    mix /= max(1.0, float(np.max(np.abs(mix))) / 0.98)

    def write(name: str, data: np.ndarray) -> None:
        pcm = (np.clip(data, -1, 1) * 32767).astype(np.int16)
        subprocess.run([FFMPEG, '-v', 'error', '-y', '-f', 's16le', '-ac', '1', '-ar', str(RATE), '-i', '-', str(OUT / name)],
                       input=pcm.tobytes(), check=True)

    write('narration.wav', voice_track)
    write('soundtrack.wav', mix)
    (OUT / 'timeline.json').write_text(json.dumps({'duration': round(t, 3), 'fps': FPS, 'scenes': timeline}, indent=1), encoding='utf-8')
    print(f'rekaman dipakai: {used_recordings} dari {line_no} kalimat')
    print(f'total {t / 60:.2f} min')


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
