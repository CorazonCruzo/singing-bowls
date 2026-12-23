// Run with node checks/slice3.test.cjs. The water under the hand, flying drops,
// the light through the day, one frame filled again and the order in which the
// picture is built. What only a real WebGL 2 can show is in browser.test.cjs.
'use strict'
const assert = require('node:assert/strict')
const vm = require('node:vm')
const {instrument, read} = require('./instrument.cjs')
const near = (a, b, eps = 1e-6, what = '') => assert(Math.abs(a - b) <= eps, `${what} ${a} != ${b}`)
// The four crests look the same after a quarter turn.
const apart = (a, b) => Math.abs(Math.atan2(Math.sin(4 * (a - b)), Math.cos(4 * (a - b)))) / 4
const m = vm.runInNewContext(['vendor/geometry.js','gesture.js','scene.js','mallet.js','materials.js'].map(read).join(';\n') +
  `;({sunlight,daylight,lightAt,mixLight,skySource,localLight,Spray,swarm,gravity,Frame,sceneFrame,headCamera,
    Mallet,narrowRest,wideRest,ensembleRest,settings,shaders,waterY,wetRadius,BowlGL,overhead})`,
  {performance, setTimeout, OffscreenCanvas:undefined})

// P12, Б17. The crest of the water stands under the strike and follows the
// mallet, all the way from the hand to the numbers the shaders receive.
{
  const s = instrument()
  s.run(`function space(place){settings.place=place;room?.space(place)}
    function chooseTool(tool){settings.tool=tool}
    function setLevel(amount){settings.amount=amount}
    let gaze=null
    unlock();space(0)
    const camera=headCamera(600,600,300,300,100,.35,.35,0),still=new Frame()
    units[0].geom=camera.bowl([0,0,1])
    function look(t=performance.now()){
      const s={...settings,camera,tilt:.35,quality:1,fill:.76,flow:0,lightMode:'day'}
      const [queue]=sceneFrame([units[0]],t,s,600,600,still).bowls
      return Object.fromEntries(queue.map(([name,{energy,antinode,contrast,contact}])=>[name,{energy,antinode,contrast,contact}]))
    }`)
  assert.equal(s.run('look().liquid.energy'), 0, 'still water without a sound')
  assert.equal(s.run('look().liquid.contact'), 0)
  for (let k = 0; k < 12; k++) {
    const angle = -Math.PI + k * Math.PI / 6 + .1
    s.run(`units[0].damp();units[0].strike(1,.8,${angle},performance.now())`)
    s.advance(60)
    const seen = s.run('look(performance.now())')
    for (const part of ['liquid','metal']) {
      assert(apart(seen[part].antinode, angle) < .04, `${part}: crest ${seen[part].antinode} under the strike ${angle}`)
      assert(seen[part].energy > .3 && seen[part].contrast > .5)
    }
    s.advance(700)
    assert.equal(s.run('look().metal.contact'), 0, 'the pad has left')
  }
  // Beats: the crest moves and its contrast breathes with the sound itself.
  s.run('units[0].damp();units[0].strike(1,.9,.39,performance.now())')
  const breath = []
  for (let i = 0; i < 160; i++) {
    s.advance(50)
    const {liquid} = s.run('look()'), state = s.run('units[0].sound(performance.now())')
    for (const key of ['antinode','contrast']) assert.equal(liquid[key], state[key])
    breath.push(liquid.contrast)
  }
  assert(Math.max(...breath) - Math.min(...breath) > .3, 'the contrast breathes')
  // Singing: the crest goes round with the mallet.
  s.run('units[0].damp()')
  const angles = []
  for (let i = 0; i < 40; i++) {
    const angle = i * .11
    s.run(`units[0].voice().rub(.8,.5,${angle})`)
    s.advance(60)
    if (i < 5) continue
    const {liquid} = s.run('look()')
    angles.push(apart(liquid.antinode, angle))
    assert.equal(liquid.contrast, 1)
    assert(liquid.contact > .1, 'the pad feeds the metal')
  }
  assert(Math.max(...angles) < .12, 'the crest follows the mallet: ' + Math.max(...angles))
}
// Nothing in the shaders turns the pattern by itself. Whatever follows the crest
// of the fundamental repeats after a quarter turn, where its bearing wraps. The
// higher shapes have 6, 8, 10 and 12 crests and bearings of their own, see
// cymatics.test.cjs.
{
  const {liquid, metal, surface} = m.shaders
  assert(!/cos\(2\.\*a\s*\+\s*phase/.test(liquid), 'the pattern does not spin on its own')
  for (const [name, code] of Object.entries({liquid,metal,surface})) {
    assert(/uniform[^;]*antinode/.test(code), name)
    for (const [, k] of code.matchAll(/([\d.]+)\*\((?:a|bearing)-antinode\)/g))
      assert(+k % 4 === 0 || +k === 2 && /abs\(cos\(2\.\*\(a-antinode\)\)\)/.test(code), `${name}: ${k} fold`)
  }
  assert(/2\.\*crest\*crest-1\./.test(surface) && /energy\*contrast\*lobes/.test(surface))
  // The figure itself knows no time at all.
  for (const code of [liquid,surface]) {
    const figure = code.slice(code.indexOf('Water mandala('), code.indexOf('\n}', code.indexOf('Water mandala(')))
    assert(figure.length > 500 && !/\b(time|phase|wind)\b/.test(figure))
  }
}

// А6. Drops leave the four crests, fly along parabolas and land in the bowl.
const wave = (over = {}) => {
  const fill = over.fill ?? .76, water = m.waterY(fill)
  return {energy:.95,antinode:.4,contrast:1,fill,water,wet:m.wetRadius(water),pour:[-.28,-.1],...over}
}
const airborne = spray => spray.flights.filter(d => d.size)
{
  const spray = new m.Spray(), w = wave(), sides = [0,0,0,0], seen = new Set()
  let most = 0
  for (let t = 0; t < 12000; t += 16) {
    const n = spray.step(t, w, 0, 1), flying = airborne(spray)
    assert.equal(n, flying.length)
    most = Math.max(most, n)
    for (const [k, d] of flying.entries()) {
      const [x, y, z, size] = spray.drops.slice(4 * k, 4 * k + 4)
      assert([x,y,z,size].every(Number.isFinite) && size > 0 && size < .02)
      assert(y >= w.water - .012 && y < w.water + .24, 'height ' + y)
      assert(Math.hypot(x, z) < w.wet, 'inside the bowl')
      near(y, d.y + d.vy * d.age - .5 * m.gravity * d.age ** 2, 1e-6, 'ballistic')
      if (d.age < .02 && !seen.has(d.x)) {
        seen.add(d.x)
        const angle = Math.atan2(d.z, d.x)
        assert(apart(angle, w.antinode) < .2, 'from a crest')
        near(y, w.water, .035, 'from the surface')
        sides[Math.round(((angle - w.antinode) / (Math.PI / 2) + 8)) % 4]++
      }
    }
  }
  assert(most >= 6 && most <= m.swarm / 2, 'drops in the air: ' + most)
  assert(sides.every(n => n > 25), 'all four crests: ' + sides)
  // Less energy, less water, an unclear wave.
  const highest = over => {
    const spray = new m.Spray(), w = wave(over)
    let top = 0
    for (let t = 0; t < 6000; t += 16) {
      spray.step(t, w, 0, 1)
      for (const d of airborne(spray)) top = Math.max(top, d.vy ** 2 / 2 / m.gravity)
    }
    return top
  }
  assert.equal(highest({energy:.5}), 0, 'a quiet bowl keeps its water')
  assert(highest({energy:.7}) < .5 * highest({}) && highest({fill:.2}) < .7 * highest({}))
  // Slow devices get fewer drops and the same picture.
  const few = new m.Spray()
  let count = 0
  for (let t = 0; t < 4000; t += 16) count = Math.max(count, few.step(t, w, 0, .6))
  assert(count > 0 && count <= m.swarm / 4)
}
// The crown around the stream. Turning it on and off never moves a drop that
// is already in the air.
for (const fill of [.08,.3,.76,1]) {
  const spray = new m.Spray(), w = wave({fill,energy:.9})
  let crown = 0, was = new Map()
  for (let t = 0; t < 9000; t += 16) {
    const flow = t > 2000 && t < 6000 ? Math.min(1, (t - 2000) / 300) : 0
    spray.step(t, w, flow, 1)
    const now = new Map()
    for (const [i, d] of spray.flights.entries()) {
      if (!d.size) continue
      const at = [d.x + d.vx * d.age, d.y + d.vy * d.age - .5 * m.gravity * d.age ** 2, d.z + d.vz * d.age]
      now.set(i, {at,age:d.age})
      const last = was.get(i)
      if (last && d.age > last.age) assert(Math.hypot(...at.map((v, k) => v - last.at[k])) < .05, 'no jump')
      if (i < m.swarm / 2) continue
      crown++
      const off = Math.hypot(at[0] - w.pour[0], at[2] - w.pour[1])
      assert(off < .26 && Math.hypot(at[0], at[2]) < w.wet, `a neat crown, fill ${fill}, ${off}`)
      assert(t > 2000 && t < 7000, 'only while water is poured')
    }
    was = now
  }
  assert(crown > 200, 'a crown, fill ' + fill)
}
// The clock may stop, run back or jump.
{
  const spray = new m.Spray(), w = wave()
  for (const t of [0,16,16,9,50000,50016,1e9]) spray.step(t, w, .5, 1)
  assert([...spray.drops].every(Number.isFinite))
}

// P15, Б20. The light of every minute.
{
  const names = ['dawn','day','sunset','dusk','night'], shades = [0,1,2]
  const same = (a, b) => [a.day,a.twilight,...a.light].forEach((v, i) => near(v, [b.day,b.twilight,...b.light][i], 1e-9, 'light'))
  for (const name of names) {
    const chosen = m.lightAt(name, 3)
    same(chosen, m.sunlight[name])
    assert.deepEqual([chosen.from,chosen.to,chosen.turn,chosen.mode], [name,name,1,name])
  }
  const met = new Set()
  let last = m.lightAt('auto', 0)
  same(last, m.sunlight.night)
  // The page looks at the clock every ten seconds.
  for (let tick = 0; tick <= 24 * 360; tick++) {
    const hour = tick / 360, when = `${Math.floor(hour)}:${String(Math.floor(tick / 6) % 60).padStart(2, 0)}`
    const now = m.lightAt('auto', hour % 24)
    assert([now.day,now.twilight,...now.light,now.turn].every(Number.isFinite), when)
    assert([now.day,now.twilight,now.turn].every(x => x >= 0 && x <= 1), when)
    // About two shades of eight bits at most.
    assert(Math.abs(now.day - last.day) < .009 && Math.abs(now.twilight - last.twilight) < .009, 'a jump at ' + when)
    for (const k of shades) assert(Math.abs(now.light[k] - last.light[k]) < .003, 'the colour jumps at ' + when)
    for (const place of [0,1]) {
      const a = m.skySource(place, last.day), b = m.skySource(place, now.day)
      near(Math.hypot(...b), 1, 1e-9)
      assert(Math.hypot(...b.map((v, k) => v - a[k])) < .035, `the sun jumps at ${when}, place ${place}`)
    }
    // Two pictures change only where a single one is on the screen.
    if (now.from !== last.from || now.to !== last.to)
      assert.equal(last.turn < .01 ? last.from : last.to, now.turn > .99 ? now.to : now.from, 'pictures at ' + when)
    if (tick % 360) assert.equal(now.mode, m.localLight(Math.floor(hour) % 24), 'the name at ' + when)
    if (now.turn === 1) { same(now, m.sunlight[now.to]); met.add(now.to) }
    last = now
  }
  assert.deepEqual([...met].sort(), [...names].sort(), 'every named light has its hour')
  const {dusk, day} = m.sunlight
  same(m.mixLight(dusk, day, 0), dusk)
  same(m.mixLight(dusk, day, 1), day)
  // No hard thresholds of the light are left in the shaders.
  for (const [name, code] of Object.entries(m.shaders))
    assert(!/\b(day|twilight)\s*[<>]|[<>]=?\s*(day|twilight)\b|\bstep\([^)]*\b(day|twilight)\b/.test(code), 'a threshold in ' + name)
}
// The passage of the light in the page: 1.2 s after a choice, at once with
// reduced motion, no passage for the small steps of the clock.
{
  const s = instrument()
  s.run(`bowlArt={};const layout=()=>{};const log=[]
    terrace.ready=true;terrace.backend={holdSky:()=>log.push('hold'),blendSky:(a,b,turn,part)=>log.push([a.id,b.id,turn,part])}
    for(const id of ['lake','alpenglow','noon','garden','clear','moonlit'])terrace.art[id]={id,naturalWidth:1}
    settings.place=0;settings.daytime='day'`)
  const at = t => s.run(`log.length=0;(d=>[d.day,d.twilight,d.mode,terrace.turning,...log])(terrace.daylight(${t}))`)
  assert.deepEqual([...at(0)].slice(0, 4), [1,0,'day',false], 'no passage on arrival')
  s.run("settings.daytime='night'")
  const [first, , mode, turning, held] = at(1000)
  assert.deepEqual([first,mode,turning,held], [1,'night',true,'hold'], 'starts from what is on the screen')
  let last = 1, previous = 0
  for (let t = 1016; t < 2200; t += 16) {
    const [value, , , moving, [, , , part]] = at(t)
    assert(moving && value <= last && part >= previous && last - value < .09, 'smooth at ' + t)
    last = value; previous = part
  }
  assert(last < .01)
  assert.deepEqual([...at(2201)].slice(0, 4), [0,0,'night',false], 'there after 1.2 s')
  // A change of mind halfway starts from the light in between.
  s.run("settings.daytime='day'");at(3000)
  const [half] = at(3600)
  assert(half > .3 && half < .7)
  s.run("settings.daytime='dusk'")
  near(at(3616)[0], half, .03, 'no jump back')
  assert.equal(at(4900)[3], false)
  // The clock: each step is ready at once. An old tab catches up in a passage.
  s.run("settings.daytime='auto';clockHour=()=>17");at(6000);at(7300)
  let repaints = 0
  for (let k = 1; k < 40; k++) {
    s.run(`clockHour=()=>17+${k}/360`)
    repaints += s.run('terrace.late')
    const seen = at(8000 + 10000 * k)
    assert(!seen[3] && !seen.includes('hold'), 'the clock moves without a passage')
    assert(!s.run('terrace.late'))
  }
  assert(repaints > 20 && repaints < 35, 'repainted only when a shade has changed: ' + repaints)
  s.run('clockHour=()=>20.9')
  assert.equal(at(5e5)[3], true, 'waking up at another time of the day')
  at(5e5 + 1300)
  // Another place has its own pictures and no passage.
  s.run("settings.place=1;settings.daytime='day'")
  assert.equal(at(6e5)[3], false)
  s.run("settings.place=2")
  assert.equal(at(6e5 + 16)[4], undefined, 'no sky in «Темнота»')
  const calm = instrument({reduced:true})
  calm.run(`bowlArt={};const layout=()=>{};terrace.ready=true;terrace.backend={holdSky(){throw Error('passage')},blendSky(){}}
    for(const id of ['lake','noon'])terrace.art[id]={id,naturalWidth:1};settings.place=0;settings.daytime='day';terrace.daylight(0);settings.daytime='night'`)
  assert.equal(calm.run('terrace.daylight(16).day'), 0, 'at once with reduced motion')
  assert.equal(calm.run('terrace.turning'), false)
}

// А7. One frame filled again and again equals a fresh one, and drawing a
// frame changes nothing but the frame.
{
  const flat = u => { const o = {}; for (const k in u) o[k] = ArrayBuffer.isView(u[k]) ? [...u[k]] : Array.isArray(u[k]) ? [...u[k]] : u[k]; return o }
  const plain = f => JSON.stringify([flat(f.deck),...['trees','votive','flight','flags'].map(k => f[k] && flat(f[k])),
    f.bowls.map(q => q.map(([name, u, ...rest]) => [name,flat(u),...rest]))])
  const team = n => Array.from({length:n}, (_, i) => {
    const pose = new m.Mallet()
    pose.aim(1.3 - i, 0)
    return {i,pose,ripples:i ? [] : [{a:.3,t:400,v:.8}],level:() => .9,
      sound:t => ({level:.9,peak:1,antinode:(t * .001 + i) % 1.5 - .75,contrast:.5 + .1 * i,contact:.2,ring:.1,
        waves:i < 2 ? [2,3,4,5,6].map(n => ({hz:150 * n + t % 7,level:.9 / n,antinode:(t * .001 + i) % (Math.PI / n),contrast:.8})) : undefined})}
  })
  const pool = new m.Frame(), one = team(3), two = team(3)
  const scenes = [
    {place:0,n:1,fill:.76,flow:0,lightMode:'day'},{place:1,n:3,fill:.3,flow:.8,lightMode:'dusk'},
    {place:2,n:1,fill:0,flow:0,lightMode:'day'},{place:0,n:3,fill:1,flow:0,lightMode:'night'},
    {place:1,n:1,fill:.5,flow:.2,lightMode:'sunset',seat:m.overhead},{place:0,n:1,fill:.76,flow:0,lightMode:'dawn'}]
  let t = 600
  for (const scene of [...scenes,...scenes]) for (let k = 0; k < 5; k++) {
    t += 16
    const {n, ...rest} = scene, camera = m.headCamera(900, 700, 450, 380, 120, .35, .3, .1 * k)
    const s = {...m.settings,...rest,camera,tilt:.3,quality:1,wind:t / 1000,air:.6,multi:n > 1}
    const before = JSON.stringify({...s,camera:0})
    for (const team of [one,two]) for (const u of team.slice(0, n)) {
      u.geom = camera.bowl([n > 1 ? u.i * 2.4 - 2.4 : 0,0,1])
      u.pose.advance(t, n > 1 ? m.ensembleRest : m.wideRest)
    }
    const a = m.sceneFrame(one.slice(0, n), t, s, 900, 700, pool), b = m.sceneFrame(two.slice(0, n), t, s, 900, 700)
    assert.equal(plain(a), plain(b), 'the frame remembers something, ' + JSON.stringify(rest))
    assert.equal(JSON.stringify({...s,camera:0}), before, 'the state is only read')
    // One call for all drops of a bowl, whatever their number.
    for (const queue of a.bowls) {
      const drops = queue.filter(([name, u]) => name === 'drops' && !u.jet)
      assert(drops.length <= 1 && drops.every(([, , mesh, copies]) => mesh === 'drops' && copies > 0 && copies <= m.swarm))
      assert(queue.length <= 6)
    }
  }
}

// Б26, P16. All programs are handed over before the first question about any
// of them, and the distance is painted once for every light.
const build = async () => {
  const calls = [], art = {}, made = []
  const answers = {getExtension:name => name === 'KHR_parallel_shader_compile' ? {COMPLETION_STATUS_KHR:'done'} : null,
    getProgramParameter:(p, what) => what === 'ACTIVE_UNIFORMS' ? 0 : what === 'done' ? ++p.asked > 3 : true,
    getParameter:() => 4096, isContextLost:() => false}
  const gl = new Proxy({drawingBufferWidth:900,drawingBufferHeight:700}, {get(target, key) {
    if (key in target) return target[key]
    if (/^[A-Z_0-9]+$/.test(key)) return key
    return (...a) => {
      calls.push([key,...a])
      const thing = key.startsWith('create') ? {asked:0} : undefined
      if (key === 'createTexture') made.push(thing)
      return answers[key] ? answers[key](...a) : thing
    }
  }})
  for (const name of ['walnut','cedar','craft','prayer','khaden','chorten','range','spurs','bark','ficus','gompa','lake','noon'])
    art[name] = {width:16,height:16,naturalWidth:16,naturalHeight:16}
  const backend = await new m.BowlGL(gl).open(art)
  return {backend,calls,art,made}
}
build().then(({backend, calls, art, made}) => {
  const order = calls.map(([name]) => name), links = order.filter(n => n === 'linkProgram').length
  assert(links >= 14)
  assert(order.lastIndexOf('linkProgram') < order.indexOf('getProgramParameter'), 'every program is queued first')
  const link = calls.findIndex(([name, , what]) => name === 'getProgramParameter' && what === 'LINK_STATUS')
  const programs = new Set(calls.slice(0, link).filter(([name, , what]) => name === 'getProgramParameter' && what === 'done').map(c => c[1]))
  assert(programs.size >= 1 && [...programs].every(p => p.asked > 3), 'the status waits until the driver is ready')

  const count = f => { const at = calls.length; f(); return calls.slice(at).filter(([name]) => /^drawElements/.test(name)).length }
  const deck = {valley:0,day:1,twilight:0}
  assert.equal(count(() => backend.blendSky(art.noon, art.noon, 1)), 1)
  assert.equal(count(() => backend.blendSky(art.noon, art.noon, 1)), 0, 'the same sky is not mixed twice')
  assert.equal(count(() => backend.paintFar(deck)), 2, 'two layers: the range and the woods')
  assert.equal(count(() => backend.paintFar({...deck})), 0, 'and then they are only read')
  assert.equal(count(() => backend.paintFar({...deck,day:.9})), 2, 'another light')
  assert.equal(count(() => { backend.holdSky(); backend.blendSky(art.noon, art.lake, 1, .5) }), 1)
  assert(backend.before, 'the old sky stays for the passage')
  count(() => backend.blendSky(art.noon, art.lake, 1, 1))
  assert(!backend.before && backend.skies.size === 0, 'and is released at its end')
  // Every texture that was made is either in use or released.
  const alive = new Set(made)
  for (const [name, tex] of calls) if (name === 'deleteTexture') alive.delete(tex)
  const used = new Set([...backend.atlas.filter(Boolean),backend.layer,...backend.skies.values()])
  assert.deepEqual([alive.size,[...used].every(t => alive.has(t))], [used.size,true], 'no picture is lost')
  const drop = calls.filter(([n]) => n === 'drawElementsInstanced').length
  backend.draw('drops', {spray:[]}, 'drops', 9)
  assert.equal(calls.filter(([n]) => n === 'drawElementsInstanced').length, drop + 1)
  assert.equal(calls.findLast(([n]) => n === 'drawElementsInstanced')[5], 9)
  console.log('OK: water under the hand, drops, crown, 24 hours of light, passages, one frame, queue of programs, painted distance')
}).catch(error => { console.error(error); process.exit(1) })
