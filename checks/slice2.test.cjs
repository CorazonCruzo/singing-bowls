// Run with node checks/slice2.test.cjs. The second voice, the palm, the air of
// the places, a partner who listens, the keyboard and the light.
'use strict'
const assert = require('node:assert/strict')
const vm = require('node:vm')
const {instrument, read} = require('./instrument.cjs')
const near = (a, b, eps = 1e-6, what = '') => assert(Math.abs(a - b) <= eps, `${what} ${a} != ${b}`)
const dB = x => 20 * Math.log10(x)
const m = vm.runInNewContext(['i18n.js','modes.js','sound.js','tape.js','scores.js'].map(read).join(';\n') +
  `;({BowlState,planHit,planSong,planRub,sympathy,doublet,ladderOf,partials,tuned,palming,airOf,airs,wettest,Room,Bronze,
    validTape,tapeProblem,tapeLength,postcard,reply,develop,defaultModel,ringTime})`,
  {Blob:class { constructor(parts) { this.text = parts.join('') } }})
const bowl = (shape = {}, f = 147, id = 0) => new m.BowlState(id, f, {count:1,model:2,...shape}, 48000)
const hit = (b, at, force = .8, angle = 0, r = 1) => b.add(m.planHit(b, at, {r,force,angle}))
const sing = (b, from, to, how) => {
  if (!b.song) b.add(m.planSong(b, from))
  for (let t = from; t < to; t += .09) b.rub(m.planRub(b, b.song, t, {force:.8,speed:.5,angle:0,...how(t)}))
}
const level = (v, j, t) => v.parts.filter(p => p.j === j).reduce((sum, p) => {
  const line = p.lines.findLast(l => l.at <= t)
  return sum + (line ? line.to + (line.from - line.to) * Math.exp((line.at - t) / line.tau) : 0)
}, 0)

// P2. The same attack all around the rim, different beats.
{
  const attacks = [], depths = []
  for (let k = 0; k < 64; k++) {
    const b = bowl(), v = hit(b, 0, .8, k * Math.PI / 32), [a, c] = v.parts
    attacks.push(dB(b.read(v.parts[0].attack).level))
    depths.push(dB((a.peak + c.peak) / Math.abs(a.peak - c.peak)))
    // In the first moments the crest of the wave is under the mallet.
    const [all, x, y] = b.read(.012).waves[0].power, turn = 4 * k * Math.PI / 32
    near((x * Math.cos(turn) + y * Math.sin(turn)) / all, 1, .02, 'crest')
  }
  assert(Math.max(...attacks) - Math.min(...attacks) < .05, 'even attack')
  assert.equal(depths.filter(d => d < .01).length, 8, 'eight even points')
  near(Math.max(...depths), 12.6, .1, 'the deepest beat')
  // The halves of the pair change places where the crests do.
  for (const [angle, strong] of [[0,0],[Math.PI / 4,1],[Math.PI / 2,0],[-Math.PI / 4,1]]) {
    const {parts} = hit(bowl(), 0, .8, angle), b = bowl()
    assert(parts[strong].peak > 100 * parts[1 - strong].peak, 'the other shape')
    sing(b, 0, 1, () => ({angle}))
    const [x, y] = b.song.parts.map(p => p.lines.at(-1).from)
    assert((strong ? y / x : x / y) > 100, 'the pair turns with the singing')
  }
  // The preference for a pulse scales the beats down to none.
  const calm = hit(bowl({pulse:0}), 0, .8, .39)
  assert.equal(calm.parts.filter(p => p.j === 0).length, 1)
  near(calm.parts[0].peak, hit(bowl(), 0, .8, .39).parts.slice(0, 2).reduce((s, p) => s + p.peak, 0), 1e-9)
  const [strong, weak] = m.doublet(2, Math.PI / 8 - .001, 1.55)
  assert(weak / strong > .62 && weak / strong <= .8)
}
// Three more pairs continue the measured rows, water lifts every mode further.
for (const id of [0,1,2]) {
  const rungs = m.ladderOf(id).map(x => x.ratio), b = bowl({amount:1}, 100, id)
  assert.equal(rungs.length, 8)
  const steps = rungs.slice(1).map((r, i) => r - rungs[i])
  assert(steps.every((s, i) => !i || s > steps[i - 1] * .95 && s < steps[i - 1] * 1.6), 'even steps')
  const rises = [...new Set(m.partials(b).map(p => +(p.hz / p.base - 1).toFixed(6)))]
  assert.deepEqual(rises, [0,1,1.7,2.2,2.6,2.9,3.1,3.2].map(x => +(.018 * x).toFixed(6)))
  for (const f of [60,440,1100]) assert(m.partials(bowl({}, f, id)).every(p => p.base <= 8500))
  assert(m.partials(new m.BowlState(id, 1100, {model:2}, 8000)).every(p => p.base <= 8000 * .46))
}

