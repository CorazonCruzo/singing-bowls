// Slice 4: links, sound in blocks, the shelf, the archive, the card, the style.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const {instrument, read} = require('./instrument.cjs')
const plain = x => JSON.parse(JSON.stringify(x))

// The tape and the shelf alone, with the streams of a real platform.
function bare(extra = {}, files = ['i18n.js', 'modes.js', 'sound.js', 'tape.js', 'store.js']) {
  const context = vm.createContext({Blob, Response, TextEncoder, TextDecoder, btoa, atob, setTimeout, clearTimeout, Event, ...extra})
  vm.runInContext(files.map(read).join('\n;'), context)
  return code => vm.runInContext(code, context)
}
const streams = {CompressionStream, DecompressionStream}
const voice = {notes: [144, 216, 288], shape: {rich: 1, pulse: 1}}

;(async () => {
  // Links.
  {
    const m = bare(streams), {writeLink, readLink, tapeProblem} = m('({writeLink,readLink,tapeProblem})')
    const s = instrument()
    s.run('startPiece(0,false,180)')
    s.advance(180000)
    const own = s.run('practice.tape')
    const practice = {name: 'Выдох', ...voice, ms: 190000, events: plain(own.events), model: 2}
    const song = {name: 'Пение ∞ «Ё»', ...voice, ms: 60000, model: 2, events: Array.from({length: 800}, (_, i) =>
      [i * 70, 0, 1, 144, +(.6 + .1 * Math.sin(i)).toFixed(3), +(.5 + .1 * Math.cos(i)).toFixed(3), +Math.atan2(Math.sin(i * .11), Math.cos(i * .11)).toFixed(4), .76, 0, 0])}
    const palm = {...practice, events: [[0, 1, 0, 216, .8, .55, -3.14, .76, 0, 0], [900, 1, 3, 216, .9, .8, 0, .76, 0, 0]]}
    const old = {name: 'Старая', notes: [144], shape: {rich: 1, pulse: 1}, ms: 20000, events: Array.from({length: 20}, (_, i) => [i * 900, 0, 0, 144, .8, .55])}
    const fine = {...old, events: [[0, 0, 0, 144.123456789, 1 / 3, .55]]}
    for (const [tape, shorter] of [[practice, 10], [song, 7], [palm, 1.5], [old, 4], [fine, 1]]) {
      assert.equal(tapeProblem(tape), '')
      const link = await writeLink(tape), json = encodeURIComponent(JSON.stringify(tape))
      assert.match(link, /^z1\.[\w-]+$/, 'nothing in a link has to be escaped')
      assert(json.length > shorter * link.length, `${tape.name}: ${json.length} → ${link.length}`)
      assert.deepEqual(plain(await readLink(link)), tape, tape.name)
    }
    // A link that lost its end or a letter must not play something else.
    const link = await writeLink(practice)
    await assert.rejects(readLink(link.slice(0, -40)))
    await assert.rejects(readLink('z1.' + btoa('not a stream')))
    // Without the streams the link is the same JSON as before.
    const simple = await bare()('writeLink')(old)
    assert.deepEqual(JSON.parse(decodeURIComponent(simple)), old)
    // Both kinds of old links open. A new one needs a new browser, and says so.
    for (const tape of [old, {...old, model: 2, events: [[0, 0, 0, 144, .8, .55, .3, .76, 0, 0]]}]) {
      const page = instrument({hash: '#music=' + encodeURIComponent(JSON.stringify(tape))})
      assert.equal(page.$('panelTitle').textContent, tape.name)
      assert(page.$('content').find('Listen'))
    }
    assert.match(instrument({hash: '#music=' + link}).$('notice').textContent, /newer browser/)
  }

  // The numbers of a WAV.
  {
    const {wavHead, pcm} = bare()('({wavHead,pcm})'), head = new DataView(wavHead(960000, 32000))
    const word = at => String.fromCharCode(...[0, 1, 2, 3].map(i => head.getUint8(at + i)))
    assert.deepEqual([0, 8, 12, 36].map(word), ['RIFF', 'WAVE', 'fmt ', 'data'])
    assert.deepEqual([4, 16, 24, 28, 40].map(at => head.getUint32(at, true)), [36 + 3840000, 16, 32000, 128000, 3840000])
    assert.deepEqual([20, 22, 32, 34].map(at => head.getUint16(at, true)), [1, 2, 4, 16])
    assert.deepEqual([...pcm([[1.7, 0, .5], [-1.7, 0, -.5]], 2)], [32767, -32767, 0, 0], 'clamped, left and right in turn, no more than asked')
  }

  // Half an hour in pieces: what a piece asks of the device does not grow.
  {
    const asked = []
    let open = 0
    class OfflineAudioContext {
      constructor(channels, length, rate) { asked.push(this); Object.assign(this, {length, rate, nodes: 0, turns: 0, destination: {}}) }
      createPeriodicWave() { return {} }
      async startRendering() {
        assert.equal(++open, 1, 'one piece at a time')
        await null
        open--
        return {getChannelData: () => new Float32Array(this.length)}
      }
    }
    for (const kind of ['Gain', 'DynamicsCompressor', 'WaveShaper', 'Delay', 'StereoPanner', 'BiquadFilter', 'Convolver', 'BufferSource', 'Oscillator', 'ConstantSource'])
      OfflineAudioContext.prototype['create' + kind] = function() {
        this.nodes++
        const param = () => new Proxy({}, {get: () => () => { this.turns++ }, set: () => true})
        return {connect: to => to, start() {}, stop() {}, setPeriodicWave() {},
          ...Object.fromEntries(['gain', 'frequency', 'Q', 'pan', 'delayTime', 'threshold', 'ratio', 'knee', 'attack', 'release', 'offset'].map(k => [k, param()]))}
      }
    class AudioBuffer {
      constructor({length, numberOfChannels}) { this.ears = Array.from({length: numberOfChannels}, () => new Float32Array(length)) }
      getChannelData(i) { return this.ears[i] }
    }
    const m = bare({OfflineAudioContext, AudioBuffer}), {renderBlocks, wavFile, studioTime} = m('({renderBlocks,wavFile,studioTime})')
    const {rate, block, warm, lead, seam} = studioTime
    assert.equal(block * rate % 128, 0, 'a piece starts where the device starts a quantum')
    for (const model of [1, 2]) {
      asked.length = 0
      const events = []
      for (let t = 0; t < 1790000; t += 1700) events.push([t, t / 1700 % 3, 0, voice.notes[t / 1700 % 3], .8, .55, .3, .76, 0, 0])
      const tape = {...voice, name: 'Полчаса', ms: 1800000, events, ...model === 2 ? {model} : {}}
      let at = 0
      for await (const piece of renderBlocks(tape)) {
        assert.equal(piece.at, at, 'no gaps')
        at += piece.count
        assert(piece.sound.every(ear => ear.length >= piece.count))
      }
      assert.equal(at, 1800 * rate)
      assert.equal(asked.length, 1800 / block)
      assert(asked.every(c => c.length <= (warm + lead + block + seam) * rate))
      const most = (from, to, key) => Math.max(...asked.slice(from, to).map(c => c[key]))
      for (const key of ['nodes', 'turns']) assert(most(-10, undefined, key) < 1.3 * most(1, 11, key), `${key} grow: ${most(1, 11, key)} → ${most(-10, undefined, key)}`)
    }
    const told = [], short = {...voice, name: 'x', ms: 61000, events: [[0, 0, 0, 144, .8, .55]]}
    const wav = await wavFile(short, part => told.push(part))
    assert.equal(wav.size, 44 + 61 * rate * 4)
    assert.equal(wav.type, 'audio/wav')
    assert(told.length === 3 && told.at(-1) === 1, 'progress: ' + told)
    await assert.rejects(wavFile({...short, model: 7}), /newer version/)
  }

  // Without IndexedDB. The old list is read in its order and stays readable.
  const tone = {name: 'Удар', ...voice, ms: 900, events: [[0, 0, 0, 144, .8, .55]]}
  const old = [{...tone, name: 'Новая'}, {name: 'Чаши', notes: [144], locked: [true], space: {place: 1}}, {...tone, name: 'Давняя'}, {...tone, name: 'Давняя'}]
  const names = list => plain(list).map(t => t.name)
  {
    const storage = {'bowls2.tracks': JSON.stringify(old)}
    const a = instrument({storage}), b = instrument({storage})
    assert.deepEqual(names(a.run('tracks')), ['Новая', 'Чаши', 'Давняя', 'Давняя'])
    assert.equal(storage['bowls2.tracks'], JSON.stringify(old), 'looking changes nothing')
    assert.deepEqual(plain(a.run('tracks.map(t=>t.id)')), plain(b.run('tracks.map(t=>t.id)')), 'every tab gives the same names')
    assert.equal(new Set(plain(a.run('tracks.map(t=>t.id)'))).size, 4, 'twins are two rows')

    // Two tabs, neither has seen the work of the other.
    assert.equal(await a.run(`store.save(${JSON.stringify({...tone, name: 'Из первой'})})`), true)
    assert.equal(await b.run(`store.save(${JSON.stringify({...tone, name: 'Из второй'})})`), true)
    const kept = () => names(JSON.parse(storage['bowls2.tracks'])).sort()
    assert.deepEqual(kept(), ['Давняя', 'Давняя', 'Из второй', 'Из первой', 'Новая', 'Чаши'])
    await b.run('store.rename(tracks.find(t=>t.name==="Новая"),"Переименована")')
    await a.run('store.remove(tracks.find(t=>t.name==="Чаши"))')
    await b.run('store.rename(tracks.find(t=>t.name==="Чаши"),"Снова")')
    assert.deepEqual(kept(), ['Давняя', 'Давняя', 'Из второй', 'Из первой', 'Переименована'])
    a.window.listeners.storage({key: 'bowls2.tracks'})
    await a.run('store.refresh()')
    assert.deepEqual(names(a.run('tracks')).sort(), kept(), 'the news of the other tab')
    const added = plain(instrument({storage}).run('tracks'))
    assert.deepEqual(added.slice(0, 2).map(t => t.name).sort(), ['Из второй', 'Из первой'], 'the newest first')
    // The music itself is untouched.
    for (const t of added.filter(t => t.name === 'Давняя')) assert.deepEqual((({id, added, ...rest}) => rest)(t), old[2])
  }

  // Nowhere to keep it: it stays in the tab, and the player hears about it.
  {
    const refuse = {getItem: () => null, setItem() { throw Error('QuotaExceededError') }}
    for (const localStorage of [refuse, undefined]) {
      const store = bare({localStorage, tone})('new Store(()=>{})')
      assert.equal(await store.save(tone), false)
      assert.deepEqual(names(store.list), ['Удар'])
    }
    // IndexedDB that fails or is forbidden gives way to localStorage.
    const disk = {}
    const localStorage = {getItem: k => disk[k] ?? null, setItem(k, v) { disk[k] = v }}
    const broken = {open() { const r = {error: Error('no')}; setTimeout(() => r.onerror()); return r }}
    const forbidden = {open() { throw Error('SecurityError') }}
    for (const indexedDB of [broken, forbidden]) {
      const store = bare({localStorage, indexedDB})('new Store(()=>{})')
      // Saved before the shelf has opened.
      assert.equal(await store.save(tone), true)
    }
    assert.equal(JSON.parse(disk['bowls2.tracks']).length, 2)
  }

  // The archive.
  {
    const {writeArchive, readArchive} = bare({navigator:{language:'ru'}})('({writeArchive,readArchive})')
    const storage = {'bowls2.tracks': JSON.stringify(old.slice(0, 3)), 'bowls2.ear': '[1,0,-1,1,0]',
      'bowls2.ratings': JSON.stringify({0: {attempts: 5, success: 4, liked: 2}})}
    const a = instrument({storage}), file = a.run('writeArchive({tracks,ear:prefs,ratings})')
    const {format, version, tracks, ear, ratings} = JSON.parse(file)
    assert.deepEqual([format, version, tracks.length, ear], ['singing-bowls.archive', 1, 3, [1, 0, -1, 1, 0]])
    assert.equal(ratings[0].attempts, 5)

    // Into an empty browser, then once more.
    const store = {}, b = instrument({storage: store, search:'?lang=ru'})
    const bring = text => { b.run(`globalThis.file=${JSON.stringify(text)}`); return b.run('bringArchive(file)') }
    assert.match(await bring(file), /^Добавлено: 3\. Восстановлен «Подбор на слух»\. Восстановлены оценки практик$/)
    assert.deepEqual(names(b.run('tracks')), ['Новая', 'Чаши', 'Давняя'], 'in the same order')
    assert.deepEqual(JSON.parse(store['bowls2.ear']), ear)
    assert.equal(await bring(file), 'Новых записей нет. Уже были здесь: 3')
    assert.equal(JSON.parse(store['bowls2.tracks']).length, 3)
    // The same music saved elsewhere under another name and number.
    const twin = JSON.parse(file)
    twin.tracks = [{...twin.tracks[0], id: 'other', name: 'Двойник'}, {...tone, name: 'Без номера', ms: 950},
      {...tone, ms: -5}, {...tone, model: 9}, null]
    assert.equal(await bring(JSON.stringify(twin)), 'Добавлено: 1. Уже были здесь: 1. Повреждены: 2. Из более новой версии: 1')

    // What the player has chosen here is not replaced, the longer count stays.
    const here = {tracks: [], ear: [0, 1, 0, 0, 0], ratings: {0: {attempts: 9, liked: 1}, 3: {attempts: 1, liked: 0}}}
    const joined = plain(readArchive(JSON.stringify({...JSON.parse(file), ratings: {0: {attempts: 5}, 3: {attempts: 2, liked: 1, evil: 1}, x: {attempts: 3}}}), here))
    assert.deepEqual(joined.ear, here.ear)
    assert.deepEqual(joined.ratings, {0: {attempts: 9, liked: 1}, 3: {attempts: 2, liked: 1}})
    for (const [text, words] of [['{', /не архив/], ['[]', /не архив/], ['null', /не архив/], [JSON.stringify(tone), /не архив/],
      [JSON.stringify({format, version: 2, tracks: []}), /более новой версии/]]) assert.match(readArchive(text, here).problem, words)
    assert.equal(JSON.parse(writeArchive({tracks: [], ear, ratings: {}})).tracks.length, 0)
  }

  // The card shows the sound: louder is brighter, the crests follow the angle,
  // without beats the rings are round.
  {
    const {drawBowls} = bare()('({drawBowls})')
    const draw = (bowls, drift = .02) => {
      const rings = [], looks = []
      let ring
      const g = new Proxy({}, {get: (_, k) => k === 'beginPath' ? () => { ring = [] } : k === 'lineTo' ? (x, y) => ring.push(Math.hypot(x, y)) :
        k === 'stroke' ? () => rings.push(ring) : k === 'createRadialGradient' ? () => ({addColorStop: (_, c) => looks.push(c)}) : () => {},
      set: (_, k, v) => { if (k === 'strokeStyle') looks.push(v); return true }})
      drawBowls(g, 300 * bowls.length, 300, bowls, drift)
      return {rings, looks: looks.join()}
    }
    const swing = ring => Math.max(...ring) - Math.min(...ring)
    const power = angle => [.64, .64 * Math.cos(4 * angle), .64 * Math.sin(4 * angle)]
    const still = draw([{}]), loud = draw([{level: .8, power: power(.4)}]), turned = draw([{level: .8, power: power(1.1)}]), round = draw([{level: .8, power: [.64, 0, 0]}])
    assert.equal(still.rings.length, 9)
    assert(still.rings.every(r => swing(r) < 1e-9), 'silence is flat')
    assert(loud.rings.some(r => swing(r) > 2) && round.rings.every(r => swing(r) < 1e-9))
    assert.notEqual(loud.looks, still.looks)
    assert.notDeepEqual(loud.rings[8], turned.rings[8])
    assert.equal(draw([{}, {}, {}]).rings.length, 27)
  }

  // One property of one thing is set in one place. Only what is exactly the
  // same selector under the same condition counts.
  {
    const seen = new Map(), twice = [], small = []
    for (const name of ['style.css', 'studio.css']) {
      const css = read(name).replace(/\/\*[\s\S]*?\*\//g, '')
      let media = '', rule
      for (const [, open, body, close] of css.matchAll(/([^{}]+)\{(?:([^{}]*)\})?|(\})/g)) {
        if (close) { media = ''; continue }
        if (body === undefined) { media = open.trim(); continue }
        rule = {}
        for (const selector of open.trim().split(/,(?![^(]*\))/)) for (const line of body.split(/;(?![^(]*\))/)) {
          const [property, value] = line.trim().split(':')
          if (!property) continue
          const key = [media, selector.trim(), property].join(' | ')
          if (seen.has(key) && seen.get(key) !== rule) twice.push(key)
          seen.set(key, rule)
          const size = /^(?:font-size|font)$/.test(property) && /(?:^|\s)([\d.]+)px/.exec(value)
          if (size && +size[1] > 0 && +size[1] < 12) small.push(key)
        }
      }
    }
    assert(seen.size > 500)
    assert.deepEqual(twice, [])
    assert.deepEqual(small, [], 'nothing smaller than 12 px')
  }
  // The font is small, free and inside both pages that are one file.
  {
    const at = name => path.join(__dirname, '..', name), font = fs.readFileSync(at('vendor/noto-serif.woff2'))
    assert(font.length < 40000 && font.subarray(0, 4).toString() === 'wOF2')
    assert.match(read('vendor/noto-serif.LICENSE'), /SIL OPEN FONT LICENSE Version 1\.1/)
    for (const page of ['dist/singing-bowls.html', 'dist/echo.html']) assert(read(page).includes('data:font/woff2;base64,' + font.toString('base64')), page)
  }
  console.log('OK: links, WAV, half an hour in pieces, two tabs, full disk, archive, card, one style')
})().catch(e => { console.error(e); process.exit(1) })
