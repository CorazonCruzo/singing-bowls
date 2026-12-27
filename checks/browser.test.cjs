#!/usr/bin/env node
// Minimal zero-dependency headless Chromium runner over CDP (Node 22+ built-in WebSocket).
// Usage:
//   node checks/browser.test.cjs               -> run audio.html + app smoke + WebGL + echo.html checks
//   node checks/browser.test.cjs --shots DIR   -> also capture screenshots into DIR
'use strict'
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const shotsIdx = process.argv.indexOf('--shots')
const shotsDir = shotsIdx >= 0 ? path.resolve(process.argv[shotsIdx + 1]) : null
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true })

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
}

function startServer() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const clean = decodeURIComponent(req.url.split('?')[0])
      const file = path.join(root, clean === '/' ? 'index.html' : clean)
      if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return
      }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' })
      fs.createReadStream(file).pipe(res)
    })
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }))
  })
}

function findChromium() {
  for (const bin of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']) {
    for (const dir of (process.env.PATH || '').split(':')) {
      const full = path.join(dir, bin)
      if (fs.existsSync(full)) return full
    }
  }
  return null
}

async function launchChromium(bin) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bowls-chrome-'))
  // Exercise the display driver on a Linux desktop. Keep the deterministic
  // software path on headless machines and for reproducing a driver issue.
  const desktop = process.env.DISPLAY && fs.existsSync('/dev/dri/renderD128') && !process.env.BOWLS_SOFTWARE
  const proc = spawn(bin, [
    '--headless=new',
    '--mute-audio',
    '--remote-debugging-port=0',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    ...desktop ? ['--enable-gpu', '--ozone-platform=x11', '--use-angle=gl']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    '--autoplay-policy=no-user-gesture-required',
    '--window-size=1280,820',
    '--user-data-dir=' + userDataDir,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] })

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = ''
    const timer = setTimeout(() => reject(new Error('Chromium startup timeout: ' + stderr)), 20000)
    proc.stderr.on('data', chunk => {
      stderr += chunk.toString()
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (m) { clearTimeout(timer); resolve(m[1]) }
    })
    proc.on('exit', code => { clearTimeout(timer); reject(new Error('Chromium exited ' + code + ': ' + stderr)) })
  })
  return {
    proc,
    wsUrl,
    async close() {
      // Chromium writes to its profile until the very end.
      const gone = new Promise(resolve => proc.once('exit', resolve))
      proc.kill('SIGTERM')
      await gone
      // Its helpers can outlive it for a moment and create the folder again.
      for (let i = 0; i < 3; i++) {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        await sleep(200)
      }
    },
  }
}

class CDP {
  constructor(url) {
    this.url = url
    this.id = 0
    this.pending = new Map()
    this.listeners = new Map()
  }
  async connect() {
    this.ws = new WebSocket(this.url)
    await new Promise((ok, fail) => {
      this.ws.addEventListener('open', ok, { once: true })
      this.ws.addEventListener('error', fail, { once: true })
    })
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data)
      if (msg.id) {
        const p = this.pending.get(msg.id)
        if (p) {
          this.pending.delete(msg.id)
          if (msg.error) p.reject(new Error(msg.method + ': ' + msg.error.message))
          else p.resolve(msg.result)
        }
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params)
      }
    })
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, [])
    this.listeners.get(method).push(fn)
  }
  send(method, params = {}) {
    const id = ++this.id
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'JS error')
    }
    return res.result?.value
  }
  close() { this.ws?.close() }
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function openTab(browserWsUrl, url, width = 1280, height = 820) {
  const bcdp = new CDP(browserWsUrl)
  await bcdp.connect()
  const { targetId } = await bcdp.send('Target.createTarget', { url: 'about:blank' })
  const base = browserWsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*/, '')
  const pages = await (await fetch(base + '/json/list')).json()
  const page = pages.find(p => p.id === targetId)
  const cdp = new CDP(page.webSocketDebuggerUrl)
  await cdp.connect()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 })
  const errors = []
  cdp.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails.exception?.description || e.exceptionDetails.text))
  cdp.on('Runtime.consoleAPICalled', e => {
    if (e.type === 'error') errors.push(e.args.map(a => a.value ?? a.description).join(' '))
  })
  const loaded = new Promise(resolve => cdp.on('Page.loadEventFired', resolve))
  await cdp.send('Page.navigate', { url })
  await loaded
  return {
    cdp,
    errors,
    async screenshot(file) {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
      fs.writeFileSync(file, Buffer.from(data, 'base64'))
    },
    async close() {
      cdp.close()
      await bcdp.send('Target.closeTarget', { targetId }).catch(() => {})
      bcdp.close()
    },
  }
}

// Slice 4 in the real browser: the shelf in IndexedDB and two tabs, links, the
// archive, the words of the page against its buttons and its sky, the font.
async function shelfAndWords(chrome, base) {
  const tab = await openTab(chrome.wsUrl, `${base}/index.html?lang=ru`), { cdp } = tab, warnings = []
  const waiting = where => async (code, what) => {
    for (let i = 0; i < 200; i++) {
      if (await where.eval(`!!(${code})`)) return
      await sleep(50)
    }
    assert.fail(what + ': ' + code)
  }
  const until = waiting(cdp)
  const reload = async page => {
    const loaded = new Promise(resolve => page.on('Page.loadEventFired', resolve))
    await page.send('Page.reload')
    await loaded
    await page.eval('store.ready')
  }
  const names = page => page.eval('tracks.map(t=>t.name).join()')

  // The list of an older version moves to IndexedDB once, its key stays.
  const tone = { name: 'Удар', notes: [144], shape: { rich: 1, pulse: 1 }, ms: 1200, events: [[0, 0, 0, 144, .8, .55]] }
  const old = JSON.stringify([{ ...tone, name: 'Новая', ms: 1300 }, { name: 'Чаши', notes: [144, 216], locked: [true, false], space: {} }, { ...tone, name: 'Давняя' }])
  await cdp.eval('store.ready')
  await cdp.eval(`localStorage.setItem('bowls2.tracks',${JSON.stringify(old)})`)
  await reload(cdp)
  assert.equal(await cdp.eval('store.shelf.constructor.name'), 'DeepShelf')
  assert.equal(await names(cdp), 'Новая,Чаши,Давняя')
  assert.equal(await cdp.eval('localStorage.getItem("bowls2.tracks")'), old, 'the first key is untouched')
  await cdp.eval('store.remove(tracks.find(t=>t.name==="Чаши"))')
  await reload(cdp)
  assert.equal(await names(cdp), 'Новая,Давняя', 'carried only once, and what is deleted does not return')
  assert.equal(await cdp.eval('localStorage.getItem("bowls2.tracks")'), old)

  // Two tabs save at the same moment, one of them with the list open.
  const second = await openTab(chrome.wsUrl, `${base}/index.html`), other = second.cdp
  await other.eval('store.ready')
  await other.eval('openLibrary()')
  const save = (page, name) => page.eval(`Promise.all([1,2,3].map(n=>store.save({...${JSON.stringify(tone)},ms:1200+n,name:'${name}'+n})))`)
  assert.deepEqual(await Promise.all([save(cdp, 'А'), save(other, 'Б')]), [[true, true, true], [true, true, true]])
  for (const page of [cdp, other]) {
    await waiting(page)('tracks.length===8', 'both tabs see everything')
    assert.equal((await names(page)).split(',').sort().join(), 'А1,А2,А3,Б1,Б2,Б3,Давняя,Новая')
  }
  assert(await other.eval('["А1","Б3"].every(name=>content.textContent.includes(name))'), 'the open list follows')
  // One deletes a row while the other renames it, and renames another one.
  await cdp.eval('store.remove(tracks.find(t=>t.name==="А1"))')
  await other.eval('Promise.all([store.rename({id:"nobody"},"Призрак"),store.rename(tracks.find(t=>t.name==="Б1"),"Вечер")])')
  await until('tracks.length===7&&tracks.some(t=>t.name==="Вечер")&&!tracks.some(t=>t.name==="Призрак")', 'news both ways')

  // The archive through the buttons, into the same browser and an empty one.
  await cdp.eval('globalThis.files=[];download=async(blob,name)=>{files.push([name,await blob.text()])};openLibrary();[...content.querySelectorAll("button")].find(b=>b.textContent==="Экспорт архива").click()')
  await until('files.length', 'a file')
  assert.match(await cdp.eval('files[0][0]'), /\.json$/)
  assert.match(await cdp.eval('bringArchive(files[0][1])'), /^Новых записей нет\. Уже были здесь: 7/)
  assert.equal(await cdp.eval('Promise.all(tracks.map(t=>store.remove(t))).then(()=>tracks.length)'), 0)
  assert.match(await cdp.eval('bringArchive(files[0][1])'), /^Добавлено: 7/)
  await reload(cdp)
  assert.equal(await cdp.eval('tracks.length'), 7, 'and they stay')
  await waiting(other)('tracks.length===7', 'the other tab as well')
  assert.deepEqual(second.errors, [])
  await second.close()

  // Links of both kinds.
  const song = { ...tone, name: 'Ссылка', model: 2, ms: 60000, events: Array.from({ length: 300 }, (_, i) => [i * 150, 0, i % 9 ? 1 : 0, 144, .7, .5, .1 * (i % 30), .76, 0, 0]) }
  const link = await cdp.eval(`writeLink(${JSON.stringify(song)})`), json = encodeURIComponent(JSON.stringify(song))
  assert(link.startsWith('z1.') && json.length > 10 * link.length, `${json.length} → ${link.length}`)
  for (const [text, name] of [[link, 'Ссылка'], [encodeURIComponent(JSON.stringify({ ...tone, name: 'Старая ссылка' })), 'Старая ссылка']]) {
    await cdp.eval(`panel.close();location.hash='#music=${text.replaceAll("'", '%27')}'`)
    await until(`panel.open&&$('panelTitle').textContent==='${name}'`, 'the link opens')
  }
  await cdp.eval('[...content.querySelectorAll("button")].find(b=>b.textContent==="Слушать").click()')
  await until('playing', 'and plays')
  await cdp.eval('hush();panel.close();location.hash="#music=z1.AAAA"')
  await until('/повреждена/.test($("notice").textContent)', 'a broken link says so')

  // «Присутствие» with one bowl: the name of the note stands on its own.
  await cdp.eval('history.replaceState(null,"",location.pathname);count(1);settings.motion=false;settings.daytime="day";syncLighting()')
  const boxes = () => cdp.eval(`(()=>{
    const box=e=>{const r=e.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width}}
    return {label:box(units[0].label),transport:box($('transport')),guide:box(guide),bowl:units[0].geom.y+units[0].geom.r*.3,h:innerHeight}})()`)
  const meet = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
  const resize = async (width, height) => {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 })
    await sleep(250)
  }
  let tightest = Infinity
  for (const [w, h] of [[1280, 820], [1920, 1080], [800, 360], [390, 844], [360, 640], [320, 568]]) {
    await resize(w, h)
    await cdp.eval('startPiece(4)')
    await sleep(250)
    const { label, transport, guide, bowl, h: height } = await boxes(), where = `${w}×${h} ` + JSON.stringify({ label, transport, guide })
    assert(label.w > 20 && label.b < height && label.t > bowl, 'the note is shown under the bowl: ' + where)
    assert(!meet(label, transport) && !meet(label, guide), 'the note keeps clear of the buttons and the hint: ' + where)
    tightest = Math.min(tightest, transport.t - label.b)
    await cdp.eval('switchMode("play")')
  }

  // The five controls keep their names after the first gesture on a phone.
  for (const [w, h] of [[390, 844], [360, 640]]) {
    await resize(w, h)
    const row = () => cdp.eval(`(()=>{
      const shown=[...document.querySelectorAll('footer .options button,footer .actions button')].filter(b=>b.offsetWidth)
      return {items:[...shown,units[0].btn.parentNode.querySelector('.tune')].map(e=>{const r=e.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,text:e.textContent}}),
        sizes:shown.map(b=>{const s=b.querySelector('span')??b,own=parseFloat(getComputedStyle(s).fontSize),before=getComputedStyle(s,':before');return s.offsetWidth&&s.offsetHeight?Math.max(own,before.content==='none'?0:parseFloat(before.fontSize)):0})}})()`)
    // The longest name of a note.
    await cdp.eval('setNotes([207]);document.body.classList.remove("touched")')
    for(const code of ['en','de','el','es','fr','pt','ja','zh','ru']){
      await cdp.eval(`setLanguage('${code}')`)
      const { items, sizes } = await row()
      assert(sizes.length === 5 && sizes.every(s => s >= 12), 'every icon is named: ' + sizes)
      items.forEach((a, i) => items.slice(i + 1).forEach(b => assert(!meet(a, b), `${code} ${w}: the names do not touch ` + JSON.stringify(items))))
      assert(items.every(a => a.l >= 0 && a.r <= w && a.b <= h))
    }
    await cdp.eval('document.body.classList.add("touched")')
    assert((await row()).sizes.every(s => s >= 12), 'labels remain legible after the first gesture')
  }

  // The names of the modes on a bright sky, against what is painted there.
  await resize(1280, 820)
  const contrast = async old => {
    const words = await cdp.eval(`(async()=>{
      body.style.cssText=${JSON.stringify(old ? '--idle:#f0f2f2bf;--shade:#03081482' : '')}
      $('modes').style.cssText=${JSON.stringify(old ? 'background:none;backdrop-filter:none;border-color:transparent' : '')}
      const all=[...document.querySelectorAll('#modes button')]
      for(const b of all)b.style.cssText='transition:none'
      const found=all.filter(b=>b.ariaPressed==='false').map(b=>{const r=document.createRange();r.selectNodeContents(b);const {x,y,width,height}=r.getBoundingClientRect();return {x,y,width,height,color:getComputedStyle(b).color}})
      for(const b of all)b.style.color='transparent'
      await new Promise(r=>setTimeout(r,150))
      return found})()`)
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
    return cdp.eval(`(async()=>{
      const image=new Image();image.src='data:image/png;base64,${data}';await image.decode()
      const g=document.createElement('canvas').getContext('2d');g.canvas.width=image.width;g.canvas.height=image.height;g.drawImage(image,0,0)
      const linear=v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4,light=p=>.2126*linear(p[0])+.7152*linear(p[1])+.0722*linear(p[2])
      document.querySelectorAll('#modes button').forEach(b=>b.style.cssText='')
      return Math.min(...${JSON.stringify(words)}.map(({x,y,width,height,color})=>{
        const px=g.getImageData(x,y+3,width,height-6).data,[r,gr,b,a=1]=color.match(/[\\d.]+/g).map(Number),all=[]
        for(let i=0;i<px.length;i+=4){
          const under=[px[i],px[i+1],px[i+2]],ink=[r,gr,b].map((v,k)=>under[k]+(v-under[k])*a)
          all.push((light(ink)+.05)/(light(under)+.05))
        }
        return all.sort((p,q)=>p-q)[Math.floor(all.length*.05)]
      }))})()`)
  }
  const sky = []
  for (const light of ['dawn', 'day']) {
    await cdp.eval(`settings.daytime='${light}';syncLighting();layout()`)
    await sleep(1700)
    const before = await contrast(true), now = await contrast(false)
    assert(now >= 4.5 && now > 1.3 * before, `${light}: ${before} → ${now}`)
    sky.push(`${light} ${before.toFixed(1)} → ${now.toFixed(1)}`)
  }
  assert.deepEqual(tab.errors, [], 'slice 4 errors: ' + tab.errors.join('; '))
  await tab.close()

  // The serif of the headings, also in a page opened as a file.
  for (const url of [`${base}/index.html`, 'file://' + path.join(root, 'index.html'), 'file://' + path.join(root, 'dist/singing-bowls.html')]) {
    const page = await openTab(chrome.wsUrl, 'about:blank')
    page.cdp.on('Log.entryAdded', ({ entry }) => { if (/font|decode|OTS/i.test(entry.text)) warnings.push(entry.text) })
    await page.cdp.send('Log.enable')
    const loaded = new Promise(resolve => page.cdp.on('Page.loadEventFired', resolve))
    await page.cdp.send('Page.navigate', { url })
    await loaded
    const font = await page.cdp.eval(`document.fonts.ready.then(()=>{
      const g=document.createElement('canvas').getContext('2d'),wide=f=>{g.font='40px '+f;return g.measureText('Поющие чаши').width}
      const [face]=document.fonts
      return {status:face.status,family:face.family,used:getComputedStyle(document.querySelector('h1')).fontFamily,differs:Math.abs(wide('"Bowls Serif",monospace')-wide('monospace'))}})`)
    assert.equal(font.status, 'loaded', url)
    assert(font.used.includes(font.family) && font.differs > 1, JSON.stringify(font))
    assert.deepEqual(warnings, [])
    await page.close()
  }
  console.log(`OK slice 4: old list carried once, two tabs, archive, links (${(json.length / link.length).toFixed(0)}× shorter), ` +
    `«Присутствие» ${tightest.toFixed(0)} px clear, names of icons, contrast ${sky.join(', ')}, font`)
}