// P4. Suede, wood and felt differ in the time of contact and in the high modes,
// and so do a soft and a hard blow.
{
  const share = v => v.parts.filter(p => p.j).reduce((s, p) => s + p.peak, 0) / (v.parts[0].peak + v.parts[1].peak)
  const [suede, wood, felt] = [0,1,2].map(tool => hit(bowl({tool}), 0, .7))
  assert(wood.parts[0].attack < .5 * suede.parts[0].attack && suede.parts[0].attack < .6 * felt.parts[0].attack)
  assert(share(wood) > 1.35 * share(suede) && share(suede) > 1.35 * share(felt))
  for (const tool of [0,1,2]) {
    const soft = hit(bowl({tool}), 0, .2), hard = hit(bowl({tool}), 0, 1)
    assert(share(hard) > share(soft) && hard.parts[0].attack < soft.parts[0].attack)
    for (const v of [soft, hard]) for (const p of v.parts) {
      if (p.j) assert(p.attack < v.parts[0].attack, 'upper partials peak first')
      near(p.attack * 48000, Math.round(p.attack * 48000), .001, 'sample boundary')
    }
  }
  // Wood blooms while the hand presses harder, without a jump to another mode.
  const blooms = [0,1,2].map(tool => {
    let last = 0, first
    for (let force = .2; force <= 1; force += .02) {
      const b = bowl({tool,pulse:0})
      sing(b, 0, 2, () => ({force}))
      const part = [1,2,3,4].reduce((s, j) => s + level(b.song, j, 1.9), 0) / level(b.song, 0, 1.9)
      if (last) assert(part > last && part < 1.12 * last, 'a jump of the timbre')
      first ??= part
      last = part
    }
    return [first, last]
  })
  assert(blooms[1][1] > 2 * blooms[0][1] && blooms[0][1] > 1.8 * blooms[2][1])
  assert(blooms[1][1] > 2 * blooms[1][0], 'wood opens up')
  // Water takes the same share of the high modes from a strike and from a rub.
  const [dry, full] = [0,1].map(amount => {
    const b = bowl({amount}), v = hit(b, 0), plan = m.planRub(b, m.planSong(b, 0), 0, {force:.8,speed:.5,angle:0})
    return [v.parts[0].peak,v.parts[2].peak,plan.targets[0],plan.targets[2]]
  })
  for (const [i, share] of [1,.69,1,.69].entries()) near(full[i] / dry[i], share, 1e-9, 'water')
}
// An undriven bowl rings at its own frequency without a second contact.
{
  const v = hit(bowl({}, 144), .5)
  const receiver = bowl({pulse:0}, 288, 1)
  const response = receiver.add(m.sympathy(receiver, v))
  assert(response.passive && response.parts.length === 1)
  near(response.parts[0].hz, 288)
  assert(response.force > 0 && m.sympathy(bowl({}, 144), v).force > response.force)
  assert.equal(m.sympathy(bowl({}, 213), v), undefined)
  assert.equal(m.sympathy(bowl({model:1}, 288), v), undefined)
  const sample = receiver.read(.52)
  assert(sample.level > 0 && sample.level < receiver.read(.575).level)
  assert.equal(sample.contact + sample.blows.length + receiver.index + receiver.strikes.length, 0)
  receiver.press(.6)
  assert.equal(m.sympathy(receiver, hit(bowl({}, 144), .7)), undefined)
  assert(receiver.read(1.6).level < .01 * receiver.read(.6).level)

  const s = instrument()
  const cancelled = s.run(`(()=>{
    const hall=new Room(new AudioContext(),2)
    const group=[144,288,144].map((f,i)=>new Bronze(hall,f,i,{model:2,count:3}))
    const v=perform(hall,group,[0,0,0,144,1,1,0,.6,0,0],1)
    const count=()=>group.map(b=>b.state.voices.length).join()
    const booked=count()
    group[0].cancel(v,.25)
    return booked+' / '+count()
  })()`)
  assert.equal(cancelled,'1,1,1 / 0,0,0', 'one hop, cancelled with the planned hit')
}
// A round of the mallet brings four crests. A fast hand blurs them.
{
  const swing = turns => {
    const b = bowl({pulse:0}), rate = 2 * Math.PI * turns, out = []
    sing(b, 0, 9, t => ({angle:rate * t}))
    for (let t = 4; t < 4 + 1 / turns; t += .005) out.push(level(b.song, 0, t))
    const peaks = out.filter((v, i) => v > out.at(i - 1) && v >= out[(i + 1) % out.length]).length
    return [peaks, dB(Math.max(...out) / Math.min(...out))]
  }
  const [slowPeaks, slow] = swing(.25), [, fast] = swing(1.2)
  assert.equal(slowPeaks, 4)
  assert(slow > 1.5 && slow < 5 && fast < .6 * slow, slow + ' ' + fast)
}

