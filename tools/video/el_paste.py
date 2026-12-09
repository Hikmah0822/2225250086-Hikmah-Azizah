"""Make the two paste-in scripts for the ElevenLabs website (free accounts cannot use library
voices through the API), and split the two downloaded audio files back into one file per line.

  python el_paste.py            -> "Naskah ElevenLabs - Atik (Siti).txt" and "... Russel (Reyy).txt"
  python el_paste.py split      -> reads rekaman/atik.mp3 + rekaman/russel.mp3, writes rekaman/NN.wav

Splitting: each speaker's audio is cut at silences. The cut points are chosen so the pieces
match the expected length of each line (from its text length), which is robust to the short
pauses inside a line ("..."). tts.py then uses rekaman/NN.wav as the voice for line NN.
"""
import json
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
import numpy as np

HERE = Path(__file__).parent
ROOT = HERE.parents[1]
REC = HERE / 'rekaman'
RATE = 44100
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
SPEAKERS = {'atik': 'Atik (Siti)', 'russel': 'Russel (Reyy)'}

sys.path.insert(0, str(HERE))
from tts import v3_tag  # noqa: E402  (same acting tags as the API path)


def lines() -> list[tuple[int, str, str, str]]:
    """(global number, who, text, tag) for every spoken line, in video order."""
    script = json.loads((HERE / 'script.json').read_text(encoding='utf-8'))
    out, n = [], 0
    for scene in script['scenes']:
        for beat in scene['beats']:
            n += 1
            out.append((n, beat['who'], beat['say'], v3_tag(beat.get('hint', ''))))
    return out


MAX_CHARS = 2400  # stay well under the website's per-generation limit


def parts(who: str) -> list[list[tuple[int, str, str, str]]]:
    """A speaker's lines grouped into paste-sized parts."""
    out: list[list[tuple[int, str, str, str]]] = [[]]
    size = 0
    for x in (x for x in lines() if x[1] == who):
        add = len(x[3]) + len(x[2]) + 2
        if out[-1] and size + add > MAX_CHARS:
            out.append([])
            size = 0
        out[-1].append(x)
        size += add
    return out


def part_name(who: str, k: int, count: int) -> str:
    return f'{who}{k}' if count > 1 else who


def write_paste_files() -> None:
    for old in ROOT.glob('Naskah ElevenLabs - *.txt'):
        old.unlink()
    for who, label in SPEAKERS.items():
        ps = parts(who)
        for k, mine in enumerate(ps, 1):
            body = '\n\n'.join(f'{tag}{text}' for _, _, text, tag in mine)
            suffix = f' bagian {k}' if len(ps) > 1 else ''
            path = ROOT / f'Naskah ElevenLabs - {label}{suffix}.txt'
            path.write_text(body + '\n', encoding='utf-8-sig')
            print(f'{path.name}: {len(mine)} kalimat, {len(body)} karakter -> simpan audionya sebagai {part_name(who, k, len(ps))}.mp3')