// The living postcard, opened as a file, with both voices.
async function postcards(chrome, base) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bowls-cards-')), said = []
  try {
    const maker = await openTab(chrome.wsUrl, `${base}/checks/audio.html`)
    for (const model of [1, 2]) {
      const ru = model === 1
      await maker.cdp.eval(`setLanguage('${ru?'ru':'en'}')`)
      const tape = { name: 'Вечер <у озера>', notes: [144, 216], shape: { rich: 1, pulse: 1 }, ms: 7000, events: [[0, 0, 0, 144, .9, .9, .3, .4, 0, 1], [300, 1, 0, 216, .9, .8, 1.3, .4, 1, 1]], ...model === 2 ? { model } : {} }
      const file = path.join(folder, model + '.html')
      fs.writeFileSync(file, await maker.cdp.eval(`postcard(${JSON.stringify(tape)}).text()`))
      for (const calm of [false, true]) {
        const tab = await openTab(chrome.wsUrl, 'about:blank', 900, 700), { cdp } = tab, asked = []
        await cdp.send('Network.enable')
        cdp.on('Network.requestWillBeSent', e => { if (!/^(file|data|blob):/.test(e.request.url)) asked.push(e.request.url) })
        await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: calm ? 'reduce' : 'no-preference' }] })
        const loaded = new Promise(resolve => cdp.on('Page.loadEventFired', resolve))
        await cdp.send('Page.navigate', { url: 'file://' + file })
        await loaded
        assert.equal(await cdp.eval('document.documentElement.lang'), ru?'ru':'en')
        await cdp.eval(`globalThis.halls=0
          for(const C of [AudioContext,OfflineAudioContext]){const f=BaseAudioContext.prototype.createConvolver;C.prototype.createConvolver=function(){halls++;return f.call(this)}}
          globalThis.heard=null
          const make=AudioContext.prototype.createBufferSource
          AudioContext.prototype.createBufferSource=function(){const s=make.call(this);globalThis.heard=s;return s}
          const canvas=document.querySelector('canvas'),btn=document.querySelector('button')
          globalThis.picture=()=>{const d=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;return Array.from(d,(v,i)=>i%4<3?v*d[i|3]/255:v)}
          globalThis.apart=(a,b)=>a.reduce((s,v,i)=>s+Math.abs(v-b[i]),0)/a.length
          // Chromium draws a canvas that is often read in another way.
          for(let i=0;i<3;i++){picture();dispatchEvent(new Event('resize'))}
          globalThis.rest=picture()`)
        assert(await cdp.eval('rest.some(v=>v>60)&&canvas.width>200'), 'the bowls are drawn before the music')
        const at = await cdp.eval('(({x,y,width,height})=>[x+width/2,y+height/2])(btn.getBoundingClientRect())')
        const click = async () => { for (const type of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 }) }
        const until = async (code, what) => {
          for (let i = 0; i < 240; i++) {
            if (await cdp.eval(`!!(${code})`)) return
            await sleep(50)
          }
          assert.fail(`postcard v${model}, ${what}: ` + await cdp.eval('btn.textContent'))
        }
        await click()
        await until(`btn.textContent==="${ru?'Тишина':'Silence'}"`, 'it plays')
        await until('/^0:01/.test(document.querySelector("time").textContent)', 'the time runs')
        const [first, second] = [await cdp.eval('globalThis.one=picture();apart(one,rest)'), (await sleep(300), await cdp.eval('apart(picture(),one)'))]
        if (calm) assert(first === 0 && second === 0, `a calm picture stays still: ${first} ${second}`)
        else assert(first > 1 && second > .05, `the picture lives: ${first} ${second}`)
        assert.match(await cdp.eval('document.querySelector("time").textContent'), /^0:0\d \/ 0:07$/)
        assert(await cdp.eval('heard.buffer.getChannelData(0).reduce((a,v)=>Math.max(a,Math.abs(v)),0)>.05'), 'with sound')
        assert.equal(await cdp.eval('halls>0'), model === 2, 'the hall of the second voice')
        if (calm) {
          await click()
          assert.equal(await cdp.eval('btn.textContent'), ru?'Слушать':'Listen')
        } else {
          await until(`btn.textContent==="${ru?'Ещё раз':'Play again'}"`, 'it ends')
          assert(await cdp.eval('apart(picture(),rest)<3'), 'and the bowls come to rest')
          await click()
          await until(`btn.textContent==="${ru?'Тишина':'Silence'}"`, 'once more')
          said.push(`v${model} ${(fs.statSync(file).size / 1024).toFixed(0)} KB`)
        }
        assert.deepEqual(asked, [], 'nothing from the network')
        assert.deepEqual(tab.errors, [], 'postcard errors: ' + tab.errors.join('; '))
        await tab.close()
      }
    }
    await maker.close()
  } finally {
    fs.rmSync(folder, { recursive: true, force: true })
  }
  console.log('OK postcards from a file: ' + said.join(', ') + ', pictures of the sound, reduced motion, end and repeat')
}

// Exercise the actual selector, including open dialogs and live audio.
async function checkLanguages(cdp, study) {
  const failures = await cdp.eval(`(()=>{
    const study=${study}, errors=[], check=(ok,what)=>{if(!ok)errors.push(lang+' '+what)}
    const picker=$('language'),url=location.href
    check(picker.options.length===9,'options')
    check(!!picker.closest(study?'#info':'#menu'),'selector placement')
    if(study)$('a').click()
    else{
      setLanguage('ru')
      chooseTuning();showTunings(3);$('bowls').close()
      openTuner(units[0]);$('tuner').close()
      choosePiece()
      const duration=document.querySelector('.pick-duration')
      duration.querySelector('summary').click()
      duration.querySelector('input[value="420"]').click()
      check(duration.querySelector('summary').textContent===tr('min',7),'chosen duration')
      content.querySelector('.choice[data-id="0"]').click()
      check(practice.duration===420,'session uses the chosen duration')
    }
    const ctx=room.ctx,voice=units[0],state=study?fixed:practice
    $(study?'help':'menuButton').click()
    const languages=document.querySelector('.pick-language')
    check(picker.hidden&&languages.querySelectorAll('input[type=radio]').length===9,'language choices')
    languages.querySelector('summary').click()
    for(const code of ['ru','es','de','fr','pt','ja','zh','el','en']){
      const chosen=languages.querySelector('input[value="'+code+'"]')
      chosen.click()
      check(chosen.checked&&picker.value===code&&languages.open,'current language')
      check(document.documentElement.lang===code&&lang===code,'lang')
      check(document.title===tr(study?'lab':'app'),'title')
      check(document.querySelector('h1').textContent===document.title,'heading')
      check(localStorage.getItem('bowls2.lang')===code,'preference')
      check(uiOpen()&&ctx===room.ctx&&voice===units[0]&&state===(study?fixed:practice),'audio and dialog')
      check(voice.btn.ariaLabel.includes(tr('hz')),'pitch')
      check([...document.querySelectorAll('.close')].every(b=>b.ariaLabel===tr('close')),'close')
      if(code!=='ru'){
        const words=[...document.querySelectorAll('body *:not(script,style,option[lang],.pick-language span[lang])')]
          .flatMap(e=>[e.title,e.ariaLabel,...[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data)])
        check(!/[а-яё]/i.test(words.join('')),'Russian text or attribute')
      }
      if(study)check($('hint').textContent===tr('nowPlaying',tr('ab')[0]),'study playback')
      else{
        check($('pickSession').textContent===tr('piece0')&&guide.textContent===tr('pieceInfo0'),'session')
        check($('daytime').options[0].textContent.startsWith(tr('auto')+' · '),'auto')
        check(document.querySelector('.marks span').textContent===tr('notes').split(' ')[0]+'₂','octaves')
        check($('instructions').children.length===17&&$('instructions').firstChild.textContent===tr('help0'),'help')
        check(document.querySelector('#mallets small').textContent===tr('velvet'),'mallets')
      }
    }
    check(location.href===url,'URL')
    $(study?'info':'menu').close()
    if(study)hush()
    else switchMode('play')
    return errors
  })()`)
  assert.deepEqual(failures, [])
}

