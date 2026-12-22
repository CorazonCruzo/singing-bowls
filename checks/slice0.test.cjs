// Run with node checks/slice0.test.cjs. The whole instrument on a virtual
// clock, with a minimal page and an audio device that only keeps the time.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8')
const files = ['vendor/geometry.js','scene.js','terrace.js','gesture.js','mallet.js','sound.js',
  'bowl.js','pointer.js','scores.js','tape.js','studio.js']

class Element {
  constructor(page) {
    Object.assign(this, {page,children:[],style:{setProperty() {}},dataset:{},attributes:{},
      listeners:[],parts:{},text:'',value:'',hidden:false,open:false,validity:{valid:true}})
    const names = this.names = new Set()
    this.classList = {
      add:n => names.add(n), remove:n => names.delete(n), contains:n => names.has(n),
      toggle(n, on = !names.has(n)) { on ? names.add(n) : names.delete(n) }
    }
  }
  get textContent() { return this.text + this.children.map(c => c.textContent).join('') }
  set textContent(s) { this.text = String(s); this.children = [] }
  get innerHTML() { return this.text }
  set innerHTML(s) { this.textContent = s }
  get firstElementChild() { return this.querySelector('first') }
  get lastChild() { return this.querySelector('last') }
  querySelector(name) { return this.parts[name] ??= new Element(this.page) }
  querySelectorAll() { return [] }
  detach(items) { for (const c of items) c.remove() }
  append(...items) {
    this.detach(items)
    for (const c of items) c.parentNode = this
    this.children.push(...items)
  }
  prepend(...items) { this.append(...items); this.children.unshift(...this.children.splice(-items.length)) }
  replaceChildren(...items) { this.textContent = ''; this.append(...items) }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this) }
  setAttribute(name, value) { this.attributes[name] = value }
  removeAttribute(name) { delete this.attributes[name] }
  addEventListener(type, fn, capture = false) { this.listeners.push({type,fn,capture}) }
  closest() { return null }
  matches() { return false }
  focus() {}
  setPointerCapture() {}
  showModal() { this.open = true }
  close() { this.open = false; this.onclose?.() }
  find(label) {
    for (const c of this.children) {
      if (c.onclick && c.textContent === label) return c
      const inner = c.find(label)
      if (inner) return inner
    }
  }
}

function instrument({storage = {}, hash = ''} = {}) {
  let now = 1000, serial = 0
  const jobs = new Map()
  const later = (fn, ms = 0) => { jobs.set(++serial, {at:now + Math.max(1,ms), fn}); return serial }
  const elements = {}
  const document = new Element()
  Object.assign(document, {hidden:false, fullscreenEnabled:true, body:new Element(),
    getElementById:id => elements[id] ??= new Element(),
    createElement:() => new Element()})
  const any = document.querySelector.bind(document)
  document.querySelector = name => name === 'dialog[open]' ?
    Object.values(elements).find(e => e.open) ?? null : any(name)
  // Capture listeners first, then the rest unless the event was stopped.
  function fire(type, event = {}) {
    let stopped = false
    const e = {type, target:document.body, preventDefault() {}, stopPropagation() { stopped = true }, ...event}
    for (const l of document.listeners) if (l.capture && l.type === type) l.fn(e)
    if (stopped) return
    for (const l of document.listeners) if (!l.capture && l.type === type) l.fn(e)
    document['on' + type]?.(e)
  }
  const param = () => ({value:0, target:null, setValueAtTime(v) { this.value = v; this.set = v },
    linearRampToValueAtTime() {}, cancelScheduledValues() {},
    setTargetAtTime(v) { this.target = v }})
  const contexts = []
  class AudioContext {
    constructor() { this.state = 'running'; this.sampleRate = 48000; this.resumed = 0; this.on = []; contexts.push(this) }
    get currentTime() { return (now - 1000) / 1000 }
    addEventListener(type, fn) { this.on.push(fn) }
    become(state) { this.state = state; for (const fn of this.on) fn() }
    resume() { this.resumed++; return this.refuse ? Promise.reject(Error('gesture')) : Promise.resolve() }
    createBuffer(channels, length) { return {getChannelData:() => new Float32Array(length)} }
  }
  for (const kind of ['Gain','DynamicsCompressor','WaveShaper','Delay','StereoPanner','BiquadFilter','BufferSource','Oscillator']) {
    AudioContext.prototype['create' + kind] = () => ({
      connect:next => next, disconnect() {}, addEventListener() {}, start() {}, stop(t) { this.end = t },
      setPeriodicWave() {}, gain:param(), frequency:param(), Q:param(), pan:param(), delayTime:param(),
      threshold:param(), ratio:param(), knee:param(), attack:param(), release:param()
    })
  }
  AudioContext.prototype.createPeriodicWave = () => ({})
  const window = {AudioContext, listeners:{}, addEventListener(type, fn) { this.listeners[type] = fn }}
  const location = {hash, protocol:'http:', href:'http://localhost/'}
  const context = vm.createContext({
    document, window, location, console, AudioContext, performance:{now:() => now}, navigator:{},
    matchMedia:() => ({matches:false, addEventListener() {}}),
    localStorage:{getItem:k => storage[k] ?? null, setItem(k, v) { storage[k] = v }},
    setTimeout:later, clearTimeout:id => jobs.delete(id), clearInterval:id => jobs.delete(id),
    setInterval:(fn, ms) => later(fn, ms), requestAnimationFrame:fn => later(() => fn(now), 16),
    Blob:class { constructor(parts) { this.parts = parts } }
  })
  for (const name of files) vm.runInContext(read(name), context, {filename:name})
  const run = code => vm.runInContext(code, context)
  function advance(ms) {
    const end = now + ms
    for (;;) {
      let next
      for (const [id, job] of jobs) if (job.at <= end && (!next || job.at < next[1].at)) next = [id, job]
      if (!next) break
      jobs.delete(next[0])
      now = Math.max(now, next[1].at)
      next[1].fn()
    }
    now = end
  }
  return {run, advance, fire, window, location, storage, contexts, $:id => elements[id],
    body:document.body, move:ms => { now += ms }, get now() { return now }}
}
const space = {code:'Space', key:' '}

