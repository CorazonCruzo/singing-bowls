// Run with node checks/slice1.test.cjs. One clock for the ear and the eye:
// the model of a bowl, music planned ahead, steady singing and the mallet.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const vm = require('node:vm')
const {instrument, read} = require('./instrument.cjs')
const near = (a, b, eps = 1e-6, what = '') => assert(Math.abs(a - b) <= eps, `${what} ${a} != ${b}`)

// The model of a bowl.
{
  const m = vm.runInNewContext(read('modes.js') +
    '\n;({BowlState,planHit,planSong,planRub,sampleVoice,partials,ringTime,timing})')
  const bowl = (shape = {}, f = 144, id = 0) => new m.BowlState(id, f, {count:3,...shape}, 48000)
  const hit = (b, at, force = 1, angle = .3) => b.add(m.planHit(b, at, {r:1,force,angle}))

  // A gesture lands exactly on a sample.
  const b = bowl(), v = hit(b, .1234567)
  assert.equal(v.at * 48000, Math.round(v.at * 48000))
  // In the second voice a rounding error must never put it before the sample.
  for (const t of [.1234567,.3,2.55,1799.99]) {
    const c = bowl({model:2}), at = c.snap(t), late = at * 48000 - Math.round(at * 48000)
    assert(late > 0 && late < .001 && c.snap(at) === at, 'on a sample: ' + late)
  }
  assert.deepEqual(Object.keys(v).filter(k => ['at','angle','parts','end'].includes(k)).length, 4)

  // `level` breathes with the beats of the sounding pair, `peak` does not.
  const pair = v.parts.filter(p => !p.j), beat = 1 / (pair[1].hz - pair[0].hz)
  const read1 = t => b.read(v.at + t)
  assert(read1(beat / 2).level < .62 * read1(beat).level, 'a real beat')
  let last = Infinity
  for (let t = .01; t < 8; t += .05) {
    const {peak, level} = read1(t)
    assert(peak <= last, 'the envelope only falls')
    assert(level <= 1.01)
    last = peak
  }
  // The level is the envelope of the very sound that the voice makes.
  for (const t of [.2, .9, 2.3]) {
    const low = {...v, parts:pair}
    let top = 0
    for (let dt = -.5 / pair[0].hz; dt < .5 / pair[0].hz; dt += 1e-5) top = Math.max(top, Math.abs(m.sampleVoice(low, v.at + t + dt)))
    near(read1(t).level * b.full.pair, top, .006 * b.full.pair, 'level')
  }
  // 60 dB below a full strike the bowl is silent, and not before.
  const {quietAt} = b.read(1)
  assert(b.read(quietAt).peak <= .001 && b.read(quietAt - .7).peak > .001)
  assert(quietAt <= v.end)

  // Where the wall swings: its power around the rim is ½[all+along·cos 4θ+aside·sin 4θ].
  const bearing = ({waves:[{power:[, along, aside]}]}) => Math.atan2(aside, along) / 4
  const apart = (a, b) => Math.abs(Math.atan(Math.tan(2 * (a - b)))) / 2
  for (const angle of [-2.9, -.4, .23, 1.1, 2.7]) {
    // A bowl without a pulse has one figure, its crest is under the mallet.
    const c = bowl({pulse:0}), w = hit(c, 0, 1, angle)
    for (const t of [.01, .3, 1, 2.2, 5]) {
      const seen = c.read(w.at + t), [all, along, aside] = seen.waves[0].power
      near(apart(bearing(seen), angle), 0, 1e-9, 'fixed crest')
      near(Math.hypot(along, aside) / all, 1, 1e-9, 'one figure, still nodes')
    }
    // Two halves of slightly different pitch: the sound beats, the metal hands its
    // power from one half to the other and back. The sum only fades.
    const d = bowl({pulse:1}), v = hit(d, 0, 1, angle), beat = 1 / (v.parts[1].hz - v.parts[0].hz), out = []
    let before = Infinity
    for (let t = .01; t < 3; t += .02) {
      const [all, along] = d.read(v.at + t).waves[0].power
      assert(all < before && all > 0, 'the power only fades')
      before = all; out.push([t, along / all, all])
    }
    assert(beat < 3)
    for (const [t, share] of out) near(share, Math.cos(4 * angle), .02, 'the halves keep their shares at ' + t)
  }
  // The hand goes round the rim. The pad presses, so the wall swings most a quarter
  // of a wave beside it, 45° for the four crests, and follows a moment later.
  const s = bowl()
  s.add(m.planSong(s, 0))
  for (let i = 0; i < 40; i++) s.rub(m.planRub(s, s.song, i * .09, {force:.8,speed:.5,angle:.7 + i * .1}))
  for (const t of [.9, 1.85, 3.2]) near(apart(bearing(s.read(t)), .7 + (t - .05) / .9 + Math.PI / 4), 0, .08, 'singing crest')
  assert(s.read(1.85).contact === .8)
  // The time a hand stays in one place hides nothing: its nodes are clear.
  const rest = bowl()
  rest.add(m.planSong(rest, 0))
  for (let i = 0; i < 20; i++) rest.rub(m.planRub(rest, rest.song, i * .09, {force:.8,speed:.5,angle:.7}))
  const [all, along, aside] = rest.read(1.6).waves[0].power
  near(Math.hypot(along, aside) / all, 1, .01)
  // A blow is news for a second: where, how hard and how long the mallet stayed.
  const n = bowl(), w = hit(n, .5, .7, 1.2)
  assert.equal(n.read(.49).blows.length, 0)
  const [blow] = n.read(.6).blows
  assert(blow.at === w.at && blow.force === w.force && blow.angle === 1.2 && blow.soft > 0 && Math.abs(blow.age - .1) < 1e-3)
  assert.equal(n.read(1.6).blows.length, 0)

  // Taking plans back leaves what already sounds untouched.
  const q = bowl(), now = hit(q, 0), later = hit(q, 1)
  const before = q.read(.9)
  q.cancelAfter(.5)
  assert.equal(q.voices.length, 1)
  assert.deepEqual({...q.read(.9)}, {...before, quietAt:q.quietAt})
  assert(!q.voices.includes(later) && q.voices.includes(now))
  q.damp(1)
  assert(q.read(1.5).peak === 0 && q.quietAt <= 1.2)
}