// The single files that build.py and lab/build.py make.
async function finished(chrome, base) {
  // The finished pages: dist/singing-bowls.html (both HTTP and file://)
  for (const url of [`${base}/dist/singing-bowls.html`, 'file://' + path.join(root, 'dist/singing-bowls.html')]) {
    const tab = await openTab(chrome.wsUrl, url)
    for (let i = 0; i < 60; i++) {
      const r = await tab.cdp.eval('document.body.dataset.renderer')
      if (r) break
      await sleep(200)
    }
    await sleep(300)
    const renderer = await tab.cdp.eval('document.body.dataset.renderer')
    assert.equal(renderer, 'webgl', `Expected webgl on ${url}, got ${renderer}`)
    await checkLanguages(tab.cdp, false)
    assert.deepEqual(tab.errors, [], `${url} errors: ` + tab.errors.join('; '))
    console.log('OK single-file:', url.startsWith('file://') ? 'file://dist/singing-bowls.html' : 'http/dist/singing-bowls.html')
    await tab.close()
  }

  // And the laboratory, with and without a local server.
  for (const url of [`${base}/dist/echo.html`, 'file://' + path.join(root, 'dist/echo.html')]) {
    const tab = await openTab(chrome.wsUrl, url)
    for (let i = 0; i < 60; i++) {
      const r = await tab.cdp.eval('document.body.dataset.renderer')
      if (r) break
      await sleep(200)
    }
    await sleep(300)
    const renderer = await tab.cdp.eval('document.body.dataset.renderer')
    assert.equal(renderer, 'webgl')
    await checkLanguages(tab.cdp, true)
    assert.deepEqual(tab.errors, [], 'echo.html errors: ' + tab.errors.join('; '))
    console.log('OK dist/echo.html and live switching in 9 languages', new URL(url).protocol)
    await tab.close()
  }
}

// Trusted mouse input for capture and browser zoom. Synthetic events
// additionally cover line units, fractional trackpad deltas and WebKit scale.
async function checkCamera(cdp, until) {
  const wheel=(deltaY,options={})=>cdp.eval(`!stage.dispatchEvent(new WheelEvent('wheel',{
    bubbles:true,cancelable:true,clientX:110,clientY:201,deltaY:${deltaY},...${JSON.stringify(options)}}))`)
  const settled=code=>until('!gaze&&('+code+')',code)
  const mouse=(type,x,y,more)=>cdp.send('Input.dispatchMouseEvent',{type,x,y,...more})
  await cdp.eval('hush();count(1);orbit(seated);layout();forces.length=0')
  const [x,y]=await cdp.eval('[units[0].geom.x,units[0].geom.y].map(Math.round)')
  const over={clientX:x,clientY:y}
  for(const ctrl of ['ctrlKey','metaKey']){
    assert(await wheel(-9,{...over,[ctrl]:true}),'cancel browser zoom above the bowl')
    await settled('settings.zoom>defaultZoom*1.04&&settings.seat===seated&&!units[0].scroll.pending')
    await cdp.eval('orbit(seated)')
  }
  await mouse('mouseWheel',x,y,{button:'none',deltaX:0,deltaY:-100,modifiers:2})
  await settled('settings.zoom>defaultZoom*1.05&&visualViewport.scale===1')
  await cdp.eval('orbit(seated)')
  assert(await cdp.eval(`['gesturestart','gesturechange','gesturechange','gestureend'].every((name,i)=>
    !stage.dispatchEvent(Object.assign(new Event(name,{cancelable:true}),{scale:[1,1.1,1.18,1.18][i]})))`))
  await settled('Math.abs(settings.zoom-defaultZoom*1.18)<1e-5&&!nativeZoom')
  await cdp.eval('orbit(seated)')
  for(const [delta,deltaMode] of [[-120,0],[-3,1],[-1,2]]){
    assert(await wheel(delta,{deltaMode}))
    await settled('settings.zoom>defaultZoom*1.05&&settings.seat===seated')
    await cdp.eval('orbit(seated)')
  }
  // Recentring from an upward glance must not cut straight to the bowl.
  await cdp.eval('changeView(-14,.71,1.16);layout()')
  assert(await wheel(-14.25,{deltaX:2}))
  assert(await cdp.eval('settings.yaw>.1&&settings.elevation<16'))
  for(let i=0;i<6;i++)await wheel(-13.7,{deltaX:3})
  await settled('settings.seat>28&&settings.elevation===settings.seat&&settings.zoom===defaultZoom&&settings.yaw===0')
  await until('load("room",{}).height===settings.seat','a gesture saves the new angle')
  const seat=await cdp.eval('settings.seat')
  await wheel(2,{deltaX:37})
  await settled(`settings.yaw<-.02&&settings.seat===${seat}&&settings.elevation===settings.seat`)
  assert(await wheel(-100,{...over,shiftKey:true}))
  await settled(`settings.seat>${seat+4}&&settings.yaw===0&&settings.zoom===defaultZoom`)
  await mouse('mousePressed',x,y,{button:'right',buttons:2,clickCount:1})
  assert(await cdp.eval('lookDrag?.orbit&&!contacts.size'))
  assert(await cdp.eval("!stage.dispatchEvent(new MouseEvent('contextmenu',{cancelable:true,button:2}))"))
  await mouse('mouseMoved',x,y-172,{button:'right',buttons:2})
  await mouse('mouseReleased',x,y-172,{button:'right',buttons:0,clickCount:1})
  await settled('!lookDrag&&settings.seat>52&&settings.seat===settings.elevation&&!forces.length')
  for(const [delta,limit] of [[-1600,86],[1800,16]]){
    await wheel(delta,{shiftKey:true})
    await settled(`settings.seat===${limit}&&settings.height===${limit}&&settings.elevation===${limit}`)
  }
  await cdp.eval("orbit(seated);layout();$('placeButton').click()")
  assert(!await wheel(-25,{ctrlKey:true}))
  assert(!await wheel(-13))
  assert(await cdp.eval(`!$('cinema').offsetWidth&&!gaze&&settings.zoom===defaultZoom&&settings.seat===seated`))
  await cdp.eval(`closeDrawer();switchMode('sessions');$('menuButton').click();$('placeMenu').click()`)
  assert(await cdp.eval(`opened===$('placePanel')&&$('cinema').offsetWidth>0`))
  await cdp.eval(`$('cinema').click();closeDrawer();layout()`)
  assert(await cdp.eval('terrace.state.cinematic&&load("room",{}).cinema'))
  await cdp.eval(`switchMode('play');layout()`)
  assert(await cdp.eval('!terrace.state.cinematic&&settings.cinema'))
  await cdp.eval('settings.cinema=$("cinema").checked=false;rememberSpace();layout()')
  for(let i=0;i<18;i++){
    await wheel(12,over)
    await sleep(28)
  }
  await until('units[0].synth?.state.song?.touches.length>0','two fingers over the bowl still sing')
  assert(await cdp.eval('settings.seat===seated&&settings.zoom===defaultZoom&&!forces.length'))
  await cdp.eval('hush();parkInstrument()')
  console.log('OK camera: pinch, Cmd/Ctrl, WebKit scale, wheel, two axes, Shift, right drag, limits, Listen, singing')
}

