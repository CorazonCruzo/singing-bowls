// Run with node checks/slice0.test.cjs. The whole instrument on a virtual
// clock, see instrument.cjs.
'use strict'
const assert = require('node:assert/strict')
const {instrument} = require('./instrument.cjs')
const space = {code:'Space', key:' '}
// Seconds until the first bowl falls silent.
const left = s => s.run('units[0].synth.state.quietAt-room.ctx.currentTime')

// The audio deadline falls between frames. At contact the kick has just
// started, so it cannot already have carried the pad away from the wall.
{
  const s=instrument()
  const due=s.run(`unlock()
    const entry={at:room.ctx.currentTime+.259,line:[0,0,0,146.83,1,.98,-.8]}
    announce(entry);conduct(performance.now())
    room.clock.perfAt(entry.at)`)
  s.advance(Math.floor(due-s.now)-1)
  const p=s.run('units[0].pose')
  assert.equal(p.struckAt,-Infinity)
  s.advance(3)
  assert(Math.abs(p.struckAt-due)<=1 && p.touching && p.kick>0)
  assert.equal(p.recoil,0)
  s.advance(16)
  assert(p.recoil>0)
  assert.equal(s.run('plan.length'),0)
  s.advance(150)
  assert.equal(s.run('beat'),0,'no extra timer after a booked impact')
}