// Old tapes: 300 seeded random ones give the same calls as before
// this model existed (commit 5b55a79).
{
  const digest = files => {
    const api = vm.runInNewContext(files.map(read).join(';\n') + ';({scheduleTape,validTape})')
    let seed = 7
    const random = () => (seed = Math.imul(seed, 48271) % 2147483647 >>> 0) / 4294967296
    const pick = n => Math.floor(random() * n), hash = crypto.createHash('sha256')
    for (let k = 0; k < 300; k++) {
      const notes = Array.from({length:1 + pick(3)}, () => 60 + pick(1000)), old = !pick(4), events = []
      let ms = 0
      for (let i = 0, n = 5 + pick(120); i < n; i++) {
        ms += pick(5) ? pick(200) : 0
        events.push([ms, pick(notes.length), [0,0,1,1,1,1,2][pick(7)], pick(12) ? notes[pick(notes.length)] : 60 + pick(1000),
          random(), random(), ...old ? [] : [random() * 6 - 3, pick(3) / 2, pick(3), pick(3)]])
      }
      const tape = {notes,shape:{rich:[.22,1,1.64][pick(3)],pulse:[0,1,1.55][pick(3)]},ms:ms + 500,events}
      assert(api.validTape(tape))
      let serial = 0
      const node = kind => {
        const id = kind + serial++
        return new Proxy({id}, {
          get(o, k) {
            if (k in o || typeof k === 'symbol') return o[k]
            if (/^(gain|frequency|Q|pan|delayTime|threshold|ratio|knee|attack|release)$/.test(k)) return o[k] = node(k)
            if (k === 'value') return 0
            return (...a) => { log(id, k, a.map(x => x?.id ?? (typeof x === 'number' ? x.toFixed(7) : typeof x))); return a[0] }
          },
          set(o, k, v) { o[k] = v; log(id, k, [typeof v === 'number' ? v.toFixed(7) : typeof v]); return true }
        })
      }
      const log = (...a) => hash.update(JSON.stringify(a))
      const ctx = new Proxy({currentTime:0,sampleRate:32000,destination:{id:'out'},
        createBuffer:(c, n) => ({getChannelData:() => new Float32Array(n)})},
        {get:(o, k) => k in o ? o[k] : typeof k === 'string' && k.startsWith('create') ? () => node(k.slice(6)) : undefined})
      api.scheduleTape(ctx, tape, .72)
    }
    return hash.digest('hex').slice(0, 16)
  }
  assert.equal(digest(['modes.js','sound.js','tape.js']), '840da3569871415f')
}