// Б1. A strike rings to its natural end. Silence is not a gesture.
{
  const s = instrument()
  s.run('units[0].tune(108,false)')
  s.$('record').onclick()
  s.run('units[0].hit(1,.9)')
  const [synth, voice] = s.run('[units[0].synth,[...units[0].synth.strikes][0]]')
  s.advance(20000)
  assert.equal(s.run('units[0].synth'), synth)
  assert(synth.strikes.has(voice) && synth.tail > 5, 'the voice must be alive after 20 seconds')
  assert.equal(voice.gate.gain.target, null, 'nobody may fade the voice')
  assert(s.run('frame') > 0, 'the water still moves')
  s.advance(8000)
  assert.equal(synth.tail, 0)
  assert.equal(s.run('frame'), 0, 'frames stop when the bowl is silent')
  assert.equal(s.run('units[0].synth'), synth)
  s.run('for(let i=0;i<30;i++)units[0].sing(.8,.5,performance.now())')
  assert(synth.sustain)
  s.advance(20000)
  assert(synth.sustain, 'singing also rings after 12 seconds')
  s.advance(10000)
  assert.equal(synth.sustain, null, 'a silent bank is released')
  assert.equal(s.run('frame'), 0)
  assert.deepEqual([...s.run('recording.events.map(e=>e[2])')].filter(k => k === 2), [], 'no false damping on the tape')
  // A deliberate damping is still recorded.
  s.run('units[0].hit(1,.9);units[0].damp()')
  assert.equal(s.run('recording.events.at(-1)[2]'), 2)
}
// The recording keeps the whole decay, whenever it was stopped.
{
  const s = instrument()
  s.run('units[0].tune(108,false)')
  s.$('record').onclick()
  s.run('units[0].hit(1,.9)')
  s.advance(500)
  s.$('stopRecord').onclick()
  const tape = s.run('tracks[0]')
  assert(tape.ms > 1000 * s.run('Bronze.ring(0,108)') && tape.ms < 27000)
  assert(s.run('validTape(tracks[0])'))
  const length = (events, stopped) => s.run(`tapeLength(${JSON.stringify(events)},${stopped})`)
  assert.equal(length([[0,0,0,108,1,1],[900,0,2,108,0,0]], 1000), 1400)
  assert.equal(length([[0,0,0,108,1,1]], 60000), 60300)
  assert.equal(length([[1800000,0,0,60,1,1]], 0), 1811000)
  // The estimate and the voice share one deadline at every pitch.
  for (const id of [0,1,2]) for (const f of [60,144,440,1100]) {
    const [tail, ring] = s.run(`unlock();(()=>{const b=new Bronze(room,${f},${id},{count:3});b.hit(1,1);return [b.tail,Bronze.ring(${id},${f})]})()`)
    assert(Math.abs(tail - ring) < 1e-9)
  }
}

