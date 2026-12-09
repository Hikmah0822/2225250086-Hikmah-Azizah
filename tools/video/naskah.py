"""Write the voice-recording script (Naskah Rekaman Suara.txt) from script.json.

Each line gets a number; a recording saved as tools/video/rekaman/<number>.m4a (or .mp3/.wav/...)
replaces the AI voice for that line the next time tts.py runs.
"""
import json
from pathlib import Path

HERE = Path(__file__).parent
ROOT = HERE.parents[1]
NAMES = {'atik': 'ATIK (cewek)', 'russel': 'RUSSEL (cowok)'}
SCENE_NAMES = {'hook': 'Pembuka', 'family': 'Keluarga Segiempat', 'test': 'Tes Terakhir', 'ending': 'Keesokan Harinya'}


def main() -> None:
    script = json.loads((HERE / 'script.json').read_text(encoding='utf-8'))
    out = [
        'NASKAH REKAMAN SUARA',
        f"Video: {script['title']}",
        '',
        'CARA MEREKAM',
        '1. Pakai aplikasi perekam suara di HP, di ruangan yang sepi (tanpa kipas/TV).',
        '2. Satu kalimat = satu file. Beri nama file sesuai NOMOR, misalnya 01.m4a, 02.m4a, dst.',
        '3. Bicara santai seperti ngobrol sama teman, ikuti arahan ekspresi. Jangan dibaca datar.',
        '4. Jarak HP kira-kira sejengkal dari mulut. Diam 1 detik sebelum dan sesudah bicara.',
        '5. Boleh direkam ulang sampai pas. Kalau ada yang belum direkam, video tetap pakai suara AI.',
        '6. Taruh semua file di folder: tools/video/rekaman/',
        '',
        'NO | TOKOH | EKSPRESI | KALIMAT',
        '-' * 70,
    ]
    n = 0
    for scene in script['scenes']:
        out.append('')
        out.append(f"== Adegan: {scene.get('label') or SCENE_NAMES.get(scene['id'], scene['id'])} ==")
        for beat in scene['beats']:
            n += 1
            out.append(f"{n:02d} | {NAMES[beat['who']]} | ({beat.get('hint', 'santai')})")
            out.append(f"     \"{beat['say']}\"")
    out += ['', f'Total: {n} kalimat. Atik: {sum(1 for s in script["scenes"] for b in s["beats"] if b["who"] == "atik")}, '
            f'Russel: {sum(1 for s in script["scenes"] for b in s["beats"] if b["who"] == "russel")}.']
    path = ROOT / 'Naskah Rekaman Suara.txt'
    # BOM so Windows Notepad shows the text correctly.
    path.write_text('\n'.join(out) + '\n', encoding='utf-8-sig')
    (HERE / 'rekaman').mkdir(exist_ok=True)
    print(f'{n} kalimat -> {path}')


if __name__ == '__main__':
    main()