// Every strike and rub that reached the audio device, and every contact seen
// on the screen. The same dice for every run.
function watched(options) {
  const s = instrument(options)
  // The scene controls need a real page. Only the values matter here.
  s.run(`function space(place){settings.place=place}
    function chooseTool(tool){settings.tool=tool}
    function setLevel(amount){settings.amount=amount}
    function recallSpace(o){Object.assign(settings,o)}
    Math.random=dice(5)
    const heardLog=[],rubLog=[],seenLog=[]
    {
      const {hit,rub,cancel}=Bronze.prototype
      Bronze.prototype.hit=function(...a){const v=hit.apply(this,a);heardLog.push(v);v.f=this.f;return v}
      Bronze.prototype.rub=function(...a){const p=rub.apply(this,a);rubLog.push({id:this.state.id,at:p.at});return p}
      Bronze.prototype.cancel=function(v,...a){v.gone=true;return cancel.call(this,v,...a)}
      const {knock}=Unit.prototype
      Unit.prototype.knock=function(...a){
        seenLog.push({t:performance.now(),voice:a[2],touching:this.pose.touching,lift:this.pose.lift})
        return knock.apply(this,a)
      }
    }`)
  s.strikes = () => Array.from(s.run('heardLog')).filter(v => !v.gone)
  s.score = () => [...s.strikes()].map(v => [+v.at.toFixed(4), +v.f.toFixed(2), +v.force.toFixed(3)].join(' '))
  s.time = () => s.run('soundTime()')
  // Run for a while with the main thread blocked again and again.
  s.stutter = (ms, block, every = 900) => {
    for (let left = ms; left > 0; left -= every) {
      s.move(Math.min(left, block))
      s.advance(Math.max(0, Math.min(left, every) - block))
    }
  }
  return s
}
const tape = {name:'Проба',notes:[144,216,288],shape:{rich:1,pulse:1},ms:9000,events:[
  [0,0,0,144,1,.8,.3,.4,0,0],[700,1,0,216,.9,.5,1.2,.4,0,0],
  ...Array.from({length:30}, (_, i) => [1500 + i * 70,2,1,288,.7,.5,+(i * .1 - 1).toFixed(3),.4,1,1]),
  [3900,2,2,288,0,0,0,.4,1,1],[4200,0,0,144,.8,.9,-.4,.9,2,2]]}
const sources = {
  practice:s => s.run('startPiece(0)'),
  tape:s => s.run(`startPlayback(${JSON.stringify(tape)})`),
  together:s => {
    s.run("switchMode('together');units[0].hit(.6,.8)")
    s.advance(700)
    s.run('units[2].hit(.6,.7)')
  }
}

// A main thread blocked for 250 ms moves no note and the eye follows the ear.
for (const [name, start] of Object.entries(sources)) {
  const smooth = watched(), rough = watched()
  for (const s of [smooth, rough]) start(s)
  smooth.advance(27000)
  rough.stutter(27000, 250)
  assert(smooth.strikes().length > 2, name)
  assert.deepEqual(rough.score(), smooth.score(), name)
  assert.deepEqual([...rough.run('rubLog.map(r=>r.at)')], [...smooth.run('rubLog.map(r=>r.at)')], name)
  for (const v of smooth.strikes()) {
    const seen = smooth.run('seenLog').find(e => e.voice === v)
    const due = smooth.run('room').clock.perfAt(v.at)
    if (due > smooth.now - 20) continue
    assert(seen, name)
    assert(Math.abs(seen.t - due) < 17, `${name}: contact ${seen.t - due} ms after the sound`)
    // Strikes from the keyboard sound at once. The mallet catches up.
    if (name === 'together' && smooth.strikes().indexOf(v) < 2) continue
    assert(seen.touching && seen.lift > .93, name + ': the mallet is on the rim')
  }
  if (name === 'practice') {
    assert(smooth.run('practice.tape.events.length') > 5)
    near(smooth.run('practice.tape.events[0][0]'), 0, 1)
  }
}

