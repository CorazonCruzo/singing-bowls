"""Repack the local textures for file:// and make the single-file edition."""
import base64
from pathlib import Path
import re
import json

here = Path(__file__).resolve().parent
def pack(path):
    return 'data:image/webp;base64,' + base64.b64encode(path.read_bytes()).decode('ascii')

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
    def script(match):
        path = match[1]
        text = palette if path == 'assets/palette.js' else (here / path).read_text()
        if path == 'vendor/geometry.js':
            text = '/*\n' + (here / 'vendor/three.LICENSE').read_text() + '\n*/\n' + text
        return '<script>' + text.replace('</script', r'<\/script') + '</script>'
    page = re.sub(r'<script src="([^"]+)"></script>', script, page)
    page = re.sub(r'<link rel="stylesheet" href="([^"]+)">', lambda m: '<style>' + (here / m[1]).read_text() + '</style>', page)
    (here / 'dist').mkdir(exist_ok=True)
    (here / 'dist/singing-bowls.html').write_text(page)

if __name__ == '__main__':
    build()