// P5. A palm takes the high modes first. Lifted early it leaves a softer sound.
{
  const after = hold => {
    const b = bowl(), v = hit(b, 0, .9, .2)
    b.press(1, 1)
    b.release(1 + hold)
    return {b, v, lost:[0,1,2].map(j => dB(level(v, j, 1 + hold) / level(v, j, 1)))}
  }
  const {b, v, lost} = after(.25)
  assert(lost[0] < -6 && lost[0] > -14, 'half damped ' + lost[0])
  assert(lost[1] < 1.8 * lost[0] && lost[2] < lost[1])
  // It rings on with its own decay.
  near(level(v, 0, 5) / level(v, 0, 3), Math.exp(-2 / v.parts[0].tau), 1e-9)
  assert(b.quietAt > 12)
  const long = after(1.6)
  assert(long.b.read(2.6).peak < .001 && long.b.quietAt < 2.7, 'a long touch ends in silence')
  // A strike under the palm is muffled too, until the palm goes.
  const c = bowl()
  c.press(0, 1)
  const w = hit(c, .1)
  c.voices.at(-1) === w && c.muffle(w)
  assert(level(w, 0, .5) < .2 * w.parts.slice(0, 2).reduce((s, p) => s + p.peak, 0))
}

// P7. The air is quiet, the same every time, and belongs to its place.
{
  const rate = 24000, tails = []
  for (const place of [0,1,2]) {
    const [left, right] = m.airOf(place, rate)
    assert.deepEqual([...left.slice(0, 900)], [...m.airOf(place, rate)[0].slice(0, 900)])
    let power = 0, count = 0
    for (let f = 90; f < 900; f *= 1.07) for (const x of [left, right]) {
      let re = 0, im = 0
      for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos(2 * Math.PI * f * i / rate); im += x[i] * Math.sin(2 * Math.PI * f * i / rate) }
      power += re * re + im * im
      count++
    }
    const gain = Math.sqrt(power / count)
    assert(gain < 1.25 * m.wettest && gain > .3 * m.airs[place].level, 'gain of a place ' + gain)
    tails.push(left.slice(.3 * rate).reduce((s, v) => s + v * v, 0) / left.reduce((s, v) => s + v * v, 0))
    assert(left.some((v, i) => Math.abs(v - right[i]) > 1e-4), 'stereo')
  }
  assert(tails[1] > 10 * tails[0] && tails[0] > tails[2] && tails[2] === 0)
}

