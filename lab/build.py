"""Make the offline A/B study with the same scene as the main instrument."""
from pathlib import Path
import base64

here = Path(__file__).resolve().parent
project = here.parent

def read(name):
    return (project / name).read_text()

html = read('index.html')
page = html[:html.index('<nav id="modes"')].replace('Поющие чаши','Послезвучие')
page += '<nav id="tools">' + html[html.index('<button id="mute"'):html.index('<button id="menuButton"')]
page += '''<button id="help" aria-label="О пробе">?</button>
<button id="full" aria-label="На весь экран"><svg><use href="#expand"/></svg></button></nav></header>
<main id="stage" class="many" aria-label="Инструмент"></main>'''
for sheet in ['style.css','studio.css']:
    page = page.replace(f'<link rel="stylesheet" href="{sheet}">','<style>'+read(sheet)+'</style>')
page += '<style>'+read('lab/study.css')+'</style>'+read('lab/controls.html')
palette = read('assets/palette.js')
for image in (project / 'assets/still').glob('*.webp'):
    palette = palette.replace(str(image.relative_to(project)),
                              'data:image/webp;base64,'+base64.b64encode(image.read_bytes()).decode())
parts = ['/*'+read('vendor/three.LICENSE')+'*/', read('vendor/geometry.js'),palette,
         read('materials.js'),read('scene.js'),read('terrace.js'),read('gesture.js'),read('mallet.js'),read('sound.js')]
js = read('instrument.js')
parts += [js[:js.index('// The pointer stays')],js[js.index('function layout()'):js.index('const chimes=')],
          js[js.index("$('volume').oninput"):js.index('document.onkeydown=')],read('lab/study.js')]
page += '<script>\n'+';\n'.join(parts)+'\n</script></body></html>'
(project / 'dist').mkdir(exist_ok=True)
(project / 'dist/echo.html').write_text(page)
