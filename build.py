"""Repack the local textures for file:// and make the single-file edition."""
import base64
from pathlib import Path
import re
import json

here = Path(__file__).resolve().parent
def pack(path, kind='image/webp'):
    return f'data:{kind};base64,' + base64.b64encode(path.read_bytes()).decode('ascii')

def sheet(name):
    """A style sheet with its font inside, for the pages that are one file."""
    notice = ''
    if name == 'style.css':
        notice = ('/* Singing Bowls © 2026 Anastasia Chestnykh\n'
                  'Code: https://polyformproject.org/licenses/noncommercial/1.0.0\n'
                  'Media: https://creativecommons.org/licenses/by-nc-sa/4.0/\n'
                  + (here / 'vendor/noto-serif.LICENSE').read_text() + '*/\n')
    return notice + re.sub(r'url\((vendor/[^)]+\.woff2)\)', lambda m: f'url({pack(here / m[1], "font/woff2")})',
                  (here / name).read_text())

def build():
    # Keep the original panoramas on disk without loading two sets on mobile.
    names = {'himalaya': 'lake', 'annapurna': 'garden', 'bronze-silk': 'craft'}
    paths = {names.get(p.stem, p.stem): p for p in sorted((here / 'assets').rglob('*.webp'))
             if p.stem not in ('lake', 'garden', 'flags', 'stone', 'rug', 'hills')}
    images = {key: pack(p) for key, p in paths.items()}
    palette = 'const bowlArt=' + json.dumps(images, separators=(',', ':')) + '\n'
    local = {key: str(p.relative_to(here)) if p.parent.name == 'still' else images[key] for key,p in paths.items()}
    (here / 'assets/palette.js').write_text('const bowlArt=' + json.dumps(local, separators=(',', ':')) + '\n')
    page = (here / 'index.html').read_text()
    # Inline scripts in document order, including i18n.js before the instrument.
    def script(match):
        path = match[1]
        text = palette if path == 'assets/palette.js' else (here / path).read_text()
        if path == 'vendor/geometry.js':
            text = '/*\n' + (here / 'vendor/three.LICENSE').read_text() + '\n*/\n' + text
        return '<script>' + text.replace('</script', r'<\/script') + '</script>'
    page = re.sub(r'<script src="([^"]+)"></script>', script, page)
    page = re.sub(r'<link rel="stylesheet" href="([^"]+)">', lambda m: '<style>' + sheet(m[1]) + '</style>', page)
    (here / 'dist').mkdir(exist_ok=True)
    (here / 'dist/singing-bowls.html').write_text(page)

if __name__ == '__main__':
    build()