// Tapes. A voice belongs to its tape, an unknown one is refused in words.
const line = (ms, kind, a, b, i = 0) => [ms,i,kind,144,a,b,.3,.4,0,0]
const tape = (events, model) => ({name:'Проба',notes:[144],shape:{rich:1,pulse:1},ms:9000,events,...model === undefined ? {} : {model}})
{
  const old = [line(0, 0, .9, .8)], palm = [...old, line(700, 3, .9, 1.4)]
  for (const model of [undefined,1,2]) assert.equal(m.tapeProblem(tape(old, model)), '')
  for (const model of [0,3,'2',null]) assert.match(m.tapeProblem(tape(old, model)), /newer version/)
  assert.equal(m.tapeProblem(tape([[0,0,0,144,2,1]])), 'Damaged recording')
  assert(m.validTape(tape(palm, 2)) && !m.validTape(tape(palm)) && !m.validTape(tape(palm, 1)))
  assert(!m.validTape(tape([line(0, 3, .9, 4.1)], 2)) && !m.validTape(tape([line(0, 4, .9, 1)], 2)))
  assert(m.validTape(tape([[0,0,0,144,1,1]])) && !m.validTape(tape([[0,0,0,144,1,1]], 2)), 'six numbers are an old line')
  // A palm shortens the end of the tape, a short touch less than a long one.
  const [free, half, full] = [[], [line(500, 3, 1, .2)], [line(500, 3, 1, 2)]].map(end => m.tapeLength([...old, ...end]))
  assert(free > half + 1000 && half > full + 5000 && full >= 2500)
  // A postcard carries everything its voice needs.
  const js = /<script>([\s\S]*?)\nplayCard\(/.exec(m.postcard(tape(palm, 2)).text)[1]
  vm.runInNewContext(js + ';if(tapeProblem(' + JSON.stringify(tape(palm, 2)) + '))throw 1;new BowlState(0,144,{model:2}).full;airOf(0,8000)')
}
// Old tapes never meet the new acoustics, new ones do.
{
  const s = instrument()
  const kinds = model => s.run(`(()=>{
    const made=[],ctx=new AudioContext()
    for(const kind of ['Convolver','Delay']){const make=ctx['create'+kind];ctx['create'+kind]=function(){made.push(kind);return make.call(this)}}
    scheduleTape(ctx,${JSON.stringify(tape([line(0, 0, .9, .8), line(700, 1, .9, .8)]))},1,0)
    return made.join()})()`.replace('"events"', (model ? `"model":${model},` : '') + '"events"'))
  assert.equal(kinds(), 'Delay,Delay,Delay')
  assert.equal(kinds(1), 'Delay,Delay,Delay')
  assert.equal(kinds(2), 'Convolver')
  // Only the chosen place is heard, however many have been visited.
  const open = s.run(`(()=>{
    const room=new Room(new AudioContext(),2)
    return [0,1,2,1].map(place=>{room.space(place);return room.airs.map(g=>g.gain.target)}).at(-1)})()`)
  assert.deepEqual([...open], [0,1,0])
}

function page() {
  const s = instrument()
  s.run(`function space(place){settings.place=place;room?.space(place)}
    function chooseTool(tool){settings.tool=tool}
    function setLevel(amount){settings.amount=amount}
    function recallSpace(o){Object.assign(settings,o);room?.space(settings.place)}
    let gaze=null
    const strikes=[],turns=[],scalesSeen=[]
    function turnHead(tilt,yaw){turns.push([tilt,yaw]);settings.elevation=tilt;settings.yaw=yaw}
    function changeView(tilt,yaw,zoom){scalesSeen.push(zoom);settings.zoom=zoom}
    {const {hit}=Bronze.prototype;Bronze.prototype.hit=function(...a){const v=hit.apply(this,a);strikes.push(v);return v}}
    unlock();space(0)`)
  s.place = () => s.run('for(const u of units)u.geom={x:300,y:300,r:100,view:headCamera(600,600,300,300,100,.35,.35,0).bowl([0,0,1]).view}')
  s.press = (x, y) => s.run(`units[0].down({clientX:${x},clientY:${y},pointerType:'touch',buttons:1,timeStamp:performance.now()})`)
  s.time = () => s.run('soundTime()')
  return s
}

// А4. The pitch of the stream follows the level of the water.
{
  const s = page()
  s.run('room.pour(.2,.7)')
  const {value} = s.run('room.waterSound.filter.frequency')
  near(value, 580 + 1270 * .2, 1)
  s.run('room.pour(.7,1)')
  assert(s.run('room.waterSound.filter.frequency.value') > value + 600)
}

// The palm in the hand: a half damped bowl rings on, a held one falls silent.
// Both are written down and sound the same from the tape.
{
  const s = page()
  s.place()
  s.$('record').onclick()
  s.run('units[0].hit(1,.9)')
  s.advance(1500)
  const centre = [300,300]
  s.press(...centre)
  assert(s.run('units[0].pending'), 'the press is in the middle')
  s.advance(520)
  assert(s.run('units[0].palm') && !s.run('units[0].pose.grip'))
  s.run('units[0].up(false,performance.now())')
  const [strike] = s.run('strikes')
  assert.equal(s.run('strikes.length'), 1, 'lifting the palm is not a strike')
  const rest = s.run('units[0].peak(performance.now())')
  assert(rest > .02 && rest < .35, 'half damped ' + rest)
  assert(s.run('units[0].synth') && strike.gate.gain.target === null, 'nobody faded the voice')
  s.advance(300)
  const [, palm] = s.run('recording.events')
  assert.equal(palm[2], 3)
  near(palm[5], .3, .03, 'seconds on the tape')
  s.press(...centre)
  s.advance(1900)
  assert(!s.run('units[0].ringing(performance.now())'), 'silent under the palm')
  s.run('units[0].up(false,performance.now())')
  s.$('stopRecord').onclick()
  const saved = s.run('tracks[0]')
  assert(saved.model === 2 && s.run('validTape(tracks[0])') && saved.events.filter(e => e[2] === 3).length === 2)

  // Play it back: the same strengths at the same moments.
  const live = [...s.run('strikes')][0].parts.map(p => p.lines.map(l => [l.from, l.tau]))
  s.run('panel.close();startPlayback(tracks[0])')
  s.advance(6500)
  const again = [...s.run('strikes')].at(-1).parts.map(p => p.lines.map(l => [l.from, l.tau]))
  assert.equal(again[0].length, live[0].length)
  live[0].forEach(([from, tau], i) => { near(again[0][i][0], from, .02 * from + 1e-4, 'level'); near(again[0][i][1], tau, .02 * tau, 'decay') })
}
// A short tap in the middle is still a soft strike.
{
  const s = page()
  s.place()
  s.run('units[0].hit(1,.9)')
  s.advance(1500)
  s.press(300, 300)
  s.advance(120)
  s.run('units[0].up(false,performance.now())')
  s.advance(300)
  assert.equal(s.run('strikes.length'), 2)
  assert(!s.run('units[0].palm') && s.run('strikes[1].force') < .4)
}
// A tape brings its own voice and acoustics and takes them away again.
{
  const s = page()
  const model = () => s.run('[room.model,units[0].synth?.state.model].join()')
  s.run('units[0].hit(1,.9)')
  assert.equal(model(), '2,2')
  s.run(`startPlayback(${JSON.stringify(tape([line(0, 0, .9, .8)]))})`)
  s.advance(900)
  assert.equal(model(), '1,1')
  assert.equal(s.run('strikes.at(-1).parts.length'), 10)
  s.run('hush();units[0].hit(1,.9)')
  assert.equal(model(), '2,2')
  assert.equal(s.run('strikes.at(-1).parts.length'), 16)
  s.run(`startPlayback(${JSON.stringify(tape([line(0, 0, .9, .8)], 7))})`)
  assert(!s.run('playing'))
  assert.match(s.$('notice').textContent, /newer version/)
}

// P22. A reply is as loud as the phrase and sings back.
const plain = [0,0,0,0,0]
{
  const phrase = (level, hold = 0) => [0,.7,1.5].map((t, i) => ({i,t,r:.5,level,hold}))
  const mean = notes => notes.reduce((s, n) => s + n.level, 0) / notes.length
  for (const pass of [0,1,2]) {
    const [soft, loud] = [.2,.95].map(v => mean(m.reply(phrase(v), pass, plain)))
    assert(loud > 2.5 * soft && soft < .25, `${soft} ${loud}`)
    assert(m.reply(phrase(.5), pass, plain).every(n => n.hold === 0))
    assert(m.reply(phrase(.5, 1.5), pass, plain).every(n => n.hold > 1), 'singing is answered with singing')
  }
  // An endless answer keeps changing.
  const motifs = [phrase(.8), [{i:2,t:0,r:.4,level:.3,hold:2},{i:0,t:2.5,r:.5,level:.4}], [{i:1,t:0,r:.5,level:.6},{i:1,t:.3,r:.5,level:.7}]]
  const turns = []
  for (let pass = 3; pass < 403; pass++) turns.push(m.develop(motifs, pass, plain, 3, {deep:2,calm:!!turns.at(-1)?.calm}))
  const count = test => turns.filter(test).length
  assert(count(t => !t.notes.length) > 12 && count(t => t.notes.length === 1 && t.notes[0].i === 2) > 25, 'breaths and deep notes')
  assert(turns.every((t, i) => !t.calm || !turns[i - 1]?.calm), 'never two in a row')
  assert(count(t => t.notes.some(n => n.hold > 0)) > 40, 'some of them sing')
  const shape = t => t.notes.map(n => n.i + ':' + n.at.toFixed(2) + ':' + n.level.toFixed(2)).join(' ')
  const active = turns.filter(t => t.notes.length > 1)
  assert(new Set(active.map(shape)).size > .95 * active.length, 'no endless repetition')
  const spans = active.filter(t => t.notes.length === 3).map(t => t.notes.at(-1).at / 1.5)
  assert(Math.min(...spans) < 1.25 && Math.max(...spans) > 1.7 && spans.reduce((a, b) => a + b) / spans.length < 1.8, 'tempo')
  assert(turns.every(t => t.rest > 2 && t.rest < 8.5 && t.notes.every(n => n.level > 0 && n.level <= 1 && n.i >= 0 && n.i < 3)))
}
{
  // The same through the instrument: strength, singing and the memory.
  const answerTo = play => {
    const s = page()
    s.run("switchMode('together')")
    const from = s.run('strikes.length')
    play(s)
    s.advance(2050)
    assert(s.run('answer'), 'an answer')
    return s
  }
  const strike = force => s => { s.run(`units[0].hit(.7,${force})`); s.advance(600); s.run(`units[1].hit(.7,${force})`) }
  const force = s => { s.advance(900); return Math.max(...[...s.run('strikes')].slice(2).map(v => v.force)) }
  const soft = force(answerTo(strike(.2))), loud = force(answerTo(strike(.95)))
  assert(loud > 2.5 * soft, `${soft} ${loud}`)
  const s = answerTo(s => { for (let i = 0; i < 40; i++) { s.run('units[1].sing(.6,.5)'); s.advance(40) } })
  assert.equal(s.run('phrase.length'), 1)
  near(s.run('phrase[0].hold'), 1.56, .05)
  s.advance(700)
  assert.equal(s.run('strikes.length'), 0)
  assert(s.run('units[1].synth.state.song.touches.length') > 5, 'the bowl sings back')
  // A rub that only follows a strike is not a second note.
  const t = answerTo(s => { s.run('units[0].hit(.7,.6)'); for (let i = 0; i < 6; i++) { s.advance(40); s.run('units[0].sing(.6,.5)') } })
  assert.equal(t.run('phrase.length'), 1)
  // «Непрерывно» remembers three phrases, the newest first.
  t.$('endless').onclick()
  for (const n of [1,2,3]) {
    for (let i = 0; i < n; i++) { t.run(`units[${i % 3}].hit(.7,.5)`); t.advance(300) }
    t.advance(2300)
  }
  assert.deepEqual([...t.run('motifs.map(m=>m.length)')], [3,2,1])
  t.advance(120000)
  assert(t.run('answer.pass') > 8 && t.run('strikes.length') > 20)
  t.run('hush()')
  assert.equal(t.run('motifs.length'), 0)
}

// P19. The keyboard has two strengths and can look around.
{
  const s = page(), last = () => s.run('strikes.at(-1).force')
  const button = {matches:q => q.includes('button')}, field = {matches:q => /input/.test(q)}
  const press = (key, code, more) => { s.fire('keydown', {key,code,...more}); s.fire('keyup', {key,code}) }
  press('1', 'Digit1')
  near(last(), .75)
  press('!', 'Digit1', {shiftKey:true})
  near(last(), .32)
  press('End', 'Numpad1', {shiftKey:true})
  assert.equal(s.run('strikes.length'), 3)
  press('&', 'Digit1', {ctrlKey:true})
  assert.equal(s.run('strikes.length'), 3, 'shortcuts belong to the browser')
  s.run('units[0].btn.onclick({detail:0,shiftKey:true})')
  near(last(), .32)
  // A held key sings, with Shift more quietly.
  for (const [shiftKey, force] of [[false,.8],[true,.4]]) {
    s.fire('keydown', {key:'1',code:'Digit1',shiftKey})
    s.advance(900)
    assert.equal(s.run('units[0].synth.state.song.touches.at(-1).force'), force)
    s.fire('keyup', {key:'1',code:'Digit1'})
    s.advance(200)
  }
  const {elevation, yaw} = s.run('({...settings})')
  press('ArrowLeft', 'ArrowLeft')
  press('ArrowUp', 'ArrowUp')
  assert(s.run('settings.yaw') > yaw && s.run('settings.elevation') < elevation, 'the same way as dragging')
  press('+', 'Equal', {shiftKey:true})
  press('=', 'Equal')
  press('-', 'Minus')
  near(s.run('settings.zoom'), s.run('defaultZoom*1.06'), 1e-9)
  const turns = s.run('turns.length')
  press('ArrowLeft', 'ArrowLeft', {target:field})
  s.$('panel').open = true
  press('ArrowLeft', 'ArrowLeft')
  s.$('panel').open = false
  assert.equal(s.run('turns.length'), turns, 'sliders and dialogs keep their arrows')
  // Looking around also works while the bowls play by themselves.
  s.run('startPiece(0)')
  press('ArrowRight', 'ArrowRight', {target:button})
  assert.equal(s.run('turns.length'), turns + 1)
}

// P25. In «Присутствии» the light follows the sound down to silence.
{
  const s = page()
  let veil = 0
  s.body.style.setProperty = (name, v) => { if (name === '--veil') veil = +v }
  s.run('startPiece(4)')
  assert.equal(veil, 0)
  s.advance(12000)
  near(veil, .84, 1e-3, 'dark without a sound')
  s.run('units[0].hit(1,1)')
  s.advance(700)
  assert(veil < .15, 'a strike brings the light back')
  let last = veil
  const quiet = s.run('units[0].synth.state.quietAt')
  while (s.time() < quiet - .3) {
    s.advance(200)
    assert(veil >= last - .002, 'the light only leaves')
    const peak = s.run('units[0].peak(performance.now())')
    near(veil, .84 * Math.min(1, Math.max(0, dB(peak) / -60)), .02, 'light of the sound')
    last = veil
  }
  assert(veil < .84 && veil > .8)
  s.advance(700)
  near(veil, .84, 1e-3, 'dark when silent')
  // The hand brings it back for a few seconds.
  s.fire('pointermove', {pointerId:1})
  s.advance(600)
  assert.equal(veil, 0)
  s.advance(8000)
  near(veil, .84, 1e-3)
  s.run('pausePiece()')
  s.advance(700)
  assert.equal(veil, 0)
  s.run("pausePiece();switchMode('play')")
  assert.equal(veil, 0)
}
console.log('OK: rim, new modes, mallets, singing, palm, places, tapes, water, partner, keyboard, light')