// The mallet sets off 400 to 600 ms before a planned contact.
for (const [name, start] of Object.entries(sources)) {
  const s = watched()
  start(s)
  for (let i = 0, was = [], n = s.run('seenLog.length'); i < 1200; i++) {
    s.advance(8)
    const lift = [...s.run('units.map(u=>u.pose.lift)')]
    lift.forEach((l, k) => { if (l > .02 && !(was[k]?.lift > .02)) was[k] = {since:s.now}; was[k] = {...was[k],lift:l} })
    for (const e of s.run('seenLog').slice(n)) {
      n++
      const k = s.run('units').findIndex(u => u.synth?.state.voices.includes(e.voice))
      const ahead = e.t - was[k].since
      assert(ahead > 400, `${name}: raised only ${ahead} ms ahead`)
      if (n === 1 && name !== 'together') assert(ahead < 640, name)
    }
  }
}

// Steady singing is booked without gaps through blocks and hidden tabs.
for (const hidden of [false, true]) {
  const s = watched()
  s.run('setNotes([144,216,288]);unlock();units.forEach(u=>u.lock.onclick())')
  s.advance(2000)
  if (hidden) {
    s.run('document').hidden = true
    s.fire('visibilitychange')
    for (let i = 0; i < 4; i++) { s.move(60000); s.advance(1) }
  } else s.stutter(20000, 250, 600)
  const now = s.time()
  for (const id of [0,1,2]) {
    const rubs = [...s.run(`rubLog.filter(r=>r.id===${id}).map(r=>r.at)`)]
    assert(rubs.at(-1) > now && now - rubs[0] > 21, 'singing goes on')
    rubs.slice(1).forEach((at, i) => assert(at - rubs[i] <= .115, `a gap of ${at - rubs[i]} s`))
    if (hidden) assert(rubs.at(-1) <= now + 75.1 && rubs.at(-1) > now + 74)
  }
  s.run('document').hidden = false
  // Switched off, it stops at once and rings on.
  const level = s.run('units[0].synth.state.read(soundTime()).peak')
  s.run('units[0].lock.onclick()')
  assert(s.run('units[0].synth.state.song.touches.at(-1).at') <= s.time())
  s.advance(150)
  const rest = s.run('units[0].synth.state.read(soundTime()).peak')
  assert(rest > .8 * level && rest < 1.05 * level, 'no jump')
}

// A freeze longer than the booked sound puts the music off. It neither skips
// notes nor plays them in one heap.
for (const name of ['practice','tape']) {
  const smooth = watched(), frozen = watched()
  for (const s of [smooth, frozen]) { sources[name](s); s.advance(1000) }
  smooth.advance(30000)
  frozen.move(5000)
  frozen.advance(30000)
  const a = smooth.strikes(), b = frozen.strikes()
  const n = Math.min(a.length, b.length)
  assert(n > 2)
  for (let i = 1; i < n; i++) {
    assert.equal(b[i].f, a[i].f)
    assert(b[i].at - b[i-1].at > a[i].at - a[i-1].at - .001, name + ': the interval may only grow')
  }
}