def decode(path: Path) -> np.ndarray:
    raw = subprocess.run([FFMPEG, '-v', 'error', '-i', str(path), '-f', 's16le', '-ac', '1', '-ar', str(RATE), '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768


def silences(pcm: np.ndarray, hop: float = 0.01, thr_db: float = -40, min_len: float = 0.18) -> list[tuple[float, float]]:
    """Silent stretches (start, end) in seconds."""
    n = int(hop * RATE)
    frames = len(pcm) // n
    rms = np.sqrt(np.mean(pcm[: frames * n].reshape(frames, n) ** 2, axis=1) + 1e-12)
    quiet = 20 * np.log10(rms / (np.max(rms) + 1e-12)) < thr_db
    out, start = [], None
    for i, q in enumerate(quiet):
        if q and start is None:
            start = i
        if not q and start is not None:
            if (i - start) * hop >= min_len:
                out.append((start * hop, i * hop))
            start = None
    return out


def choose_cuts(total: float, gaps: list[tuple[float, float]], weights: list[float]) -> list[float]:
    """Pick len(weights)-1 cut points among the gaps so piece lengths best match the weights.
    Dynamic programming over gaps; longer gaps are slightly preferred."""
    k = len(weights) - 1
    if len(gaps) < k:
        sys.exit(f'Audio punya {len(gaps) + 1} bagian, padahal butuh {k + 1} kalimat. Pastikan setiap kalimat dipisah baris kosong.')
    # Pauses between lines (blank line in the pasted text) are much longer than pauses inside
    # a line. If the k longest gaps stand out clearly, they are the line breaks.
    by_len = sorted(gaps, key=lambda g: g[1] - g[0], reverse=True)
    if len(by_len) == k or (by_len[k - 1][1] - by_len[k - 1][0]) > 1.25 * (by_len[k][1] - by_len[k][0]):
        return sorted((a + b) / 2 for a, b in by_len[:k])
    cum = np.cumsum(weights)[:-1] / sum(weights) * total  # expected cut times
    mids = [(a + b) / 2 for a, b in gaps]
    lens = [b - a for a, b in gaps]
    inf = float('inf')
    # dp[j][g]: best cost placing cut j at gap g
    dp = [[inf] * len(gaps) for _ in range(k)]
    back = [[-1] * len(gaps) for _ in range(k)]
    for g in range(len(gaps)):
        dp[0][g] = abs(mids[g] - cum[0]) - 3 * lens[g]
    for j in range(1, k):
        best, arg = inf, -1
        for g in range(len(gaps)):
            if g > 0 and dp[j - 1][g - 1] < best:
                best, arg = dp[j - 1][g - 1], g - 1
            if arg >= 0:
                dp[j][g] = best + abs(mids[g] - cum[j]) - 3 * lens[g]
                back[j][g] = arg
    g = int(np.argmin(dp[k - 1]))
    cuts = []
    for j in range(k - 1, -1, -1):
        cuts.append(mids[g])
        g = back[j][g]
    return sorted(cuts)


def align_cuts(src: Path, texts: list[str]) -> list[float] | None:
    """Cut points from ElevenLabs forced alignment (word timings), or None if unavailable."""
    import re
    import urllib.error
    import urllib.request
    import uuid

    from tts import el_key

    key = el_key()
    if not key:
        return None
    transcript = '\n'.join(texts)
    boundary = uuid.uuid4().hex
    parts_ = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="text"\r\n\r\n{transcript}\r\n'.encode(),
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{src.name}"\r\nContent-Type: audio/mpeg\r\n\r\n'.encode(),
        src.read_bytes(),
        f'\r\n--{boundary}--\r\n'.encode(),
    ]
    req = urllib.request.Request('https://api.elevenlabs.io/v1/forced-alignment', data=b''.join(parts_), method='POST',
                                 headers={'xi-api-key': key, 'Content-Type': f'multipart/form-data; boundary={boundary}'})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            words = [w for w in json.loads(r.read())['words'] if w['text'].strip()]
    except urllib.error.HTTPError as e:
        print(f'Penyelarasan ElevenLabs tidak bisa dipakai ({e.code}): {e.read()[:160]!r}. Pakai potong-jeda.')
        return None
    counts = [len(re.findall(r'\S+', t)) for t in texts]
    if sum(counts) != len(words):
        print(f'Jumlah kata tidak cocok ({len(words)} vs {sum(counts)}). Pakai potong-jeda.')
        return None
    cuts, i = [], 0
    for c in counts[:-1]:
        i += c
        cuts.append((words[i - 1]['end'] + words[i]['start']) / 2)
    return cuts


def split() -> None:
    jobs = []
    for who, label in SPEAKERS.items():
        ps = parts(who)
        jobs += [(part_name(who, k, len(ps)), label, mine) for k, mine in enumerate(ps, 1)]
    for name, label, mine in jobs:
        src = next((p for p in REC.glob(f'{name}.*') if p.suffix.lower() in ('.mp3', '.wav', '.m4a', '.ogg', '.opus')), None)
        if not src:
            sys.exit(f'Belum ada file rekaman/{name}.mp3 ({label}).')
        pcm = decode(src)
        total = len(pcm) / RATE
        cuts = align_cuts(src, [text for _, _, text, _ in mine])
        if cuts is None:
            gaps = [g for g in silences(pcm) if 0.3 < (g[0] + g[1]) / 2 < total - 0.3]
            cuts = choose_cuts(total, gaps, [len(text) + 8 for _, _, text, _ in mine])
        bounds = [0.0, *cuts, total]
        for (n, _, text, _), a, b in zip(mine, bounds[:-1], bounds[1:]):
            piece = pcm[int(a * RATE): int(b * RATE)]
            out = REC / f'{n:02d}.wav'
            subprocess.run([FFMPEG, '-v', 'error', '-y', '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-i', '-', str(out)],
                           input=piece.astype(np.float32).tobytes(), check=True)
            print(f'{n:02d} {label:<14} {b - a:5.1f}s  {text[:50]}')


if __name__ == '__main__':
    split() if sys.argv[1:] == ['split'] else write_paste_files()
