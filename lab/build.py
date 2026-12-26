"""Make the offline A/B study with the same scene as the main instrument."""
from pathlib import Path
import base64
import sys

here = Path(__file__).resolve().parent
project = here.parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(project))
from build import sheet as packed_sheet

def read(name):
    return (project / name).read_text()

html = read('index.html')
page = html[:html.index('<nav id="modes"')].replace('data-i18n="app"', 'data-i18n="lab"').replace('Singing Bowls','Resonance')
page += '<nav id="tools" data-label="tools">' + html[html.index('<button id="mute"'):html.index('<button id="menuButton"')]
page += '''<button id="help" data-label="about">?</button>
<button id="full" data-label="full"><svg><use href="#expand"/></svg></button></nav></header>
<main id="stage" class="many" data-label="instrument"></main>'''
for sheet in ['style.css','studio.css']:
    page = page.replace(f'<link rel="stylesheet" href="{sheet}">','<style>'+packed_sheet(sheet)+'</style>')
page += '<style>'+read('lab/study.css')+'</style>'+read('lab/controls.html')
palette = read('assets/palette.js')
for image in (project / 'assets/still').glob('*.webp'):
    palette = palette.replace(str(image.relative_to(project)),
                              'data:image/webp;base64,'+base64.b64encode(image.read_bytes()).decode())
parts = ['/*'+read('vendor/three.LICENSE')+'*/', read('vendor/geometry.js'),palette,
         read('water.js'),read('materials.js'),read('scene.js'),read('terrace.js'),read('gesture.js'),read('mallet.js'),read('modes.js'),read('sound.js'),
         read('i18n.js'),read('ahead.js'),read('bowl.js'),read('lab/study.js')]
page += '<script>\n'+';\n'.join(parts)+'\n</script></body></html>'
(project / 'dist').mkdir(exist_ok=True)
(project / 'dist/echo.html').write_text(page)
