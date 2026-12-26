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
  const proc = spawn(bin, [
    '--headless=new',
    '--mute-audio',
    '--remote-debugging-port=0',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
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

  // The first icons of a phone have names, until the first gesture.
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
    assert((await row()).sizes.every(s => s === 0), 'after the first gesture only icons stay')
  }

  // The names of the modes on a bright sky, against what is painted there.
  await resize(1280, 820)
  const contrast = async old => {
    const words = await cdp.eval(`(async()=>{
      body.style.cssText=${JSON.stringify(old ? '--idle:#f0f2f2bf;--shade:#03081482' : '')}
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
      choosePiece();panel.close()
      startPiece(0)
    }
    const ctx=room.ctx,voice=units[0],state=study?fixed:practice
    $(study?'help':'menuButton').click()
    for(const code of ['ru','es','de','fr','pt','ja','zh','el','en']){
      picker.value=code
      picker.dispatchEvent(new Event('change',{bubbles:true}))
      check(document.documentElement.lang===code&&lang===code,'lang')
      check(document.title===tr(study?'lab':'app'),'title')
      check(document.querySelector('h1').textContent===document.title,'heading')
      check(localStorage.getItem('bowls2.lang')===code,'preference')
      check(uiOpen()&&ctx===room.ctx&&voice===units[0]&&state===(study?fixed:practice),'audio and dialog')
      check(voice.btn.ariaLabel.includes(tr('hz')),'pitch')
      check([...document.querySelectorAll('.close')].every(b=>b.ariaLabel===tr('close')),'close')
      if(code!=='ru'){
        const words=[...document.querySelectorAll('body *:not(script,style,option[lang])')]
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

  // And the laboratory
  {
    const tab = await openTab(chrome.wsUrl, `${base}/dist/echo.html`)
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
    console.log('OK dist/echo.html and live switching in 9 languages')
    await tab.close()
  }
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
  for(const id of ['water','place','tool']){
    await click('#'+id+'Button')
    assert(await cdp.eval(`uiOpen()&&!$('${id}Panel').hidden&&!body.classList.contains('immersed')`),id)
    assert(await cdp.eval(`[...document.querySelectorAll('.drawer:not([hidden]) .close')].some(b=>b.offsetWidth>=44&&b.offsetHeight>=44)`),id)
    await event('mouseMoved',540,500)
    await event('mouseMoved',640,550)
    await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:640,y:500,deltaY:140,deltaX:0})
    await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:530,y:100,deltaY:100,deltaX:0})
    await press('1','Digit1',49,0,'1')
    assert(await cdp.eval('settings.zoom===1&&settings.yaw===0&&settings.elevation===seated'))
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
        if(settings.elevation!==a||settings.seat!==a||settings.yaw||settings.zoom!==1)throw Error('orbit '+a)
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
  console.log('OK panels: 3 drawers, wheels, chord, 5 backdrops, Escape, capture, saved angle, rim',checked)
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
      await until('settings.zoom>1.05', 'the wheel changes the scale during a practice')
      await press('Home')
      await until('settings.yaw===0&&settings.zoom===1', 'Home centres the view during a practice')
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
      await until('settings.zoom>1.05', 'plus comes closer')
      await press('-', 'Minus', 189, 0, '-')
      await until('Math.abs(settings.zoom-1)<1e-6', 'minus goes back')

      // Two fingers on the scenery, then one of them stays and looks around.
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
      await touch('touchStart', [500, 250])
      await touch('touchStart', [500, 250], [700, 250, 1])
      assert(await cdp.eval('!!pinch&&!lookDrag'))
      for (const d of [10, 20, 30]) await touch('touchMove', [500 - d, 250], [700 + d, 250, 1])
      await until('Math.abs(settings.zoom-1.29)<.02', 'a pinch changes the scale')
      await touch('touchEnd', [730, 250, 1])
      assert(await cdp.eval('!pinch&&!!lookDrag&&settings.yaw===0'))
      await touch('touchMove', [540, 250])
      await until('settings.yaw>.02', 'the other finger looks around')
      await touch('touchEnd')
      assert(await cdp.eval('!pinch&&!lookDrag'))
      await cdp.eval('changeView(seated,0,1)')

      // Both hands play different bowls at the same time.
      await cdp.eval('setNotes([144,216,288]);forces.length=0')
      await sleep(300)
      const rims = await cdp.eval('[units[0],units[2]].map(u=>[Math.round(u.geom.x),Math.round(u.geom.y+.36*u.geom.r)])')
      await touch('touchStart', rims[0])
      await touch('touchStart', rims[0], [...rims[1], 1])
      assert.equal(await cdp.eval('contacts.size'), 2)
      assert.equal(await cdp.eval('leadingHand(units,performance.now()).i'),2)
      assert(await cdp.eval('!pinch&&settings.zoom===1'))
      await sleep(300)
      await touch('touchEnd', [...rims[1], 1])
      await touch('touchEnd')
      await until('forces.length===2&&units[0].synth&&units[2].synth&&!units[1].synth', 'two hands, two bowls')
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
          gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out)
          gl.enable(gl.RASTERIZER_DISCARD); gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS, 0, count); gl.endTransformFeedback()
          gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null); gl.bindBuffer(gl.ARRAY_BUFFER, out)
          const y = new Float32Array(3 * count); gl.getBufferSubData(gl.ARRAY_BUFFER, 0, y); gl.bindBuffer(gl.ARRAY_BUFFER, null)
          let top = 0, off = 0
          for (let i = 0; i < count; i++) {
            const x = points[3 * i], z = points[3 * i + 2], a = Math.atan2(z, x), j = besselAt(0, 0)
            const h = swells().reduce((sum, w, k) => sum + besselAt(w.a * Math.hypot(x, z) / full.wet, w.m, j)[w.m] * (pond.high[2 * k] * Math.cos(w.m * a) + pond.high[2 * k + 1] * Math.sin(w.m * a)), 0)
            top = Math.max(top, Math.abs(h)); off = Math.max(off, Math.abs(h - y[3 * i + 1]))
          }
          seen.push({top, off, error: gl.getError()})
        }
        return seen
      })()`)
      for (const {top, off, error} of relief) assert(error === 0 && top > .001 && off < .03 * top, 'the water on the card is the water of the model: ' + JSON.stringify(relief))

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