// Trusted CDP events exercise hit testing, pointer capture and release.
// Observe the angle received by Web Audio and the one shared rod on the
// contact frame, including a click that interrupts a hover flight.
async function checkMallet(cdp,until) {
  const mouse=(type,[x,y],held=false)=>cdp.send('Input.dispatchMouseEvent',
    {type,x,y,button:type==='mouseMoved'&&!held?'none':'left',buttons:held?1:0,clickCount:1})
  const touch=(type,point)=>cdp.send('Input.dispatchTouchEvent',
    {type,touchPoints:point?[{x:point[0],y:point[1]}]:[]})
  const show=(n,seat,zoom='defaultZoom')=>cdp.eval(`(()=>{
    hush();count(${n});parkInstrument();orbit(${seat});settings.zoom=${zoom};layout()
    return units.map(({geom:{view,x,y,r}})=>{
      const points=[[180],[0],[-135],[-45],[135,12],[45,12],[90,10],[30,14]].map(([degrees,j])=>{
        const a=degrees*radians,[d,h]=vessel[j]??[1,1]
        return [view.point(vec(d*Math.cos(a),h,d*Math.sin(a))),a]
      })
      return {x,y,r,points}
    })
  })()`)
  await cdp.eval(`(()=>{
    forces.length=0
    const log=globalThis.playedByHand=[],knock=Unit.prototype.knock,render=terrace.backend.render
    Unit.prototype.knock=function(r,v,voice,...rest){
      log.push({i:this.i,angle:voice.angle,force:v,touching:this.pose.touching})
      knock.call(this,r,v,voice,...rest)
    }
    terrace.backend.render=function(...args){
      const last=log.at(-1)
      if(last && !last.visible){
        last.visible=units.filter(u=>u.geom.stick).map(u=>u.i)
        const rod=units[last.i].geom.rod
        if(rod){
          const pad=rod.tip.clone().lerp(rod.end,(pivot-.103)/1.407)
          last.physical=Math.atan2(pad.z,pad.x)
        }
      }
      render.apply(this,args)
    }
    globalThis.stopChecking=()=>{Unit.prototype.knock=knock;terrace.backend.render=render}
  })()`)
  let hits=0
  const check=async(i,angle,min=.12)=>{
    hits++
    await until('playedByHand.length>='+hits+'&&playedByHand.at(-1).visible','contact '+[hits,i,angle])
    const [n,m,last]=await cdp.eval('[forces.length,playedByHand.length,playedByHand.at(-1)]')
    const err=a=>Math.abs(Math.atan2(Math.sin(a-angle),Math.cos(a-angle)))
    const label=JSON.stringify({hits,i,angle,last})
    assert(n===hits && m===hits && last.force>=min && last.touching,label)
    assert.deepEqual(last.visible,[i],label)
    assert(last.i===i && err(last.angle)<.10 && err(last.physical)<.10,label)
  }
  const capture=async i=>assert(await cdp.eval(`!lookDrag&&contacts.size===1&&[...contacts.values()][0]===units[${i}]`),'capture '+i)
  for(const seat of [21,35,60])for(const n of [1,2,3]){
    const bowls=await show(n,seat)
    for(const [i,{points}] of bowls.entries())for(const [point,a] of points.slice(0,n===1?8:2)){
      await mouse('mousePressed',point,true)
      await capture(i)
      await mouse('mouseReleased',point)
      await check(i,a)
    }
  }
  const [{x,y,r,points}]=await show(1,21)
  await until('units[0].geom.stick','resting handle')
  const [wood,side]=await cdp.eval(`(()=>{
    const u=units[0],[[x,y],[a,b]]=u.geom.stick
    return [[mix(x,a,.61),mix(y,b,.61)],u.rest.angle]
  })()`)
  await mouse('mousePressed',wood,true)
  assert(await cdp.eval('!!units[0].grasp'))
  const pulled=[wood[0]+.32*r,wood[1]+.19*r]
  await mouse('mouseMoved',pulled,true)
  await mouse('mouseReleased',pulled)
  await check(0,side,.45)
  await mouse('mouseMoved',[x-.6*r,y])
  await mouse('mouseMoved',[x-.92*r,y])
  const [right,a]=points[1]
  await mouse('mousePressed',right,true)
  await mouse('mouseMoved',[right[0]+2,right[1]+7],true)
  await sleep(600)
  assert(await cdp.eval('units[0].tap && units[0].pose.gap>.40 && forces.length===playedByHand.length'))
  await mouse('mouseReleased',right)
  await check(0,a,.98)
  await mouse('mouseMoved',[right[0]-3,right[1]+6])
  assert(await cdp.eval('!units[0].pose.hover&&!units[0].pose.flight'))
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5})
  const [left,angle]=points[0]
  await touch('touchStart',left)
  await capture(0)
  const end=[left[0]-.34*r,left[1]+.23*r]
  await touch('touchMove',end)
  await sleep(1200)
  assert(await cdp.eval('units[0].path.canRelease && units[0].pose.gap>.30 && forces.length===playedByHand.length'))
  await touch('touchEnd')
  await check(0,angle,.60)
  // Trace an ellipse with a finger. Releasing a rub never adds a tap.
  await touch('touchStart',right)
  for(let j=1;j<=36;j++){
    const a=j*Math.PI/18
    await touch('touchMove',[x+.96*r*Math.cos(a),y+.36*r*Math.sin(a)])
  }
  await touch('touchEnd')
  assert(await cdp.eval('!!units[0].sung && !units[0].impact && forces.length===playedByHand.length'))
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false})
  await mouse('mouseMoved',[x-2.4*r,y])
  await mouse('mouseMoved',left)
  await mouse('mouseMoved',[x-1.47*r,y])
  assert(await cdp.eval('units[0].pose.hover&&units[0].path.free'))
  await sleep(1100)
  await mouse('mouseMoved',[x-1.28*r,y])
  await mouse('mouseMoved',left)
  await check(0,angle,.72)
  const [big]=await show(1,21,1.29)
  for(const [point,bearing] of [[[big.x,big.y-.78*big.r],-Math.PI/2],[[big.x+1.46*big.r,big.y],0]]){
    await mouse('mousePressed',point,true)
    await capture(0)
    await mouse('mouseReleased',point)
    await check(0,bearing)
  }
  await mouse('mousePressed',[73,234],true)
  assert(await cdp.eval('!!lookDrag&&!contacts.size'))
  await mouse('mouseMoved',[118,234],true)
  await mouse('mouseReleased',[118,234])
  await until('Math.abs(settings.yaw)>.01','background drag')
  await cdp.eval('stopChecking();hush();parkInstrument();orbit(seated);layout();forces.length=0')
  console.log('OK mallet: '+hits+' contacts, mouse, touch, diagonal hold, hover return, wood, rub, zoom, ensemble')
}

// Actual mouse sequences, including the up and click retargeted after dismissal.
async function checkPanels(cdp, press) {
  const event = (type,x,y,held=false) => cdp.send('Input.dispatchMouseEvent',
    {type,x,y,button:held || type!=='mouseMoved'?'left':'none',buttons:held?1:0,clickCount:1})
  const click = async selector => {
    const [x,y] = await cdp.eval(`(()=>{const e=document.querySelector('${selector}')
      e.scrollIntoView({block:'nearest'});const b=e.getBoundingClientRect()
      return [b.left+b.width/2,b.top+b.height/2]})()`)
    await event('mousePressed',x,y,true)
    await event('mouseReleased',x,y)
  }
  await cdp.eval(`count(1);hush();orbit(seated);layout();forces.length=0
    globalThis.moves=0
    for(const key of ['down','move','roll','sing']){
      const old=Unit.prototype[key]
      Unit.prototype[key]=function(...args){moves++;return old.apply(this,args)}
    }`)
  const quiet = async () => {
    const state = await cdp.eval(`[moves,forces.length,contacts.size,!!lookDrag,!!pinch,
      plan.some(e=>e.chime),units.some(u=>u.pose.hover||u.pose.grip||u.impact||u.stroke||u.motion.prev||u.scroll.last!==-Infinity)]`)
    assert.deepEqual(state,[0,0,0,false,false,false,false])
  }
  await click('#placeButton')
  await click('.pick-daytime input[value="night"]')
  assert(await cdp.eval("settings.daytime==='night'&&$('daytime').hidden&&uiOpen()"))
  await click('.pick-daytime input[value="day"]')
  assert(await cdp.eval("settings.daytime==='day'&&uiOpen()"))
  await press('Escape','Escape',27)
  await quiet()
  for(const id of ['water','place','tool']){
    await click('#'+id+'Button')
    assert(await cdp.eval(`uiOpen()&&!$('${id}Panel').hidden&&!body.classList.contains('immersed')`),id)
    assert(await cdp.eval(`[...document.querySelectorAll('.drawer:not([hidden]) .close')].some(b=>b.offsetWidth>=44&&b.offsetHeight>=44)`),id)
    await event('mouseMoved',540,500)
    await event('mouseMoved',640,550)
    await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:640,y:500,deltaY:140,deltaX:0})
    await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:530,y:100,deltaY:100,deltaX:0})
    await press('1','Digit1',49,0,'1')
    assert(await cdp.eval('settings.zoom===defaultZoom&&settings.yaw===0&&settings.elevation===seated'))
    await quiet()
    await event('mousePressed',640,550,true)
    assert(await cdp.eval('!uiOpen()&&!contacts.size'))
    await event('mouseReleased',640,550)
    await quiet()
  }
  await click('#waterButton')
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true})
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:640,y:550}]})
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false})
  assert(await cdp.eval('!uiOpen()'))
  await quiet()
  await click('#tunings')
  await click('#counts button:last-child')
  await click('#chords .choice')
  assert(await cdp.eval('!uiOpen()&&units.length===3'))
  for(let x=540;x<750;x+=15)await event('mouseMoved',x,540)
  await quiet()
  for(const id of ['menu','bowls','tuner','info','panel']){
    await cdp.eval(`$('${id}').showModal()`)
    assert(await cdp.eval(`[...document.querySelectorAll('dialog[open] .close')].some(b=>b.offsetWidth>=44&&b.offsetHeight>=44)`),id)
    await event('mousePressed',32,460,true)
    assert(await cdp.eval('!uiOpen()'),'backdrop down '+id)
    await event('mouseMoved',37,460,true)
    await event('mouseReleased',37,460)
    await quiet()
  }
  await click('#placeButton')
  const checked = await cdp.eval(`(()=>{
    let points=0,error=0
    for(const n of [1,2,3]){
      count(n)
      for(let a=16;a<=86;a+=.5){
        const range=$('seatHeight')
        range.value=a;range.dispatchEvent(new Event('input'));layout()
        if(settings.elevation!==a||settings.seat!==a||settings.yaw||settings.zoom!==defaultZoom)throw Error('orbit '+a)
        for(const u of units)for(let j=0;j<32;j++){
          const t=j*Math.PI/16,c=Math.cos(t),s=Math.sin(t),{view,x,y,r}=u.geom
          const [px,py]=view.point(vec(c,1,s))
          if(!(px>0&&px<innerWidth&&py>0&&py<innerHeight))throw Error('rim out of view '+[a,n,px,py])
          const h=view.locate((px-x)/r,(py-y)/r)
          error=Math.max(error,Math.abs(h.r-1),Math.abs(c-Math.cos(h.a)),Math.abs(s-Math.sin(h.a)))
          points++
        }
      }
    }
    $('seatHeight').dispatchEvent(new Event('change'))
    if(load('room',{}).height!==86)throw Error('angle not saved')
    recallSpace({height:20});if(settings.seat!==20)throw Error('legacy angle 20')
    recallSpace({height:30});if(settings.seat!==30)throw Error('legacy angle 30')
    orbit(seated);rememberSpace()
    return {points,error}
  })()`)
  assert(checked.error<1e-8)
  await press('Escape','Escape',27)
  assert(await cdp.eval('!uiOpen()'))
  await click('#tunings')
  await press('Escape','Escape',27)
  assert(await cdp.eval('!uiOpen()'))
  await quiet()
  await event('mousePressed',640,470,true)
  assert(await cdp.eval('contacts.size===1'))
  await cdp.eval("$('info').showModal()")
  await event('mouseReleased',640,470)
  assert(await cdp.eval('!contacts.size&&!forces.length&&!units.some(u=>u.pose.grip||u.impact)'))
  await click('#info button')
  assert(await cdp.eval('!uiOpen()'))
  // On a phone, let the player see the bowl while moving the range. The
  // same input keeps the finger, even when the native control drops :active.
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:360,height:740,deviceScaleFactor:1,mobile:true})
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true})
  await cdp.eval("count(1);orbit(seated);$('placeButton').click()")
  await sleep(260)
  const [x,y,w] = await cdp.eval("(({x,y,width})=>[x+20,y+22,width])($('seatHeight').getBoundingClientRect())")
  const slide = (type,part) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints:part==null?[]:[{x:x+w*part,y}]})
  const otherRows = () => cdp.eval("+getComputedStyle($('front').parentElement).opacity")
  await slide('touchStart',0)
  for(const part of [.15,.3,.5])await slide('touchMove',part)
  assert.equal(await otherRows(),0)
  assert(await cdp.eval(`settings.seat>45&&uiOpen()&&!contacts.size&&!lookDrag&&
    $('angleValue').value===$('seatHeight').getAttribute('aria-valuetext')`))
  await slide('touchEnd')
  assert.equal(await otherRows(),1)
  await cdp.eval('closeDrawer();orbit(seated);rememberSpace()')
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false})
  console.log('OK panels: 3 drawers, wheels, chord, 5 backdrops, Escape, capture, saved angle, rim',checked)
}