// Б5. The space bar pauses a practice and continues it from the same place.
{
  const s = instrument()
  s.run('startPiece(0)')
  s.advance(20000)
  const practice = s.run('practice')
  s.fire('keydown', space)
  assert(practice.paused)
  assert.equal(s.run('practice'), practice)
  assert.equal(s.run('mode'), 'sessions')
  assert.equal(s.$('pause').textContent, 'Продолжить')
  s.advance(60000)
  s.fire('keydown', space)
  assert(!practice.paused)
  s.advance(1000)
  assert.equal(s.$('elapsed').textContent, '0:21 / 3:00')
  // In free play it still silences the bowls.
  s.run("switchMode('play');units[0].hit(1,.9)")
  s.fire('keydown', space)
  assert.equal(s.run('units[0].synth'), null)
}

// Б4. Only the bowls are held, never the stage. Pausing «Присутствие» holds them too.
{
  const s = instrument(), held = () => s.run('units.every(u=>u.el.inert)')
  s.run('startPiece(0)')
  assert(held() && !s.$('stage').inert)
  s.run('pausePiece()')
  assert(held() && !s.$('stage').inert)
  s.run("switchMode('play')")
  assert(!held())
  s.run('startPiece(4)')
  assert(!held())
  s.run('pausePiece()')
  assert(held())
  s.run("pausePiece();switchMode('play')")
  assert(!held())
}

// A practice waits for its last bowl before the closing words.
{
  const s = instrument()
  s.run('startPiece(0)')
  s.advance(180500)
  assert(s.run('practice') && s.run('units.some(u=>u.ringing(performance.now()))'))
  assert.equal(s.$('elapsed').textContent, '3:00 / 3:00')
  assert(!s.$('panel').open)
  s.advance(20000)
  assert(!s.run('practice') && s.$('panel').open)
}

// Б21. «Перед сном» dims, ends in the dark and asks only when touched.
{
  const s = instrument(), dark = () => s.body.classList.contains('dim')
  s.run('startPiece(1,false,180)')
  s.advance(4000)
  assert(dark())
  s.advance(210000)
  assert(s.run('practice.done') && dark() && !s.$('panel').open)
  assert.equal(s.storage['bowls2.pendingRating'], '1')
  assert.equal(s.run('clockTimer'), 0, 'the scheduler sleeps too')
  s.fire('pointermove', {pointerId:1})
  assert(!dark() && !s.$('panel').open)
  s.advance(3400)
  assert(dark())
  s.fire('keydown', {key:'Shift'})
  assert(!s.$('panel').open)
  s.fire('click')
  assert(s.$('panel').open && !dark())
  assert.equal(s.run('mode'), 'play')
  assert(s.$('content').find('Запомнить'))
  assert.equal(s.storage['bowls2.pendingRating'], 'null')

  // The button and the short sample end as usual.
  for (const start of ['startPiece(1);endPiece()', 'startPiece(1,true)']) {
    const t = instrument()
    t.run(start)
    t.advance(60000)
    assert(t.$('panel').open && !t.run('practice'))
    assert.equal(t.storage['bowls2.pendingRating'], undefined)
  }
  // The tab was closed at night. The question waits in «Слушать».
  const t = instrument({storage:{'bowls2.pendingRating':'1'}})
  assert(!t.$('panel').open)
  t.run('choosePiece()')
  t.$('content').find('Запомнить').onclick()
  assert.equal(JSON.parse(t.storage['bowls2.ratings'])[1].attempts, 1)
  assert(!t.$('content').find('Запомнить'))
  t.run('choosePiece()')
  assert(!t.$('content').find('Запомнить'))
}

// Б8. A steady 30 Hz display keeps full detail. Real overload does not.
{
  const quality = (step, work) => {
    const s = instrument()
    s.run(`sceneFrame=()=>({})
      units=[{ringing:()=>true,pose:{needsFrame:false}}]
      terrace.ready=true;terrace.w=1280;terrace.h=820;terrace.compose=()=>{}
      terrace.state={camera:{ray:()=>({x:0,y:0,z:1})}}`)
    s.run('terrace').backend = {render:() => s.move(work)}
    const start = s.now
    for (let i = 1; i <= 400; i++) {
      s.move(start + i * step - s.now)
      s.run('terrace.paint(performance.now())')
    }
    return s.run('terrace.quality')
  }
  assert.equal(quality(1000/60, 5), 1)
  assert.equal(quality(1000/30, 6), 1, 'power saving is not overload')
  assert(quality(1000/18, 6) < .7, 'below 24 frames a second')
  assert(quality(1000/30, 27) < .7, 'drawing takes the whole frame')
}

