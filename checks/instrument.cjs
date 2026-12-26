// The whole instrument on a virtual clock, with a minimal page and an audio
// device that keeps the time and a list of what it was asked to play.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8')
const files = ['vendor/geometry.js','water.js','scene.js','terrace.js','gesture.js','mallet.js','modes.js','sound.js',
  'i18n.js','ahead.js','bowl.js','pointer.js','scores.js','tape.js','store.js','studio.js']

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
  get firstChild() {
    const el = this
    return {set data(s) { el.text=String(s) }}
  }
  get firstElementChild() { return this.querySelector('first') }
  get lastChild() { return this.querySelector('last') }
  querySelector(name) { return this.parts[name] ??= new Element(this.page) }
  querySelectorAll(selector) {
    if (selector === '*') return this.children.flatMap(c => [c, ...c.querySelectorAll('*')])
    return []
  }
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

function instrument({storage = {}, hash = '', search = '', protocol = 'http:', navigator = {}, reduced = false} = {}) {
  let now = 1000, serial = 0
  const jobs = new Map()
  const later = (fn, ms = 0) => { jobs.set(++serial, {at:now + Math.max(1,ms), fn}); return serial }
  const elements = {}
  const document = new Element()
  Object.assign(document, {hidden:false, fullscreenEnabled:true, body:new Element(),
    getElementById:id => elements[id] ??= new Element(),
    createElement:() => new Element()})
  const any = document.querySelector.bind(document)
  document.querySelector = name => name.startsWith('dialog[open]') ?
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
    constructor() {
      Object.assign(this, {state:'running',sampleRate:48000,resumed:0,on:[],tones:[],played:0,since:now})
      contexts.push(this)
    }
    // Time stands still while the device is taken away.
    get currentTime() { return this.played + (this.state === 'running' ? (now - this.since) / 1000 : 0) }
    addEventListener(type, fn) { this.on.push(fn) }
    become(state) {
      this.played = this.currentTime
      this.since = now
      this.state = state
      for (const fn of this.on) fn()
    }
    resume() { this.resumed++; return this.refuse ? Promise.reject(Error('gesture')) : Promise.resolve() }
    createBuffer(channels, length) { return {getChannelData:() => new Float32Array(length)} }
  }
  for (const kind of ['Gain','DynamicsCompressor','WaveShaper','Delay','StereoPanner','BiquadFilter','Convolver','BufferSource','Oscillator']) {
    AudioContext.prototype['create' + kind] = function() {
      const node = {
        connect:next => next, disconnect() {}, addEventListener() {},
        start(t) { this.begin = t }, stop(t) { this.end = t }, setPeriodicWave() {},
        gain:param(), frequency:param(), Q:param(), pan:param(), delayTime:param(),
        threshold:param(), ratio:param(), knee:param(), attack:param(), release:param()
      }
      if (kind === 'Oscillator') this.tones.push(node)
      return node
    }
  }
  AudioContext.prototype.createPeriodicWave = () => ({})
  const window = {AudioContext, listeners:{}, addEventListener(type, fn) { this.listeners[type] = fn }}
  const location = {hash, search, protocol, href:protocol+'//localhost/'+search+hash}
  const context = vm.createContext({
    document, window, location, URL, URLSearchParams, console, AudioContext, performance:{now:() => now}, navigator,
    matchMedia:() => ({matches:reduced, addEventListener() {}}),
    localStorage:{getItem:k => storage[k] ?? null, setItem(k, v) { storage[k] = v }},
    setTimeout:later, clearTimeout:id => jobs.delete(id), clearInterval:id => jobs.delete(id),
    setInterval:(fn, ms) => later(fn, ms), requestAnimationFrame:fn => later(() => fn(now), 16),
    Blob:class { constructor(parts) { this.parts = parts } }
  })
  for (const name of files) vm.runInContext(read(name), context, {filename:name})
  const run = code => vm.runInContext(code, context)
  run('languageListeners.push(translateBowls,translateStudio)')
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
module.exports = {instrument,read}