// Wherever a pause falls, no note is lost or played twice.
for (let when = 2000; when < 6000; when += 170) {
  const smooth = watched(), paused = watched()
  for (const s of [smooth, paused]) { s.run('startPiece(0)'); s.advance(when) }
  paused.run('pausePiece()')
  paused.advance(3000)
  paused.run('pausePiece()')
  for (const s of [smooth, paused]) s.advance(12000)
  const notes = s => s.strikes().map(v => v.f + ' ' + v.force)
  const a = notes(smooth), b = notes(paused), n = Math.min(a.length, b.length)
  assert(n > 4)
  assert.deepEqual(b.slice(0, n), a.slice(0, n), 'paused at ' + when)
}
// A pause and a phone call keep the place in the music.
{
  const smooth = watched(), broken = watched()
  for (const s of [smooth, broken]) { s.run('startPiece(6)'); s.advance(9300) }
  broken.run('pausePiece()')
  const at = broken.time()
  broken.advance(80)
  assert(broken.strikes().every(v => v.at <= at || v.fade <= v.at), 'a pause takes back what was booked')
  assert(!broken.run('plan.length') && broken.run('units.every(u=>!u.pose.awaited)'))
  broken.advance(12000)
  assert.equal(broken.strikes().filter(v => v.at > at).length, 0)
  broken.run('pausePiece()')
  smooth.advance(40000)
  broken.advance(20000)
  const [c] = broken.contexts
  c.become('interrupted')
  broken.advance(7000)
  c.become('running')
  broken.advance(20000)
  const a = smooth.strikes(), b = broken.strikes(), last = a.filter(v => v.at <= at).length
  assert.deepEqual(b.slice(0, a.length).map(v => v.f + ' ' + v.force), a.slice(0, b.length).map(v => v.f + ' ' + v.force))
  const shift = b[last].at - a[last].at
  assert(shift > 12 && shift < 12.7, 'shift ' + shift)
  for (let i = last; i < Math.min(a.length, b.length); i++) near(b[i].at - a[i].at, shift, 1e-3, 'after the break')
}

// A hidden tab gets over a minute of music at once, but not without measure.
for (const name of ['practice','tape']) {
  const s = watched()
  if (name === 'tape') {
    const dense = {...tape,ms:120000,events:Array.from({length:300}, (_, i) => [i * 380,i % 3,0,144 + 72 * (i % 3),.8,.6,.1,.4,0,0])}
    s.run(`startPlayback(${JSON.stringify(dense)})`)
  } else s.run('startPiece(0)')
  s.advance(3000)
  s.run('document').hidden = true
  s.fire('visibilitychange')
  const now = s.time(), booked = s.strikes().filter(v => v.at > now)
  assert(booked.length <= 32 && booked.at(-1).at <= now + 75, name + ' ' + booked.length)
  if (name === 'practice') assert(booked.at(-1).at > now + 60)
  else assert.equal(booked.length, 32)
  const nodes = s.contexts[0].tones.filter(n => n.begin > now).length
  assert(nodes <= 320, 'oscillators ' + nodes)
}
{
  const smooth = watched(), hidden = watched()
  for (const s of [smooth, hidden]) { s.run('startPiece(0)'); s.advance(3000) }
  hidden.run('document').hidden = true
  hidden.fire('visibilitychange')
  // Timers of a background tab may sleep for a whole minute.
  hidden.move(60000)
  hidden.advance(1)
  hidden.run('document').hidden = false
  hidden.fire('visibilitychange')
  hidden.advance(9999)
  smooth.advance(70000)
  const early = s => s.score().filter(x => parseFloat(x) < 72)
  assert.deepEqual(early(hidden), early(smooth))
}

// «Вместе». The reply is ready 600 ms ahead. A player who joins in takes back
// every note to come, and the raised mallet goes down without a sound.
for (const wait of [1650, 1850, 1995, 2300]) {
  const s = watched()
  sources.together(s)
  s.advance(wait)
  assert(s.run('answer'), 'the reply is planned')
  assert(s.run('units.some(u=>u.pose.awaited||u.pose.lift>0)'), 'a mallet is up')
  const seen = s.run('seenLog.length'), now = s.time()
  const {x, y, r} = {x:300,y:300,r:100}
  s.run(`for(const u of units)u.geom={x:${x},y:${y},r:${r},view:headCamera(600,600,300,300,100,.35,.35,0).bowl([0,0,1]).view}
    units[1].down({clientX:${x + r},clientY:${y},pointerType:'mouse',buttons:1,timeStamp:performance.now()})`)
  assert.equal(s.run('answer'), null)
  assert.equal(s.run('plan.length'), 0)
  assert.deepEqual(s.strikes().filter(v => v.at > now), [], 'nothing is left to sound')
  for (const tone of s.contexts[0].tones) assert(!(tone.begin > now) || tone.end <= tone.begin, 'an oscillator is still waiting')
  const begun = s.run('seenLog.length')
  assert(begun - seen <= 1)
  s.advance(900)
  assert.equal(s.run('seenLog.length'), begun, 'no late contact')
  if (wait < 2000) assert(s.run('[units[0],units[2]].every(u=>u.pose.lift<.05)'), 'the mallets are down again')
  // It was only a touch. The bowls answer after the same pause as before.
  s.run('units[1].up(true)')
  s.advance(1500)
  assert(s.run('answer'))
  // A strike begins a new phrase instead.
  s.run('units[1].hit(.6,.7)')
  assert(!s.run('answer') && s.run('phrase.length') === 1)
}