// Б13. An interrupted context is resumed, a refusal is not an error.
{
  const s = instrument()
  s.run('unlock()')
  const [c] = s.contexts
  assert.equal(c.resumed, 0)
  c.refuse = true
  c.become('interrupted')
  assert.equal(c.resumed, 1)
  s.run('unlock()')
  assert.equal(c.resumed, 2)
  c.become('closed')
  s.run('unlock()')
  assert.equal(c.resumed, 2)
}

// Б14. Every limit of a recording ends softly under a sounding bowl.
for (const limit of ['time', 'hits', 'events']) {
  const s = instrument()
  s.$('record').onclick()
  if (limit === 'time') {
    s.advance(179950)
    s.run('units[0].hit(1,.9)')
    s.advance(100)
  } else {
    s.run('units[0].hit(1,.9)')
    s.run(limit === 'hits' ? 'recording.hits=600' : 'while(recording.events.length<10999)recording.events.push([0,0,0,144,1,1,0,0,0,0])')
    s.run('units[0].hit(1,.9)')
  }
  assert.equal(s.run('recording'), null, limit)
  assert(s.run('units[0].synth.tail') > 10, limit)
  assert(!s.$('panel').open, limit)
  assert.equal(s.run('tracks.length'), 1)
  if (limit === 'time') assert(s.run('validTape(tracks[0])&&tracks[0].ms') > 200000)
}

// Б18. «Между ними» waits for both sounds and means no preference.
{
  const s = instrument()
  s.run('testStep(4,[0,0,0,0,1])')
  const content = s.$('content'), middle = content.find('Между ними')
  assert(middle.disabled)
  content.find('▷  А').onclick()
  assert(middle.disabled)
  content.find('▷  Б').onclick()
  assert(!middle.disabled && !content.find('Ближе А').disabled && !content.find('Ближе Б').disabled)
  middle.onclick()
  assert.deepEqual([...s.run('prefs')], [0,0,0,0,0])
}

// Б23. A music link works on load and in an open tab.
{
  const link = name => '#music=' + encodeURIComponent(JSON.stringify(
    {name,notes:[144],shape:{rich:1,pulse:1},ms:1234,events:[[0,0,0,144,.8,.9]]}))
  const s = instrument({hash:link('Первая')})
  assert.equal(s.$('panelTitle').textContent, 'Первая')
  s.$('panel').close()
  s.location.hash = link('Вторая')
  s.window.listeners.hashchange()
  assert(s.$('panel').open)
  assert.equal(s.$('panelTitle').textContent, 'Вторая')
  s.$('panel').close()
  s.location.hash = '#music=%7B'
  s.window.listeners.hashchange()
  assert(!s.$('panel').open)
  assert.equal(s.$('notice').textContent, 'Ссылка повреждена')
}

// Б25. «Вместе» borrows a single bowl and returns it unless the player chose.
{
  const notes = s => [...s.run('getNotes()')]
  const start = () => {
    const s = instrument()
    s.run("setNotes([171.5]);switchMode('together')")
    assert.equal(notes(s).length, 3)
    return s
  }
  let s = start()
  s.run("switchMode('together');switchMode('play')")
  assert.deepEqual(notes(s), [171.5])
  s = start()
  s.run("switchMode('sessions');switchMode('play')")
  assert.deepEqual(notes(s), [171.5])
  s = start()
  s.run("units[1].tune(200,false);switchMode('play')")
  assert.equal(notes(s)[1], 200)
  s = start()
  s.run('showTunings(3)')
  s.$('chords').children.find(c => c.textContent.startsWith('Горизонт')).onclick()
  s.run("switchMode('play')")
  assert.deepEqual(notes(s), [144,216,288])
  s = instrument()
  s.run("setNotes([144,216]);switchMode('together');switchMode('play')")
  assert.deepEqual(notes(s), [144,216])
}

// А1, А2. An export opens at full level and never wraps a loud sample.
{
  const s = instrument()
  s.run('unlock()')
  const gain = s.run('room.master.gain')
  assert.equal(gain.set, undefined)
  s.run('room.ctx.startRendering=()=>{};room.volume(.72)')
  assert(Math.abs(gain.set - .72 * .82 / 4) < 1e-9)

  const loud = Float32Array.of(0, .5, 1.2, -1.7, 1, -1)
  const blob = s.run('wavFile')({length:loud.length, sampleRate:32000, getChannelData:() => loud})
  const data = new DataView(blob.parts[0])
  assert.deepEqual(Array.from(loud, (_, i) => data.getInt16(44 + i * 4, true)),
    [0, 16384, 32767, -32767, 32767, -32767])
}
console.log('OK: natural decay, soft limits, pause, look-around, falling asleep, 30 Hz, interruption, links, borrowed bowl, export level')