// Б1. A strike rings to its natural end. Silence is not a gesture.
{
  const s = instrument()
  s.run('units[0].tune(108,false)')
  s.$('record').onclick()
  s.run('units[0].hit(1,.9)')
  const [synth, voice] = s.run('[units[0].synth,units[0].synth.state.voices[0]]')
  s.advance(20000)
  assert.equal(s.run('units[0].synth'), synth)
  assert(synth.state.voices.includes(voice) && left(s) > 0, 'the voice must be alive after 20 seconds')
  assert.equal(voice.gate.gain.target, null, 'nobody may fade the voice')
  assert(s.run('frame') > 0, 'the water still moves')
  s.advance(8000)
  assert(left(s) < 0)
  assert.equal(s.run('frame'), 0, 'frames stop when the bowl is silent')
  assert.equal(s.run('units[0].synth'), synth)
  s.run('for(let i=0;i<30;i++)units[0].sing(.8,.5)')
  assert(synth.state.song)
  s.advance(17000)
  assert(synth.state.song, 'singing also rings until 60 dB below a strike')
  s.advance(13000)
  assert.equal(synth.state.song, null, 'a silent bank is released')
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
  assert(tape.ms > 1000 * s.run('ringTime(0,108)') && tape.ms < 27000)
  assert(s.run('validTape(tracks[0])'))
  const length = (events, stopped) => s.run(`tapeLength(${JSON.stringify(events)},${stopped})`)
  assert.equal(length([[0,0,0,108,1,1],[900,0,2,108,0,0]], 1000), 1400)
  assert.equal(length([[0,0,0,108,1,1]], 60000), 60300)
  assert.equal(length([[1800000,0,0,60,1,1]], 0), 1811000)
  // The estimate and the voice share one deadline at every pitch. The water
  // rests a little earlier, when the bowl can no longer be heard.
  for (const id of [0,1,2]) for (const f of [60,144,440,1100]) {
    const [tail, ring, quiet] = s.run(`unlock();(()=>{const b=new Bronze(room,${f},${id},{count:3});const v=b.hit(1,1);return [v.end-v.at,ringTime(${id},${f}),b.state.quietAt-v.at]})()`)
    assert(Math.abs(tail - ring) < 1e-9)
    assert(quiet > .6 * ring && quiet <= ring + 1e-9)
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
  assert.equal(s.$('pause').textContent, 'Resume')
  s.advance(60000)
  s.fire('keydown', space)
  assert(!practice.paused)
  s.advance(1000)
  // The music starts .6 s after the button, when the mallet has risen.
  assert.equal(s.$('elapsed').textContent, '0:20 / 3:00')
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
  s.advance(181000)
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
  assert.equal(s.run('beat'), 0, 'the scheduler sleeps too')
  s.fire('pointermove', {pointerId:1})
  assert(!dark() && !s.$('panel').open)
  s.advance(3400)
  assert(dark())
  s.fire('keydown', {key:'Shift'})
  assert(!s.$('panel').open)
  s.fire('click')
  assert(s.$('panel').open && !dark())
  assert.equal(s.run('mode'), 'play')
  assert(s.$('content').find('Remember'))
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
  t.$('content').find('Remember').onclick()
  assert.equal(JSON.parse(t.storage['bowls2.ratings'])[1].attempts, 1)
  assert(!t.$('content').find('Remember'))
  t.run('choosePiece()')
  assert(!t.$('content').find('Remember'))
}

// Б8. A steady 30 Hz display keeps full detail. Real overload does not.
{
  const quality = (step, work, resume=false) => {
    const s = instrument()
    s.run(`sceneFrame=()=>({})
      units=[{stirring:()=>true,pose:{needsFrame:false}}]
      terrace.ready=true;terrace.w=1280;terrace.h=820;terrace.compose=()=>{}
      terrace.state={camera:{ray:()=>({x:0,y:0,z:1})}}`)
    let renders=0
    s.run('terrace').backend = {render:() => {renders++;s.move(work)}}
    const start = s.now
    for (let i = 1; i <= 400; i++) {
      s.move(start + i * step - s.now)
      s.run('terrace.paint(performance.now())')
    }
    if(resume){
      // Keep singing after the load subsides. A small drawing buffer
      // must not force a 60 Hz display into a permanent half cadence.
      assert(s.run('terrace.quality')<.71)
      const at=s.now
      renders=0;work=4
      for(let i=1;i<=400;i++){
        s.move(at+i*1000/60-s.now)
        s.run('terrace.paint(performance.now())')
        if(i===12)assert(s.run('terrace.quality')<.71,'wait for sustained headroom')
      }
      assert.equal(renders,400,'no synthetic 30 Hz cap in WebGL')
    }
    const result=s.run('terrace.quality')
    // A short, separate gesture must not inherit late frames from the last.
    s.run('terrace.pressure=15;units[0].stirring=()=>false;terrace.paint(performance.now())')
    assert.equal(s.run('terrace.quality'),1)
    assert.equal(s.run('terrace.pressure'),0)
    assert.equal(s.run('terrace.fastAt'),null)
    return result
  }
  assert.equal(quality(1000/60, 5), 1)
  assert.equal(quality(1000/43, 7), .76, 'GPU pressure with little CPU time')
  assert.equal(quality(1000/30, 6), 1, 'power saving is not overload')
  assert(quality(1000/18, 6) < .7, 'below 24 frames a second')
  assert(quality(1000/30, 27) < .7, 'drawing takes the whole frame')
  assert.equal(quality(1000/18,6,true),1,'full detail can recover during the same note')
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
    s.advance(250)
  } else {
    s.run('units[0].hit(1,.9)')
    s.run(limit === 'hits' ? 'recording.hits=600' : 'while(recording.events.length<10999)recording.events.push([0,0,0,144,1,1,0,0,0,0])')
    s.run('units[0].hit(1,.9)')
  }
  assert.equal(s.run('recording'), null, limit)
  assert(left(s) > 10, limit)
  assert(!s.$('panel').open, limit)
  assert.equal(s.run('tracks.length'), 1)
  if (limit === 'time') assert(s.run('validTape(tracks[0])&&tracks[0].ms') > 200000)
}

// Б18. «Между ними» waits for both sounds and means no preference.
{
  const s = instrument({search:'?lang=ru'})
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
  const s = instrument({hash:link('Первая'), navigator:{language:'ru-RU'}})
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
  s.$('chords').children.find(c => c.textContent.startsWith('Horizon')).onclick()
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
  assert.deepEqual(Array.from(s.run('pcm')([loud, loud])).filter((_, i) => i % 2 === 0),
    [0, 16384, 32767, -32767, 32767, -32767])
}
console.log('OK: natural decay, soft limits, pause, look-around, falling asleep, 30 Hz, interruption, links, borrowed bowl, export level')