// A cancelled strike is not on the tape and makes no sound. A real one is
// written down at the time of its contact.
{
  const s = watched()
  s.$('record').onclick()
  s.advance(500)
  s.run('units[0].steer(.3,performance.now());units[0].prepareHit(1,.8,performance.now());units[0].up(true)')
  s.advance(300)
  assert.equal(s.run('recording.events.length'), 0)
  assert.equal(s.strikes().length, 0)
  assert(s.contexts[0].tones.every(n => n.end <= n.begin))
  s.run('units[0].steer(.3,performance.now());units[0].prepareHit(1,.8,performance.now())')
  const due = s.run('room.clock.audioAt(units[0].pose.swing.end)')
  assert(due > s.time() + .015, 'the pad is still on its way')
  s.move(250)
  s.advance(100)
  const [v] = s.strikes(), [[ms]] = s.run('recording.events')
  near(ms / 1000, v.at - s.run('recording.start'), .001, 'on the tape')
  near(v.at, due, 1e-4, 'the sound is due when the pad lands, however late the frame is')
}

// Overlapping preparations steer just one hand towards the nearest note.
{
  const s = watched()
  s.run('startPiece(0)')
  const visited = new Set()
  for (let i = 0; i < 1800; i++) {
    s.advance(16)
    const [owner, due, soonest] = s.run(`(()=>{
      const t=performance.now(),u=leadingHand(units,t)
      return [u.i,u.pose.due,Math.min(...units.map(v=>v.pose.due).filter(d=>d>=t))]
    })()`)
    if (Number.isFinite(soonest)) {
      assert.equal(due, soonest)
      visited.add(owner)
    }
  }
  assert(visited.size >= 2)
  s.run('pausePiece()')
  s.advance(3000)
  assert(s.run('units.every(u=>!u.pose.moving)&&leadingHand(units,performance.now())===units.at(-1)'))
}

// The system learns what is playing, where it cares to know.
{
  const actions = {}, navigator = {audioSession:{type:'auto'},
    mediaSession:{setActionHandler(name, fn) { if (name === 'stop') throw TypeError('unknown'); actions[name] = fn }}}
  const s = watched({navigator})
  s.window.MediaMetadata = class { constructor(o) { Object.assign(this, o) } }
  s.run('globalThis.MediaMetadata=window.MediaMetadata;startPiece(0)')
  const {mediaSession, audioSession} = navigator
  assert.equal(mediaSession.metadata.title, 'Exhale')
  assert.equal(mediaSession.metadata.artist, 'Singing Bowls')
  s.run("setLanguage('ru')")
  assert.equal(mediaSession.metadata.title, 'Выдох')
  assert.equal(mediaSession.metadata.artist, 'Поющие чаши')
  assert.equal(mediaSession.playbackState + audioSession.type, 'playingplayback')
  s.advance(3000)
  actions.pause()
  assert(s.run('practice.paused') && mediaSession.playbackState === 'paused')
  actions.play()
  assert(!s.run('practice.paused') && mediaSession.playbackState === 'playing')
  s.run("switchMode('play')")
  assert.equal(mediaSession.playbackState + audioSession.type, 'noneauto')
  assert.equal(mediaSession.metadata, null)
}
console.log('OK: bowl model, old tapes, blocked thread, contact and sound, steady singing, freeze, pause, hidden tab, joining in, cancelled strike, one ensemble mallet, system controls')