// Read the real pennant vertex shader over 30 seconds at 60 Hz. The
// instanced input supplies the clock of each frame in a single dispatch.
function farCloth() {
  const gl=terrace.backend.gl,model=votiveFlags().attributes
  const vao=gl.createVertexArray(),p=gl.createProgram(),buffers=[]
  gl.bindVertexArray(vao)
  const source=shaders.pennant.replace('uniform float wind,air;','layout(location=4) in vec2 tick;')
    .replace('void main(){','void main(){float wind=tick.x,air=tick.y;')
  for(const [type,src] of [[gl.VERTEX_SHADER,source],[gl.FRAGMENT_SHADER,'#version 300 es\nvoid main(){}']]){
    const s=gl.createShader(type)
    gl.shaderSource(s,src);gl.compileShader(s);gl.attachShader(p,s);gl.deleteShader(s)
  }
  gl.transformFeedbackVaryings(p,['P'],gl.SEPARATE_ATTRIBS)
  gl.linkProgram(p);gl.useProgram(p)
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
  const hems=[],ticks=1800
  for(let i=0;i<model.normal.count;i++)if(model.normal.array[3*i+1]===1)hems.push(i)
  const put=(slot,n,array)=>{
    const b=gl.createBuffer();buffers.push(b)
    gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,array,gl.STATIC_DRAW)
    gl.enableVertexAttribArray(slot);gl.vertexAttribPointer(slot,n,gl.FLOAT,false,0,0)
  }
  for(const [slot,name] of ['position','normal','uv'].entries()){
    const {array,itemSize:n}=model[name],v=new Float32Array(n*hems.length)
    hems.forEach((i,j)=>v.set(array.subarray(n*i,n*i+n),j*n))
    put(slot,n,v)
  }
  const clock=new Float32Array(ticks*2)
  for(let i=0;i<ticks;i++)clock.set([(i+1)/60,breezeAt((i+1)/60)],2*i)
  put(4,2,clock);gl.vertexAttribDivisor(4,1)
  gl.uniformMatrix4fv(gl.getUniformLocation(p,'model'),false,matrix().elements)
  const out=gl.createBuffer(),count=ticks*hems.length,result=new Float32Array(count*3)
  gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,out)
  gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER,result.byteLength,gl.STREAM_READ)
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,out)
  gl.enable(gl.RASTERIZER_DISCARD);gl.beginTransformFeedback(gl.POINTS)
  gl.drawArraysInstanced(gl.POINTS,0,hems.length,ticks)
  gl.endTransformFeedback();gl.disable(gl.RASTERIZER_DISCARD)
  gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER,0,result)
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null)
  gl.bindVertexArray(null);gl.useProgram(null);gl.deleteProgram(p);gl.deleteVertexArray(vao)
  for(const b of [...buffers,out])gl.deleteBuffer(b)
  const base=model.position.array
  let peak=0,sum=0
  for(let i=0;i<count;i++){
    const j=3*hems[i%hems.length]
    const angle=Math.atan2(Math.hypot(result[3*i]-base[j],result[3*i+2]-base[j+2]),base[j+1]-result[3*i+1])*180/Math.PI
    peak=Math.max(peak,angle);sum+=angle
  }
  return {peak,mean:sum/count,count,error:gl.getError()}
}

// Twelve successive exposures at 30 Hz following the same Motion and
// BowlState as a real drag. Omit the drops on a second draw to measure
// what reaches the screen, even at a low seat behind the near lip.
function waterMotion(kind,seat) {
  const u=units[0],gl=terrace.backend.gl,was=settings.amount
  const p=u.pose=new Mallet(),motion=new Motion(),rate={soft:1.14,song:2.95}[kind]
  const b=new BowlState(0,146.83,{model:2,count:1,tool:0,amount:.76})
  const first=kind==='song'?120:rate?95:0
  u.sound=ms=>b.read(ms/1000)
  u.spray=new Spray(275);u.pond=new Pond()
  if(rate)b.add(planSong(b,0))
  else b.add(planHit(b,0,{force:.98,angle:-.52,r:1}))
  settings.amount=terrace.fill=.76
  orbit(seat);layout();terrace.quality=1;terrace.compose(performance.now())
  cancelAnimationFrame(frame);clearTimeout(terrace.idle);frame=0
  const {width,height}=terrace.canvas,s=terrace.state,wet=wetRadius(waterY(.76))
  s.fill=.76;s.flow=0
  const sample=r=>Array.from({length:96},(_,i)=>{
    const a=i*Math.PI/48
    const [x,y]=u.geom.view.point(vec(wet*r*Math.cos(a),waterY(.76),wet*r*Math.sin(a)))
    return 4*(Math.floor(x*width/terrace.w)+(height-1-Math.floor(y*height/terrace.h))*width)
  })
  const zones=[[.10,.21,.32],[.68,.77,.86]].map(rows=>rows.flatMap(sample))
  const draw=scene=>{
    terrace.backend.render(scene)
    const image=new Uint8Array(4*width*height)
    gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,image)
    return image
  }
  let previous,visible=0,bright=0,airborne=0,packets=0,rings=0
  const change=[0,0]
  p.advance(0,u.rest)
  for(let i=0;i<=first+22;i++){
    const t=1000*i/60
    if(rate){
      p.grip=true
      p.guide(wrapAngle(-.52+rate*i/60),t)
    }
    p.advance(t,u.rest)
    if(rate&&p.touching){
      const a=p.angle,m=motion.move({t,a,r:1,x:210*Math.cos(a),y:210*Math.sin(a),active:true,pen:kind==='soft'?.18:0})
      if(m?.force&&!(i%2)){
        p.press(m.force,m.speed,t)
        b.rub(planRub(b,b.song,t/1000,{angle:a,force:m.force,speed:m.speed}))
      }
    }
    const scene=sceneFrame(units,t,s,terrace.w,terrace.h,terrace.frame)
    if(i<first||(i-first)%2)continue
    airborne+=u.spray.count;packets+=u.pond.impacts
    let water=draw(scene)
    if(u.spray.count){
      const index=scene.bowls[0].findIndex(([name])=>name==='drops')
      if(index<0)throw Error('missing drop draw')
      scene.bowls[0].splice(index,1)
      const withDrops=water
      water=draw(scene)
      const started=bright
      for(let k=1;k<water.length;k+=4)
        if(withDrops[k]>208&&withDrops[k]-water[k]>22)bright++
      if(bright>started)visible++
    }
    // A nonempty pool of impacts does not guarantee that a ring is
    // visible above the rim. Isolate the transient in the same exposure.
    if(rings<8&&u.pond.impacts){
      const liquid=scene.bowls[0].find(([name])=>name==='liquid')[1]
      liquid.impacts=0
      const flat=draw(scene)
      liquid.impacts=u.pond.impacts
      let seen=0
      for(let k=1;k<water.length;k+=4)if(Math.abs(flat[k]-water[k])>5)seen++
      rings=Math.max(rings,seen)
    }
    if(previous)zones.forEach((zone,j)=>{
      for(const k of zone)change[j]+=(water[k+1]-previous[k+1])**2/(zone.length*11)
    })
    previous=water
  }
  delete u.sound;u.pose=new Mallet();u.pond=u.spray=null
  settings.amount=terrace.fill=was;orbit(seated);layout()
  const [centre,edge]=change.map(v=>+Math.sqrt(v).toFixed(2))
  return {kind,seat,centre,edge,airborne,visible,bright,packets,rings,error:gl.getError()}
}

