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
const m = vm.runInNewContext(['vendor/geometry.js','gesture.js','water.js','scene.js','mallet.js','modes.js','materials.js'].map(read).join(';\n') +
  `;({sunlight,daylight,lightAt,mixLight,skySource,localLight,Spray,swarm,gravity,Frame,sceneFrame,headCamera,
    Mallet,narrowRest,wideRest,ensembleRest,settings,shaders,waterY,wetRadius,BowlGL,overhead,Pond,charts,fanChart})`,
  {performance, setTimeout, OffscreenCanvas:undefined})

// P12, Б17. The wall swings most under the strike, the water knows it from the metal
// alone and passes it on to the shaders, all the way from the hand.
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
      const s={...settings,camera,tilt:.35,quality:1,fill:.76,flow:0,lightMode:'day'},u=units[0]
      const [queue]=sceneFrame([u],t,s,600,600,still).bowls,seen=Object.fromEntries(queue)
      const {energy,contact,sway,glow,surface}=seen.liquid
      return {energy,contact,sway:[...sway],glow,swing:[...u.pond.swing],moving:u.pond.moving,
        level:u.sound(t)?.level,same:surface===u.pond&&seen.metal.sway===sway,
        high:Math.max(...u.pond.high.map(Math.abs)),fan:Math.max(...u.pond.fans)}
    }
    // Another touch on still water.
    function fresh(pulse){units[0].damp();units[0].pond=null;units[0].voice().state.pulse=pulse}`)
  // Frames of a page, the last one is returned.
  const watch = (ms, each) => {
    let seen
    for (let i = 0; i < ms; i += 16) { s.advance(16); seen = s.run('look()'); each?.(seen, i) }
    return seen
  }
  const crest = ({sway:[, x, y]}) => Math.atan2(y, x) / 4
  const start = s.run('look()')
  assert(start.energy === 0 && start.contact === 0 && !start.moving && start.sway.every(v => v === 0) && start.same, 'still water without a sound')
  // One figure, no pulse: its place is the place of the mallet and stays there.
  for (let k = 0; k < 12; k++) {
    const angle = -Math.PI + k * Math.PI / 6 + .1
    s.run(`fresh(0);units[0].strike(1,.8,${angle},performance.now())`)
    const seen = watch(400)
    assert(seen.same && seen.energy > .3 && seen.sway[0] > .8 && seen.fan > .5, JSON.stringify(seen))
    assert(apart(crest(seen), angle) < 1e-6 && Math.hypot(seen.sway[1], seen.sway[2]) > .99 * seen.sway[0], `crest ${crest(seen)} under the strike ${angle}`)
    watch(400, later => assert(apart(crest(later), angle) < 1e-6, 'and stays there'))
    assert.equal(s.run('look().contact'), 0, 'the pad has left')
  }
  // Beats: two halves of the wave change places while the ear hears the sound come
  // and go. The power of the wall only fades, so the light does not blink.
  s.run('fresh(1);units[0].strike(1,.9,.39,performance.now())')
  watch(400)
  const loud = [], swings = []
  watch(5000, ({level, swing}) => { loud.push(level); swings.push(swing) })
  assert(loud.some((v, i) => i && v > 1.02 * loud[i - 1]) && loud.some((v, i) => i && v < loud[i - 1]), 'the sound beats')
  assert(swings.every((v, i) => !i || v[0] <= swings[i - 1][0]), 'the power does not')
  const aside = swings.map(([all, , y]) => y / all)
  assert(Math.max(...aside) - Math.min(...aside) > .5, 'the fans breathe from place to place')
  // Singing: the hand goes all the way round and the fans go after it, a quarter of
  // a wave beside the pad.
  for (const first of [.2,2.4]) {
    s.run('fresh(1)')
    let angle = first, last, way = 0
    for (let i = 0; i < 70; i++) {
      s.run(`units[0].voice().rub(.8,.5,${angle})`)
      const seen = watch(64)
      if (i > 8) {
        assert(seen.contact > .1, 'the pad feeds the metal')
        assert(apart(crest(seen), angle + Math.PI / 4 - .17) < .2, `the crest ${crest(seen)} went astray at ${angle}`)
        if (last != null) way += Math.atan2(Math.sin(4 * (crest(seen) - last)), Math.cos(4 * (crest(seen) - last))) / 4
        last = crest(seen)
      }
      angle += .11
    }
    assert(way > 2 * Math.PI, 'a full circle: ' + way)
  }
  // A palm: the page goes on drawing until the water is flat, then it may rest.
  s.run('units[0].damp()')
  assert(s.run('units[0].stirring(performance.now())'), 'the water still moves')
  assert(!s.run('units[0].ringing(performance.now())'))
  let before = Infinity
  const {fan: grown} = s.run('look()')
  watch(500, ({fan}) => { assert(fan <= before + 1e-9); before = fan })
  assert(grown > .5 && before < .05 * grown, 'the ripples calm down first')
  watch(14000)
  assert(!s.run('units[0].stirring(performance.now())') && s.run('look().high') === 0, 'and the water rests')
  // The swell of a blow runs on as it would, the palm on the bronze cannot stop it.
  s.run('units[0].hit(1,1)')
  const struck = watch(200)
  s.run('units[0].damp()')
  const half = watch(300), end = watch(4000)
  assert(struck.high > 1e-3 && half.high > .3 * struck.high && end.high < .1 * struck.high, [struck.high,half.high,end.high].join())
  // A silent device stops the bowl and its water together.
  s.run('units[0].hit(1,1)')
  s.advance(300)
  s.run('look()')
  s.contexts[0].become('suspended')
  assert(s.run('units[0].pond.moving&&!units[0].stirring(performance.now())'), 'no endless frames without a clock')
}
// Nothing in the shaders turns the pattern. The metal gets shares of cos 4θ and
// sin 4θ, the ripples know neither time nor pad.
{
  const {liquid, metal, surface} = m.shaders
  const bare = code => code.replace(/\/\/[^\n]*/g, '')
  for (const [name, code] of Object.entries({liquid,metal,surface}))
    assert(!/\b(antinode|contrast|wake|stance|bessel)\b/.test(bare(code)), name)
  assert(/uniform vec3 sway;/.test(metal) && !/\bsway\b/.test(bare(surface).replace(/uniform[^;]+;/g, '')))
  const ripples = liquid.slice(liquid.indexOf('Ripples ripplesAt('), liquid.indexOf('float lens('))
  assert(ripples.length > 1500 && !/\b(time|phase|wind|tip|sway|contact|energy)\b/.test(ripples))
  // One surface for the height, the mirrors and the light on the floor.
  assert(/P\.y\+=pondAt\(P\.xz\)\.x/.test(surface) && (liquid.match(/pondAt\(/g) || []).length > 4)
}

// А6. Drops leave the four crests, fly along parabolas and land in the bowl.
const wave = (over = {}) => {
  const fill = over.fill ?? .76, water = m.waterY(fill)
  return {swing:[.9,.9 * Math.cos(1.6),.9 * Math.sin(1.6)],ripe:1,fill,water,wet:m.wetRadius(water),pour:[-.28,-.1],...over}
}
const airborne = spray => spray.flights.filter(d => d.size)
{
  const spray = new m.Spray(), w = wave(), sides = [0,0,0,0], seen = new Set()
  let most = 0, landed = 0, hops = 0
  const starts=[], tangents=[], radii=[], heights=[], pauses=[], angles=new Set()
  for (let t = 0; t < 12000; t += 16) {
    const n = spray.step(t, w, 0, 1, (x, z, push, late) => {
      landed++
      assert(Math.hypot(x, z) < w.wet && push > 0 && push < 1e-3 && late >= 0 && late < .017, 'where a drop falls ' + [x,z,push,late])
    }), flying = airborne(spray)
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
        if (d.hops) { hops++; continue }
        const r=Math.hypot(d.x,d.z)
        tangents.push((d.x*d.vz-d.z*d.vx)/r)
        radii.push(r/w.wet)
        heights.push(d.vy**2/(2*m.gravity))
        angles.add(Math.round(angle*180/Math.PI))
        starts.push(apart(angle,.4))
        if (pauses.at(-1)!==t) pauses.push(t)
        near(d.y, w.water, 1e-9, 'from the surface')
        sides[Math.round(((angle - .4) / (Math.PI / 2) + 8)) % 4]++
      }
    }
  }
  const range=a=>[Math.min(...a),Math.max(...a)].map(x=>+x.toFixed(4))
  const gaps=pauses.slice(1).map((t,i)=>t-pauses[i])
  assert(starts.filter(x=>x<.28).length>.85*starts.length && angles.size>120)
  assert(Math.min(...tangents)<-1 && Math.max(...tangents)>1 && Math.max(...gaps)>=80)
  assert(Math.min(...radii)<.75 && Math.max(...radii)>.95)
  assert(m.shaders.particles.includes('spray['+m.swarm+']') && 2*m.swarm+12<=256)
  console.log('12s spray', {starts:starts.length,angles:angles.size,sides,hops,landed,most,
    radius:range(radii),tangent:range(tangents),height:range(heights),gaps:range(gaps)})
  assert(most >= 6 && most <= m.swarm / 2, 'drops in the air: ' + most)
  assert(sides.every(n => n > 25), 'all four crests: ' + sides)
  assert(hops > 40 && landed > 200, `beads that dance ${hops} of ${landed}`)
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
  const swing = size => ({swing:[size ** 2,size ** 2 * Math.cos(1.6),size ** 2 * Math.sin(1.6)]})
  assert.equal(highest(swing(.55)), 0, 'a medium strike cannot spray the bowl')
  // A vanishing flight time used to stretch a drop across the entire view.
  // Walk through onset from below, including nearly flat ballistic arcs.
  const onset = new m.Spray()
  let thrown = 0
  for (let frame = 0; frame <= 160; frame++) {
    thrown += onset.step(frame*16, wave(swing(.55+frame*.001)), 0, 1)
    for (let i = 0; i < onset.count; i++)
      assert(Math.hypot(onset.fling[3*i],onset.fling[3*i+2]) <= .017501, 'unbounded horizontal streak')
  }
  assert(thrown > 0)
  assert.equal(highest(swing(.5)), 0, 'a quiet bowl keeps its water')
  assert.equal(highest({ripe:.5}), 0, 'no drops before the ripples')
  assert(highest(swing(.7)) < .5 * highest({}) && highest({fill:.2}) < .7 * highest({}))
  // Slow devices get fewer drops and the same picture.
  const few = new m.Spray()
  let count = 0
  for (let t = 0; t < 4000; t += 16) count = Math.max(count, few.step(t, w, 0, .6))
  assert(count > 0 && count <= m.swarm / 4)
}
// The crown around the stream. Turning it on and off never moves a drop that
// is already in the air.
for (const fill of [.08,.3,.76,1]) {
  const spray = new m.Spray(), w = wave({fill})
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
      if (last && d.age > last.age) assert(Math.hypot(...at.map((v, k) => v - last.at[k])) < .125, 'no jump')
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
// Begin filling or draining after a bead has already left the surface.
// Its velocity must not change until the exact descending intersection
// with the moving water, even between two slow display frames.
for(const rise of [-.42,0,.42])for(const fps of [30,60,144]){
  const spray=new m.Spray(),still=wave({ripe:0})
  spray.step(0,still,0,1)
  const d=spray.flights[0],v=3.7,start=.015
  Object.assign(d,{x:.1,z:.2,y:still.water,size:.012})
  spray.leap(d,v,.7,0,still.wet)
  spray.step(1000*start,still,0,1)
  const speed=Math.sqrt((v-rise)**2+2*m.gravity*start*rise)
  const due=(v-rise+speed)/m.gravity
  let hits=0
  for(let t=start+1/fps;t<.16;t+=1/fps){
    const water=still.water+rise*(t-start)
    spray.step(t*1000,{...still,water,wet:m.wetRadius(water)},0,1,(x,z,push,late)=>{
      hits++
      near(t-late,due,1e-10,'the bead lands on the moving level')
      near(x,.1+.7*due,1e-10,'horizontal reach')
      near(push,4.2*.012**3*speed,1e-12,'momentum relative to the surface')
    })
    if(spray.count){
      near(spray.drops[1],still.water+v*t-.5*m.gravity*t*t,1e-6,'unperturbed parabola')
      assert(spray.drops[1]>=water-1e-6)
    }
  }
  assert.equal(hits,1)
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
  // The water is long, its sum is enough to see any difference.
  const sum = list => list.reduce((s, v, i) => s + v * (1 + i % 97), 0)
  const flat = u => { const o = {}; for (const k in u) o[k] = u[k] instanceof m.Pond ? [sum(u[k].high),sum(u[k].fast),sum(u[k].fans),sum(u[k].chart[u[k].detail])] :
    ArrayBuffer.isView(u[k]) || Array.isArray(u[k]) ? [...u[k]] : u[k]; return o }
  const plain = f => JSON.stringify([flat(f.deck),...['trees','votive','flight','flags'].map(k => f[k] && flat(f[k])),
    f.bowls.map(q => q.map(([name, u, ...rest]) => [name,flat(u),...rest]))])
  const team = n => Array.from({length:n}, (_, i) => {
    const pose = new m.Mallet()
    pose.aim(1.3 - i, 0)
    return {i,pose,level:() => .9,
      sound:t => i < 2 ? {level:.9,peak:1,contact:.2,blows:t > 700 && t < 1700 ? [{at:.7,age:t / 1000 - .7,force:1,angle:i,inside:0,soft:.004}] : [],
        waves:[2,3,4,5,6].map(n => ({hz:150 * n,power:[1,Math.cos(t * .002 + i),Math.sin(t * .002 + i)].map(v => .8 * v / n ** 2)}))} : undefined}
  })
  const pool = new m.Frame(), one = team(3), two = team(3)
  let moved = 0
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
    moved += Math.abs(sum(one[0].pond.chart[+(n > 1)]))
    assert.equal(JSON.stringify({...s,camera:0}), before, 'the state is only read')
    const rods = a.bowls.flat().filter(([name]) => name === 'mallet')
    assert.equal(rods.length, 1)
    assert.equal(rods[0][1].shown, 1)
    assert.equal(a.deck.starts.filter((v,i) => i%4===3 && v).length, 1)
    // One call for all drops of a bowl, whatever their number.
    for (const queue of a.bowls) {
      const drops = queue.filter(([name, u]) => name === 'drops' && !u.jet)
      assert(drops.length <= 1 && drops.every(([, , mesh, copies]) => mesh === 'drops' && copies > 0 && copies <= m.swarm))
      assert(queue.length <= 6)
    }
  }
  assert(moved > 0, 'the water has moved meanwhile')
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
  // The water of a bowl goes to the card only when it has moved, and to the same place.
  const pond = new m.Pond(), sent = f => { const at = calls.length; f(); return calls.slice(at).map(([name]) => name).filter(n => /^tex(Sub)?Image/.test(n)) }
  pond.step(0, null, {water:.75,wet:.95});pond.paint(0)
  assert.deepEqual(sent(() => backend.soak(0, pond)), ['texImage2D','texImage2D'])
  assert.deepEqual(sent(() => backend.soak(0, pond)), [], 'still water is not sent again')
  pond.tap(.1, .2, .05, .001);pond.step(16, null, {water:.75,wet:.95});pond.paint(0)
  assert.deepEqual(sent(() => backend.soak(0, pond)), ['texSubImage2D','texSubImage2D'])
  pond.paint(1)
  assert.deepEqual(sent(() => backend.soak(0, pond)), ['texImage2D','texSubImage2D'], 'a chart of another size')
  assert.deepEqual(sent(() => backend.soak(1, pond)), ['texImage2D','texImage2D'], 'every bowl has its own')
  // Every texture that was made is either in use or released.
  const alive = new Set(made)
  for (const [name, tex] of calls) if (name === 'deleteTexture') alive.delete(tex)
  const used = new Set([...backend.atlas.filter(Boolean),backend.layer,...backend.skies.values(),...backend.basins.flatMap(b => [b.high,b.fans])])
  assert.deepEqual([alive.size,[...used].every(t => alive.has(t))], [used.size,true], 'no picture is lost')
  const drop = calls.filter(([n]) => n === 'drawElementsInstanced').length
  backend.draw('drops', {spray:[]}, 'drops', 9)
  assert.equal(calls.filter(([n]) => n === 'drawElementsInstanced').length, drop + 1)
  assert.equal(calls.findLast(([n]) => n === 'drawElementsInstanced')[5], 9)
  console.log('OK: water under the hand, drops, crown, 24 hours of light, passages, one frame, queue of programs, painted distance')
}).catch(error => { console.error(error); process.exit(1) })