async function run() {
  const bin = findChromium()
  if (!bin) {
    console.log('SKIPPED: Chromium not found')
    return
  }
  const { server, port } = await startServer()
  const base = `http://127.0.0.1:${port}`
  const chrome = await launchChromium(bin)
  try {
    // 1. checks/audio.html. It counts for almost a minute in a process of its own.
    // Meanwhile look at the pages that need no exact clock.
    {
      const tab = await openTab(chrome.wsUrl, `${base}/checks/audio.html`)
      await postcards(chrome, base)
      await finished(chrome, base)
      let text = ''
      // Half an hour of music is exported on this page.
      for (let i = 0; i < 600; i++) {
        text = await tab.cdp.eval('document.querySelector("#report").textContent')
        if (text && !text.startsWith('Рендеринг')) break
        await sleep(250)
      }
      assert(text.startsWith('OK'), 'checks/audio.html failed: ' + text)
      assert.deepEqual(tab.errors, [], 'audio.html console errors: ' + tab.errors.join('; '))
      console.log('OK audio.html:', text.replace(/\n/g, ' | '))
      await tab.close()
    }

    // 2. index.html WebGL2 + shader compilation + optional baseline shots
    {
      const tab = await openTab(chrome.wsUrl, `${base}/index.html`)
      for (let i = 0; i < 60; i++) {
        const ready = await tab.cdp.eval('!!window.terrace?.ready || document.body.dataset.renderer === "webgl"')
        if (ready) break
        await sleep(200)
      }
      await sleep(500)
      const info = await tab.cdp.eval(`({
        renderer: document.body.dataset.renderer,
        units: document.querySelectorAll('.unit').length,
        canvasW: document.getElementById('scene').width,
        canvasH: document.getElementById('scene').height,
      })`)
      assert.equal(info.renderer, 'webgl', 'Expected WebGL2 renderer, got ' + info.renderer)
      assert.equal(info.units, 1)
      assert(info.canvasW > 0 && info.canvasH > 0)
      assert(await tab.cdp.eval('settings.seat===21&&settings.zoom===.8&&$("recenter").hidden&&$("zoom").value==="80"'), 'default 21 deg and 80% zoom')
      assert.deepEqual(tab.errors, [], 'index.html errors: ' + tab.errors.join('; '))
      console.log('OK index.html:', JSON.stringify(info))

      if (shotsDir) {
        const combos = [['lake', 0], ['annapurna', 1], ['darkness', 2]].flatMap(([name, place]) =>
          (place === 2 ? ['night'] : ['dawn', 'day', 'sunset', 'dusk', 'night']).map(light => [`${name}-${light}`, place, light]))
        for (const [name, place, light] of combos) {
          await tab.cdp.eval(`(async () => {
            settings.motion = false;
            space(${place});
            settings.daytime = ${JSON.stringify(light)};
            syncLighting();
            // The light takes 1.2 s to get there.
            await new Promise(r => setTimeout(r, 1800));
            layout();
            terrace.paint(performance.now());
          })()`)
          await sleep(250)
          await tab.screenshot(path.join(shotsDir, name + '.png'))
        }
        console.log('Saved screenshots to', shotsDir)
      }
      await tab.close()
    }

    // 2b. Real input: looking around during a practice, focus and waking up
    {
      const tab = await openTab(chrome.wsUrl, `${base}/index.html`)
      const { cdp } = tab
      const until = async (code, what) => {
        for (let i = 0; i < 80; i++) {
          if (await cdp.eval(`!!(${code})`)) return
          await sleep(50)
        }
        assert.fail(what + ': ' + code)
      }
      const mouse = (type, x, y, rest = {}) => cdp.send('Input.dispatchMouseEvent',
        { type, x, y, button: 'left', clickCount: 1, ...rest })
      const press = async (key, code = key, text) => {
        const windowsVirtualKeyCode = { ' ': 32, Enter: 13, Escape: 27, Home: 36 }[key]
        await cdp.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, text, windowsVirtualKeyCode })
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode })
      }
      const bowl = () => cdp.eval('(({x,y})=>({x:Math.round(x),y:Math.round(y)}))(units[0].geom)')
      await until('terrace.ready&&units[0].geom', 'scene')

      await cdp.eval('startPiece(0)')
      let at = await bowl()
      await mouse('mousePressed', at.x, at.y)
      for (let i = 1; i <= 8; i++) await mouse('mouseMoved', at.x + i * 25, at.y, { buttons: 1 })
      await mouse('mouseReleased', at.x + 200, at.y)
      await until('Math.abs(settings.yaw)>.05', 'a drag over a bowl turns the head during a practice')
      assert.equal(await cdp.eval('contacts.size'), 0)
      await mouse('mouseWheel', at.x, at.y, { deltaX: 0, deltaY: -200, button: 'none' })
      await until('settings.zoom>defaultZoom*1.05', 'the wheel changes the scale during a practice')
      await press('Home')
      await until('settings.yaw===0&&settings.zoom===defaultZoom', 'Home centres the view during a practice')
      await press(' ', 'Space', ' ')
      await until('practice?.paused&&mode==="sessions"', 'the space bar pauses')
      await press(' ', 'Space', ' ')
      await until('practice&&!practice.paused', 'the space bar continues')

      const focus = () => cdp.eval('document.activeElement.id')
      await cdp.eval('$("menuButton").click();$("placeMenu").click()')
      assert(await cdp.eval('$("placePanel").contains(document.activeElement)'))
      await press('Escape')
      assert.equal(await focus(), 'menuButton', 'the trigger is hidden during a practice')
      await cdp.eval('switchMode("play");$("waterButton").focus()')
      await press('Enter', 'Enter', '\r')
      assert.equal(await focus(), 'level')
      await press('Escape')
      assert.equal(await focus(), 'waterButton')
      assert(await cdp.eval('$("waterPanel").hidden'))

      for (const touch of [false, true]) {
        // The last note has been played and the time is up.
        await cdp.eval('startPiece(1,false,180);withdraw();practice.notes.return();practice.queue=[];practice.base-=400;units.forEach(u=>u.damp())')
        await until('practice?.done', 'falling asleep')
        assert(!await cdp.eval('panel.open'), 'no question in the dark')
        at = await bowl()
        if (touch) {
          await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true })
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
          await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
        } else {
          await mouse('mousePressed', at.x, at.y)
          await mouse('mouseReleased', at.x, at.y)
        }
        await until('panel.open', 'the first touch asks, touch=' + touch)
        await sleep(400)
        assert(await cdp.eval('panel.open&&!practice&&mode==="play"'), 'the question stays open, touch=' + touch)
        await cdp.eval('panel.close()')
      }
      at = await bowl()
      await mouse('mousePressed', at.x + 60, at.y)
      await mouse('mouseReleased', at.x + 60, at.y)
      await until('units[0].synth?.state.strikes.length===1', 'a click plays the bowl again')
      assert.equal(await cdp.eval('getComputedStyle($("notice")).zIndex'), '7', 'messages stay above the dimming')
      assert.deepEqual(tab.errors, [], 'input errors: ' + tab.errors.join('; '))
      console.log('OK input: looking around in a practice, pause, focus, waking up, strike')
      await tab.close()
    }

    // 2c. Live sound. The page is blocked for 250 ms while bowls sing or a
    // strike is due, and the analyser hears what really came out.
    {
      const tab = await openTab(chrome.wsUrl, `${base}/index.html`, 640, 420)
      const { cdp } = tab
      const until = async (code, what) => {
        for (let i = 0; i < 100; i++) {
          if (await cdp.eval(`!!(${code})`)) return
          await sleep(40)
        }
        assert.fail(what + ': ' + code)
      }
      await until('terrace.ready&&units[0].geom', 'scene')
      await cdp.eval(`(() => {
        unlock()
        const ear = globalThis.ear = room.ctx.createAnalyser(), {sampleRate} = room.ctx
        ear.fftSize = 32768
        room.comp.connect(ear)
        const block = ms => { const end = performance.now() + ms; while (performance.now() < end); }
        const listen = () => {
          const x = new Float32Array(ear.fftSize)
          ear.getFloatTimeDomainData(x)
          return {x, end: room.ctx.currentTime}
        }
        // The quietest 20 ms of the last .65 s against the median.
        globalThis.singThrough = ms => {
          block(ms)
          const {x} = listen(), step = Math.round(.02 * sampleRate), rms = []
          for (let i = x.length % step; i < x.length; i += step) rms.push(Math.sqrt(x.subarray(i, i + step).reduce((s, v) => s + v * v, 0) / step))
          const sorted = [...rms].sort((a, b) => a - b)
          return {low: sorted[0] / sorted[sorted.length >> 1], median: sorted[sorted.length >> 1]}
        }
        // Block while the next planned strike is due and find its onset.
        globalThis.strikeThrough = async ms => {
          let entry
          while (!(entry = plan.find(e => e.booked && e.line[2] === 0 && e.at > room.ctx.currentTime + .1 && e.at < room.ctx.currentTime + .2)))
            await new Promise(r => setTimeout(r, 5))
          block(ms)
          const {x, end} = listen(), start = end - x.length / sampleRate
          const peak = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0)
          const onset = start + x.findIndex(v => Math.abs(v) > .02 * peak) / sampleRate
          return {late: 1000 * (onset - room.clock.delay - entry.voice.at), peak}
        }
        globalThis.contactsSeen = []
        const {knock} = Unit.prototype
        Unit.prototype.knock = function(...a) {
          contactsSeen.push({late: performance.now() - room.clock.perfAt(a[2].at), touching: this.pose.touching})
          return knock.apply(this, a)
        }
        globalThis.frameTimes = []
        requestAnimationFrame(function step(t) { frameTimes.push(t); requestAnimationFrame(step) })
        // A software renderer manages 5 frames a second. Time is what
        // matters here, so skip the pixels and let the page run at 60.
        terrace.backend.render = () => {}
      })()`)
      // A strike out of silence. Let the new scene warm up, then pause.
      await cdp.eval('settings.motion=false;startPiece(0)')
      await sleep(1500)
      await cdp.eval('pausePiece()')
      await sleep(1000)
      const strike = await cdp.eval('pausePiece();strikeThrough(250)')
      assert(strike.peak > .001 && Math.abs(strike.late) < 25, 'a strike during the block is on time: ' + JSON.stringify(strike))
      await sleep(9000)
      const seen = await cdp.eval('contactsSeen.slice(1)')
      const frame = await cdp.eval('(steps=>steps[steps.length>>1])(frameTimes.slice(1).map((t,i)=>t-frameTimes[i]).slice(-200).sort((a,b)=>a-b))')
      assert(seen.length >= 2 && seen.every(c => c.touching && c.late > -2 && c.late < frame + 6),
        'the pad lands with the sound: ' + JSON.stringify({seen, frame}))
      // Steady singing. The first bowl of a symmetrical timbre has no beats.
      await cdp.eval('switchMode("play");prefs=[0,0,-1,0,0];count(1);hush();units[0].lock.click()')
      await sleep(2500)
      const calm = await cdp.eval('singThrough(0)')
      const rough = []
      for (let i = 0; i < 4; i++) {
        rough.push((await cdp.eval('singThrough(250)')).low)
        await sleep(150)
      }
      assert(calm.median > .001 && Math.min(...rough) > .9 * calm.low, 'singing breaks: ' + JSON.stringify({calm, rough}))
      assert.deepEqual(tab.errors, [], 'live errors: ' + tab.errors.join('; '))
      console.log(`OK live: strike under a 250 ms block ${strike.late.toFixed(1)} ms off, contacts ` +
        seen.map(c => c.late.toFixed(0)).join('/') + ` ms at ${frame.toFixed(0)} ms a frame, singing keeps ` +
        `${(20 * Math.log10(Math.min(...rough))).toFixed(1)} dB (${(20 * Math.log10(calm.low)).toFixed(1)} dB without a block)`)
      await tab.close()
    }

    // 2d. Slice 2 by hand: two strengths, glances, scale, pinch, both hands,
    // the palm and the light
    {
      const tab = await openTab(chrome.wsUrl, `${base}/index.html`)
      const { cdp } = tab
      const until = async (code, what) => {
        for (let i = 0; i < 100; i++) {
          if (await cdp.eval(`!!(${code})`)) return
          await sleep(40)
        }
        assert.fail(what + ': ' + code)
      }
      const Shift = 8
      const key = async (type, key, code, windowsVirtualKeyCode, modifiers = 0, text) =>
        cdp.send('Input.dispatchKeyEvent', { type: type === 'down' ? (text ? 'keyDown' : 'rawKeyDown') : 'keyUp', key, code, windowsVirtualKeyCode, modifiers, text })
      const press = async (...a) => { await key('down', ...a); await key('up', ...a.slice(0, 4)) }
      // The end of a touch names the fingers that leave, without names all do.
      const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent',
        { type, touchPoints: points.map(([x, y, id = 0]) => ({ x, y, id })) })
      await until('terrace.ready&&units[0].geom', 'scene')
      await cdp.eval(`(() => {
        // Time matters more than pixels here, see above.
        terrace.backend.render = () => {}
        globalThis.forces = []
        const { hit } = Bronze.prototype
        Bronze.prototype.hit = function(...a) { forces.push(+a[1].toFixed(2)); return hit.apply(this, a) }
      })()`)

      // On a cold shader cache the first frame can still be in flight.
      await cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
      await press('1', 'Digit1', 49, 0, '1')
      await press('!', 'Digit1', 49, Shift, '!')
      await cdp.eval('units[0].btn.focus()')
      await press('Enter', 'Enter', 13, 0, '\r')
      await press('Enter', 'Enter', 13, Shift, '\r')
      assert.deepEqual(await cdp.eval('forces'), [.75, .32, .75, .32], 'keys and Enter, with Shift and without')
      await press('ArrowLeft', 'ArrowLeft', 37)
      await press('ArrowUp', 'ArrowUp', 38)
      await until('settings.yaw>.09&&settings.elevation<seated-4', 'arrows turn the head')
      await press('ArrowRight', 'ArrowRight', 39)
      await press('ArrowDown', 'ArrowDown', 40)
      await until('Math.abs(settings.yaw)<.01&&Math.abs(settings.elevation-seated)<.1', 'and back')
      await press('+', 'Equal', 187, Shift, '+')
      await until('settings.zoom>defaultZoom*1.05', 'plus comes closer')
      await press('-', 'Minus', 189, 0, '-')
      await until('Math.abs(settings.zoom-defaultZoom)<1e-6', 'minus goes back')

      // Two fingers on the scenery, then one of them stays and looks around.
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
      await touch('touchStart', [500, 250])
      await touch('touchStart', [500, 250], [700, 250, 1])
      assert(await cdp.eval('!!pinch&&!lookDrag'))
      for (const d of [10, 20, 30]) await touch('touchMove', [500 - d, 250], [700 + d, 250, 1])
      await until('Math.abs(settings.zoom-Math.min(1.29,defaultZoom*1.3))<.02', 'a pinch changes the scale')
      await touch('touchEnd', [730, 250, 1])
      assert(await cdp.eval('!pinch&&!!lookDrag&&settings.yaw===0'))
      await touch('touchMove', [540, 250])
      await until('settings.yaw>.02', 'the other finger looks around')
      await touch('touchEnd')
      assert(await cdp.eval('!pinch&&!lookDrag'))
      await cdp.eval('changeView(seated,0,defaultZoom)')

      // Both hands play different bowls at the same time.
      await cdp.eval('setNotes([144,216,288]);forces.length=0')
      await sleep(300)
      const rims = await cdp.eval('[units[0],units[2]].map(u=>[Math.round(u.geom.x),Math.round(u.geom.y+.36*u.geom.r)])')
      await touch('touchStart', rims[0])
      await touch('touchStart', rims[0], [...rims[1], 1])
      assert.equal(await cdp.eval('contacts.size'), 2)
      assert.equal(await cdp.eval('leadingHand(units,performance.now()).i'),2)
      assert(await cdp.eval('!pinch&&settings.zoom===defaultZoom'))
      await sleep(300)
      await touch('touchEnd', [...rims[1], 1])
      await touch('touchEnd')
      await until('forces.length===2&&units[0].synth?.state.strikes.length&&units[2].synth?.state.strikes.length&&units[1].synth?.state.strikes.length===0', 'two hands, two struck bowls')
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })

      // A palm in the middle of a ringing bowl.
      await cdp.eval('count(1);units[0].hit(1,1)')
      await sleep(700)
      const [cx, cy] = await cdp.eval(`(({x,y,r})=>{
        let best=[9];for(let dy=-r;dy<r;dy+=2){const p=units[0].locate({clientX:x,clientY:y+dy,timeStamp:0});if(p.r<best[0])best=[p.r,x,y+dy]}
        return best.slice(1)})(units[0].geom)`)
      const mouse = type => cdp.send('Input.dispatchMouseEvent', { type, x: cx, y: cy, button: 'left', clickCount: 1 })
      const peak = () => cdp.eval('units[0].peak(performance.now())')
      const loud = await peak(), before = await cdp.eval('forces.length')
      await mouse('mousePressed')
      await until('units[0].palm', 'the palm lies on the bowl')
      await sleep(200)
      await mouse('mouseReleased')
      // A device can queue more than 200 ms of audio. Sample the sound
      // after the release reaches the listener, even on those devices.
      await until('heardTime()>=units[0].synth.state.palm.until', 'the release reaches the output')
      const half = await peak()
      assert(half < .6 * loud && half > .02 * loud, `half damped: ${loud} ${half}`)
      await mouse('mousePressed')
      await until('units[0].palm', 'the palm again')
      await until('!units[0].ringing(performance.now())', 'held long enough the bowl is silent')
      await mouse('mouseReleased')
      assert.equal(await cdp.eval('forces.length'), before, 'the palm does not strike')

      // «Присутствие»: the veil of the page follows the bowl.
      const shade = () => cdp.eval('+getComputedStyle(document.body,":after").opacity')
      await cdp.eval('startPiece(4);brightUntil=0')
      await until('veil>.83', 'dark without a sound')
      await sleep(600)
      assert(await shade() > .8)
      await cdp.eval('units[0].hit(1,1)')
      await sleep(1500)
      assert(await shade() < .2, 'a strike brings the light back')
      await cdp.eval('switchMode("play")')
      await sleep(600)
      assert.equal(await shade(), 0)

      await checkCamera(cdp, until)
      await checkMallet(cdp, until)
      await checkPanels(cdp, press)
      assert.deepEqual(tab.errors, [], 'slice 2 errors: ' + tab.errors.join('; '))
      console.log('OK by hand: two strengths, glances, scale, pinch, both hands, palm, light')
      await tab.close()
    }

    // 2e. The blind comparison, opened as a file
    {
      const tab = await openTab(chrome.wsUrl, 'file://' + path.join(root, 'checks/compare-v1-v2.html'), 900, 1200)
      const { cdp } = tab
      for (let k = 0; k < 5; k++) {
        const levels = await cdp.eval(`prepare(${k}).then(pair=>pair.map(({sound,gain})=>gain*sound.getChannelData(0).reduce((a,v)=>Math.max(a,Math.abs(v)),0)))`)
        assert(levels.every(v => v > .05 && v < .97), 'scene ' + k + ' ' + levels)
      }
      await cdp.eval('views[0].plays[0].click()')
      await sleep(400)
      await cdp.eval('views[0].plays[1].click();views[0].votes[1].click()')
      await sleep(200)
      assert.equal(await cdp.eval('playing.side'), 1)
      assert(!/v[12]/.test(await cdp.eval('document.querySelector("main").innerText')), 'nothing gives the voices away')
      await cdp.eval('document.getElementById("reveal").click()')
      assert.equal(await cdp.eval('views.every(({answer},k)=>answer.textContent.includes("А: v"+keys[k][0]))'), true)
      await cdp.eval('stop()')
      assert.deepEqual(tab.errors, [], 'comparison errors: ' + tab.errors.join('; '))
      console.log('OK compare-v1-v2.html: 5 scenes, switching, reveal')
      await tab.close()
    }

    // 2f. Slice 3 on a real WebGL 2: the water at rest and in motion, one call for the
    // drops, the passage of the light and a context that is lost and returned
    {
      const tab = await openTab(chrome.wsUrl, `${base}/index.html`, 560, 420)
      const { cdp } = tab
      const until = async (code, what, tries = 200) => {
        for (let i = 0; i < tries; i++) {
          if (await cdp.eval(`!!(${code})`)) return
          await sleep(50)
        }
        assert.fail(what + ': ' + code)
      }
      await until('terrace.ready&&units[0].geom', 'scene')
      await cdp.eval('unlock();space(0);settings.motion=false;settings.daytime="day";syncLighting()')

      const flags=await cdp.eval(`(${farCloth})()`)
      console.log('Distant flags (degrees)',flags)
      assert(flags.error===0&&flags.count>300000&&flags.peak<=22&&flags.mean>=7&&flags.mean<=13)

      // The vertex shader reads the height of the water from the chart. Read the
      // raised surface back and compare it with the sum of all swells.
      const relief = await cdp.eval(`(() => {
        const gl = document.createElement('canvas').getContext('webgl2'), p = gl.createProgram(), count = 900
        for (const [kind, src] of [[gl.VERTEX_SHADER, shaders.surface], [gl.FRAGMENT_SHADER, '#version 300 es\\nprecision highp float;out vec4 c;void main(){c=vec4(1.);}']]) {
          const s = gl.createShader(kind); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s)
        }
        gl.transformFeedbackVaryings(p, ['P'], gl.SEPARATE_ATTRIBS); gl.linkProgram(p); gl.useProgram(p)
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p))
        const points = new Float32Array(3 * count), full = {water: .75, wet: .955}
        // From the very middle to the wall on all bearings.
        for (let i = 0; i < count; i++) points.set([Math.cos(i * 2.4) * Math.sqrt(i / count) * .95, 0, Math.sin(i * 2.4) * Math.sqrt(i / count) * .95], 3 * i)
        const place = gl.getAttribLocation(p, 'position'), out = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW)
        gl.enableVertexAttribArray(place); gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 0, 0)
        gl.bindBuffer(gl.ARRAY_BUFFER, null)
        gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, out); gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, 12 * count, gl.STREAM_READ)
        const at = name => gl.getUniformLocation(p, name), id = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1], seen = []
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        for (const detail of [0, 1]) {
          const pond = new Pond()
          pond.step(0, () => ({level: 1, blows: [{at: 0, age: 0, force: 1, angle: .7, inside: 0, soft: .008}]}), full)
          pond.step(260, () => ({level: 1, blows: []}), full)
          const {around, rows} = charts[detail]
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, around, rows, 0, gl.RGBA, gl.FLOAT, pond.paint(detail))
          gl.uniform1i(at('pond'), 0); gl.uniform1f(at('wetRadius'), full.wet)
          gl.uniformMatrix4fv(at('model'), false, id); gl.uniformMatrix4fv(at('view'), false, id)
          function surface(rise, run) {
            gl.uniform2f(at('meniscus'), rise, run)
            gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out)
            gl.enable(gl.RASTERIZER_DISCARD); gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS, 0, count); gl.endTransformFeedback()
            gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null); gl.bindBuffer(gl.ARRAY_BUFFER, out)
            const y = new Float32Array(3 * count); gl.getBufferSubData(gl.ARRAY_BUFFER, 0, y); gl.bindBuffer(gl.ARRAY_BUFFER, null)
            return y
          }
          const rise = .019, run = wetRadius(full.water + rise) - wetRadius(full.water)
          const y = surface(0, 0), raised = surface(rise, run)
          let top = 0, off = 0, edge = 0
          for (let i = 0; i < count; i++) {
            const x = points[3 * i], z = points[3 * i + 2], a = Math.atan2(z, x), j = besselAt(0, 0)
            const h = swells().reduce((sum, w, k) => sum + besselAt(w.a * Math.hypot(x, z) / full.wet, w.m, j)[w.m] * (pond.high[2 * k] * Math.cos(w.m * a) + pond.high[2 * k + 1] * Math.sin(w.m * a)), 0)
            top = Math.max(top, Math.abs(h)); off = Math.max(off, Math.abs(h - y[3 * i + 1]))
            const r = Math.hypot(x, z), lift = Math.exp((r - full.wet) * basin / Math.sqrt(tension / earth))
            edge = Math.max(edge, Math.abs(raised[3*i+1] - y[3*i+1] - rise*lift),
              Math.abs(Math.hypot(raised[3*i], raised[3*i+2]) - r - run*lift))
          }
          seen.push({top, off, edge, error: gl.getError()})
        }
        return seen
      })()`)
      for (const {top, off, error} of relief) assert(error === 0 && top > .001 && off < .03 * top, 'the water on the card is the water of the model: ' + JSON.stringify(relief))
      for (const {edge} of relief) assert(edge < 1e-6, 'capillary profile on top of the moving surface: ' + edge)

      // Water at rest is a mirror: with the wind off not one pixel changes, for one
      // bowl and for three, before a strike and after the last wave has died.
      await cdp.eval(`(() => {
        const px = () => {
          const gl = terrace.backend.gl, {width, height} = terrace.canvas, px = new Uint8Array(4 * width * height)
          cancelAnimationFrame(frame); clearTimeout(terrace.idle); frame = 0
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px)
          return px
        }
        const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++; return n }
        // Cropping the indexed draw must be lossless even with the wind
        // at full force, along the silhouette and while looking upwards.
        globalThis.foliage = () => {
          const b=terrace.backend,seen=[]
          for(const [elevation,yaw] of [[21,0],[-9,.45],[1,1.21],[6,-1.09]]){
            Object.assign(settings,{elevation,yaw});layout()
            terrace.quality=1;terrace.compose(performance.now())
            const s=terrace.state
            s.air=1;s.wind=4.13+elevation*.17;s.fill=settings.amount;s.flow=0
            const q=sceneFrame(units,0,s,terrace.w,terrace.h,terrace.frame)
            // Even shade alone can vary by one colour step between GPU
            // draws. Reuse the exact background under the two index spans.
            const {gl,draw}=b
            let background
            b.draw=function(name,u,...args){
              if(name!=='shade')return draw.call(this,name,u,...args)
              if(!background){
                draw.call(this,name,u,...args)
                const {drawingBufferWidth:w,drawingBufferHeight:h}=gl
                background=this.canvas(18,w,h)
                for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.NEAREST)
                gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,w,h)
              }
              draw.call(this,'blend',Object.assign(Object.create(u),{earlier:18,later:18,before:18,turn:1,part:1}),'deck')
            }
            b.render(q)
            const partial=px(),trees=b.meshes.canopy,cloth=b.meshes.votive
            const ratio=trees.visible/trees.count
            for(const mesh of [trees,cloth]){mesh.visible=mesh.count;mesh.offset=0}
            b.render(q)
            seen.push([ratio,differ(partial,px())])
            delete b.draw
            gl.deleteTexture(background)
            if(gl.getError()!==gl.NO_ERROR)throw Error('Foliage comparison')
          }
          orbit(seated);layout()
          return seen
        }
        const ring = f => ({level: .9, peak: 1, contact: 0, blows: [], waves: [1, 2.7, 5, 8, 11].map((r, j) => ({hz: f * r, power: j ? [0, 0, 0] : [.8, .7, .3]}))})
        // Isolate the incoming carrier. The wall keeps a constant low
        // amplitude below onset, with neither slow motion nor splashing.
        globalThis.exposure = () => {
          orbit(86);layout()
          const u=units[0], p=u.pond=new Pond()
          u.pose=new Mallet()
          u.sound=()=>({level:0,blows:[],exciter:.3,waves:[{hz:146.83,power:[.0064,.0064,0]}]})
          p.swells=()=>{}
          terrace.moved=true
          let first, changed=0
          for(let i=0;i<42;i++){
            const t=1e5+i*1000/60
            if(i<30)sceneFrame(units,t,terrace.state,terrace.w,terrace.h,terrace.frame)
            else {
              terrace.quality=1;terrace.moved=true;terrace.paint(t)
              const next=px()
              first??=next
              changed+=differ(first,next)
            }
          }
          delete u.sound
          orbit(seated);layout()
          return {changed,centre:p.travel[0]}
        }
        globalThis.rest = n => {
          count(n); terrace.wind = 7.3; terrace.quality = 1; terrace.fill = settings.amount; terrace.moved = true; layout()
          for (const u of units) { u.damp(); u.pose = new Mallet(); u.pond = u.spray = null }
          let t = 1e6
          const look = after => { t += after; terrace.wind = 7.3; terrace.moved = true; terrace.quality = 1; terrace.paint(t); return px() }
          look(16)
          const first = look(16), later = look(5000), much = look(61000)
          for (const [i, u] of units.entries()) u.sound = () => ring([146.83, 288, 528][i])
          // The water and its drops live through every frame, only the last one is drawn.
          const pass = (frames, ms) => { for (let i = 0; i < frames && units.some(u => i < 9 || u.pond.moving || u.spray.count); i++) sceneFrame(units, t += ms, terrace.state, terrace.w, terrace.h, terrace.frame) }
          pass(30, 16)
          const loud = look(16)
          for (const u of units) u.sound = () => ({level: 0, peak: 0, contact: 0, blows: []})
          pass(600, 40)
          const calm = units.every(u => !u.pond.moving), again = look(16)
          for (const u of units) delete u.sound
          return {still: [differ(first, later), differ(first, much)], loud: differ(first, loud), calm, again: differ(first, again), all: first.length / 4, error: terrace.backend.gl.getError()}
        }
      })()`)
      await until('!terrace.turning','steady exposure')
      const checkFoliage=async()=>{
        const leaves=await cdp.eval('foliage()')
        assert(leaves[0][0]<.65&&leaves.every(([,error])=>error===0),'cropping changes the picture '+JSON.stringify(leaves))
      }
      await checkFoliage()
      const exposure=await cdp.eval('exposure()')
      assert(exposure.centre>0 && exposure.changed===0, JSON.stringify(exposure))
      console.log('OK carrier at 60 Hz, 12 frames',exposure)
      for (const n of [1, 3]) {
        const seen = await cdp.eval(`rest(${n})`)
        assert.equal(seen.error, 0)
        assert.deepEqual(seen.still, [0, 0], `still water of ${n} trembles: ` + JSON.stringify(seen))
        assert(seen.loud > .01 * seen.all, `the sound of ${n} moves the water: ` + JSON.stringify(seen))
        assert(seen.calm && seen.again === 0, `the water of ${n} returns to the same mirror: ` + JSON.stringify(seen))
      }
      await cdp.eval('count(1)')

      for(const [kind,seat] of [['soft',55],['hit',55],['song',55],['song',21]]){
        const result=await cdp.eval(`(${waterMotion})("${kind}",${seat})`)
        const {centre,edge,airborne,packets,visible,bright,rings,error}=result
        console.log('12 frames of water',JSON.stringify(result))
        assert.equal(error,0)
        assert(centre>.25&&edge>1,'waves must reach the whole mirror')
        if(kind==='soft')assert(!airborne&&!packets&&!visible,'no atomisation during a light rub')
        else {
          assert(visible>=2&&bright>=2.5*visible,'beads need highlights larger than an isolated pixel')
          assert(packets>0&&rings>=8,'a landing must leave a visible ripple')
        }
        if(kind==='song'&&seat===55)assert(edge>centre,'the strongest movement must be near the wall')
      }

      // The number of calls does not depend on the number of drops.
      const calls = await cdp.eval(`(() => {
        count(3)
        for (const u of units) u.sound = () => ({level: .97, peak: 1, contact: 0, blows: [],
          waves: [1, 2.7, 5, 8, 11].map((r, j) => ({hz: 147 * r, power: j ? [0, 0, 0] : [.94, .7, .6]}))})
        layout()
        const gl = terrace.backend.gl, seen = []
        for (const name of ['drawElements', 'drawElementsInstanced']) {
          const f = gl[name]
          gl[name] = function(...a) { seen.push(a[4] || 0); return f.apply(gl, a) }
        }
        let t = performance.now()
        const samples = []
        for (const u of units) u.spray = new Spray(917 + 104729 * u.i)
        for (let i = 0; i < 80; i++) {
          seen.length = 0
          terrace.paint(t += 16)
          samples.push({all: seen.length, copies: seen.filter(Boolean), drops: units.map(u => u.spray.count)})
        }
        delete gl.drawElements; delete gl.drawElementsInstanced
        for (const u of units) delete u.sound
        const error = gl.getError()
        count(1)
        return {samples,error}
      })()`)
      assert.equal(calls.error, 0)
      for (const {copies,drops,all} of calls.samples) {
        assert.deepEqual(copies, drops.filter(Boolean), 'one call per airborne swarm')
        assert(all <= 20, 'calls for three loud bowls: ' + all)
      }
      const busy = calls.samples.find(({drops})=>drops.every(n=>n>3))
      assert(busy, 'three simultaneous splashes')
      assert(calls.samples.slice(30).some(({drops})=>drops.includes(0)), 'a pause between bursts')

      // The light follows a choice in the menu without a jump.
      await until('!terrace.turning', 'daylight')
      const passage = await cdp.eval(`(async () => {
        // Let the software renderer finish what it was asked for before.
        const gl = terrace.backend.gl, seen = []
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
        $('daytime').value = 'dusk'; $('daytime').onchange({target: $('daytime')})
        const start = performance.now()
        while (performance.now() - start < 8000) {
          await new Promise(requestAnimationFrame)
          seen.push(terrace.state.daylight.day)
          if (!terrace.turning && seen.at(-1) === sunlight.dusk.day) break
        }
        return {seen, ms: performance.now() - start, error: terrace.backend.gl.getError()}
      })()`)
      assert.equal(passage.error, 0)
      assert(passage.ms > 1100, 'the passage takes its time: ' + passage.ms)
      assert(passage.seen.filter(x => x > .24 && x < .99).length >= 3, 'there is a light in between: ' + passage.seen)
      assert(passage.seen.every((x, i) => !i || x <= passage.seen[i - 1]), 'and no way back')

      // Lose the context for real and get it back.
      await cdp.eval(`(() => {
        // The same moment painted twice gives the same picture.
        // The water is in the middle of a sound, so its charts have to come back too.
        const wavy = () => {
          const pond = new Pond(), full = {water: .75, wet: .955}
          for (let t = 0; t < 700; t += 16) pond.step(t, () => ({level: 1, blows: t ? [] : [{at: 0, age: 0, force: 1, angle: .7, inside: 0, soft: .008}],
            waves: [1, 2.7, 5, 8, 11].map((r, j) => ({hz: 147 * r, power: j ? [0, 0, 0] : [.9, .8, .3]}))}), full)
          pond.step = () => {}
          return pond
        }
        globalThis.look = () => {
          const gl = terrace.backend.gl, {width, height} = terrace.canvas, px = new Uint8Array(4 * width * height)
          units[0].damp(); units[0].pond = wavy(); units[0].pose = new Mallet(); units[0].spray = null
          terrace.wind = 7.3; terrace.quality = 1; terrace.moved = true; layout(); terrace.paint(61234)
          cancelAnimationFrame(frame); frame = 0
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px)
          return {px, error: gl.getError()}
        }
        globalThis.picture = look()
        globalThis.painter = terrace.backend
        globalThis.cut = painter.gl.getExtension('WEBGL_lose_context')
        units[0].hit(1, 1)
        cut.loseContext()
      })()`)
      await until('!terrace.ready&&!document.body.dataset.renderer', 'the page notices the loss')
      assert(await cdp.eval('units[0].ringing(performance.now())&&!terrace.still'), 'the sound goes on, no other view yet')
      await cdp.eval('cut.restoreContext()')
      await until('terrace.ready&&document.body.dataset.renderer==="webgl"', 'WebGL is back', 400)
      const back = await cdp.eval(`(() => {
        const {px, error} = look()
        let sum = 0, bright = 0
        for (let i = 0; i < px.length; i++) { sum += Math.abs(px[i] - picture.px[i]); bright = Math.max(bright, i % 4 < 3 ? px[i] : 0) }
        return {error, bright, difference: sum / px.length, fresh: terrace.backend !== painter, first: picture.error, still: terrace.still}
      })()`)
      assert.equal(back.error, 0)
      assert(back.fresh && !back.still && back.bright > 120, JSON.stringify(back))
      assert(back.difference < .5, 'the same picture as before the loss: ' + back.difference)
      await checkFoliage()
      // Lost again in the middle of the repair.
      await cdp.eval('cut.loseContext()')
      await until('!terrace.ready', 'the second loss')
      await cdp.eval(`new Promise(done => {
        terrace.canvas.addEventListener('webglcontextrestored', () => setTimeout(() => { cut.loseContext(); done() }), {once: true})
        cut.restoreContext()
      })`)
      await sleep(300)
      assert(await cdp.eval('!terrace.ready&&!terrace.still'))
      await cdp.eval('cut.restoreContext()')
      await until('terrace.ready&&document.body.dataset.renderer==="webgl"', 'back after a broken repair', 400)
      assert.equal(await cdp.eval('look().error'), 0)
      // A context that never returns.
      await cdp.eval('terrace.losses=[];cut.loseContext()')
      await until('terrace.still&&terrace.ready&&document.body.dataset.renderer==="canvas"', 'the prepared views take over', 300)
      assert.deepEqual(await cdp.eval(`(()=>{
        const painter=terrace.backend, draw=painter.mallet, counts=[]
        let calls=0
        painter.mallet=function(...args){calls++;return draw.apply(this,args)}
        for(const n of [1,2,3]){
          count(n);layout()
          const t=performance.now()
          units[0].steer(.4,t)
          for(const dt of [0,120,420]){
            calls=0
            for(const u of units)u.pose.advance(t+dt,u.rest)
            const a=terrace.state
            painter.render(sceneFrame(units,t+dt,a,terrace.w,terrace.h,terrace.frame),units,t+dt,a,terrace.w,terrace.h)
            counts.push(calls)
          }
        }
        painter.mallet=draw
        return counts
      })()`),Array(9).fill(1),'one Canvas 2D mallet, even in transit')
      // The prepared view keeps the simulated chart. Advancing just the
      // display clock must not move a wave or a highlight on its own.
      const fallback=await cdp.eval(`(()=>{
        count(1);orbit(55);settings.amount=terrace.fill=.76;layout()
        const u=units[0],s=terrace.state,b=terrace.backend
        const voice=new BowlState(0,146.83,{model:2,count:1,tool:0,amount:.76})
        u.pose=new Mallet();u.pond=new Pond();u.spray=new Spray(275)
        u.sound=t=>voice.read(t/1000)
        const step=t=>sceneFrame(units,t,s,terrace.w,terrace.h,terrace.frame)
        // Repeated direct readback can change Chromium's canvas raster
        // backend halfway through the comparison. Read a copy each time.
        const output=document.createElement('canvas')
        output.width=b.g.canvas.width;output.height=b.g.canvas.height
        const read=output.getContext('2d',{willReadFrequently:true})
        const draw=(frame,t)=>{
          b.render(frame,units,t,s,terrace.w,terrace.h)
          read.clearRect(0,0,output.width,output.height)
          read.drawImage(b.g.canvas,0,0)
          return read.getImageData(0,0,output.width,output.height).data
        }
        const difference=(a,b)=>{
          let n=0
          for(let j=1;j<a.length;j+=4)if(Math.abs(a[j]-b[j])>4)n++
          return n
        }
        const still=draw(step(0),0)
        voice.add(planHit(voice,0,{force:.98,angle:-.52,r:1}))
        let current
        for(let j=1;j<=14;j++)current=step(j*1000/60)
        const hit=draw(current,233),light=b.maps[0].image.data.slice(),same=draw(current,573)
        if(!b.maps[0].image.data.every((v,i)=>v===light[i]))throw Error('animated fallback carrier')
        const falling=u.pond.impacts
        u.pond.land(-.39,-.53,.00006,.026)
        const ring=draw(current,573)
        delete u.sound
        return {impact:difference(still,hit),clock:difference(hit,same),ring:difference(same,ring),falling}
      })()`)
      console.log('Canvas water',fallback)
      assert(fallback.impact>200&&fallback.clock===0&&fallback.ring>3,JSON.stringify(fallback))
      assert.deepEqual(tab.errors, [], 'slice 3 errors: ' + tab.errors.join('; '))
      console.log(`OK slice 3: the water of the model, a still mirror for one bowl and three, ${busy.all} calls for three bowls with ${busy.drops.join('+')} drops, ` +
        `passage ${passage.ms.toFixed(0)} ms, context lost and returned (difference ${back.difference.toFixed(3)} of 255), fallback`)
      await tab.close()
    }

    // 2g. Slice 4
    await shelfAndWords(chrome, base)
  } finally {
    await chrome.close()
    server.close()
  }
}

run().catch(err => {
  console.error(err)
  process.exit(1)
})
