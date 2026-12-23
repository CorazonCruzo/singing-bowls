// Run with node checks/cymatics.test.cjs. The water of water.js against the laws
// it is made of: pace and calming of every swell, the smooth middle, the same water
// on every display, the threshold of the ripples, their still lattice, the light
// that is neither lost nor made, and the price of a frame.
'use strict'
const assert = require('node:assert/strict')
const vm = require('node:vm')
const {performance} = require('node:perf_hooks')
const {read} = require('./instrument.cjs')
const near = (a, b, eps, what = '') => assert(Math.abs(a - b) <= eps, `${what} ${a} != ${b}`)
const m = vm.runInNewContext(['water.js','materials.js','modes.js'].map(read).join(';\n') +
  `;({Pond,swells,stars,starSizes,fanChart,charts,moments,evenness,sharp,sweep,steepness,drive,closeUp,basin,tension,earth,viscosity,film,clinging,
    besselAt,eigenvalues,waveNumber,swingOf,calmingOf,depthOf,shaders,BowlState,planHit,planSong,planRub,shapes})`)
const full = {water:.225 + .69 * .76, wet:.955}, h = m.depthOf(full.water), radius = m.basin * full.wet
const silent = {level:0,blows:[]}

// The numbers of the laws, worked out by hand once more.
{
  near(m.besselAt(2.404825557695773, 1)[0], 0, 1e-12, 'a zero of J0')
  near(m.besselAt(1.8411837813406593, 2)[1], .5818652242815963, 1e-12, 'the top of J1')
  for (const [order, known] of [[0,3.8317059702],[1,1.8411837813],[2,3.0542369282],[4,5.3175531260]])
    near(m.eigenvalues(order, 12)[0], known, 1e-9, 'a wave that stands level at the wall')
  const g = 9.81, s = 7.28e-5
  for (const f of [108,146.83,288,528,1500]) for (const depth of [.0006,.004,.04]) {
    const k = m.waveNumber(f, depth), w2 = (Math.PI * f) ** 2
    near((g * k + s * k ** 3) * Math.tanh(k * depth) / w2, 1, 1e-9, 'the ripples swing at half of the tone')
  }
  // Millimetres from crest to crest for four notes.
  for (const [f, long] of [[108,5.58],[146.83,4.5],[288,2.83],[528,1.88]])
    near(2000 * Math.PI / m.waveNumber(f, h), long, .02, 'length')
  // The amount of water means nothing to a short wave until it is a mere film.
  near(m.waveNumber(288, .01) / m.waveNumber(288, .06), 1, .001)
  assert(m.waveNumber(288, .0002) > 1.2 * m.waveNumber(288, .06))
  assert(m.swells().length > 200 && m.swells().every(({a}) => a < 40))
}

// Every swell keeps its own time. One is raised and let go, its pace and its
// calming are read from the motion alone.
for (const [i, {m:order, a}] of m.swells().entries()) {
  if (i % 9) continue
  const pond = new m.Pond()
  pond.settle(full.water, full.wet)
  pond.nudge(i, 1e-3, 0, 0, 1)
  const at = [], d = .004, k = a / radius
  for (let n = 0; n < 1500; n++) { at.push(pond.high[2 * i]); pond.swells(d) }
  const cross = []
  for (let n = 1; n < at.length; n++) if (at[n - 1] > 0 !== at[n] > 0) cross.push(n - 1 + at[n - 1] / (at[n - 1] - at[n]))
  const period = 2 * d * (cross.at(-1) - cross[0]) / (cross.length - 1), w = 2 * Math.PI / period
  const law = Math.sqrt((9.81 * k + 7.28e-5 * k ** 3) * Math.tanh(k * h))
  const calm = 2e-6 * k * k + m.film * k * Math.sqrt(1e-6 * law / 8) + k * Math.sqrt(1e-6 * law / 2) / Math.sinh(2 * k * h) + m.clinging
  near(w / Math.sqrt(law ** 2 - calm ** 2), 1, .003, `the pace of ${order}, ${a}`)
  const span = Math.round((cross.at(-1) - cross[0]) / (cross.length - 1) * 2 * 6), top = from => Math.max(...at.slice(from, from + Math.ceil(period / d) + 1).map(Math.abs))
  if (calm * span * d < 8) near(Math.log(top(0) / top(span)) / (span * d) / calm, 1, .05, `the calming of ${order}, ${a}`)
}

// The same water at 30, 60 and 144 frames a second, however the blows fall between
// the frames, and after a pause of the page.
{
  const blows = [{at:.0137,angle:.3,force:1,inside:.4,soft:.003},{at:.4621,angle:2.2,force:.7,inside:0,soft:.016}]
  const film = (rate, end = 2) => {
    const pond = new m.Pond(), hear = t => ({...silent,blows:blows.filter(b => b.at * 1000 <= t && t / 1000 - b.at < 1).map(b => ({...b,age:t / 1000 - b.at}))})
    for (let n = 0; n <= end * rate; n++) pond.step(1000 * n / rate, hear, full)
    return pond
  }
  const [slow, usual, fast] = [30,60,144].map(rate => film(rate))
  assert(Math.max(...usual.high.map(Math.abs)) > 1e-3)
  for (let i = 0; i < slow.high.length; i++) {
    near(slow.high[i], fast.high[i], 1e-9, 'height');near(usual.high[i], fast.high[i], 1e-9, 'height')
    near(slow.fast[i], fast.fast[i], 1e-8, 'speed')
  }
  // A blow is heard once, no matter how many frames see it.
  const twice = film(60, .5), once = new m.Pond()
  assert(twice.heard === .4621)
  once.step(0, () => silent, full)
  once.step(500, t => ({...silent,blows:blows.map(b => ({...b,age:t / 1000 - b.at})).filter(b => b.age >= 0)}), full)
  for (let i = 0; i < once.high.length; i++) near(once.high[i], twice.high[i], 1e-9, 'one look or thirty')
  // The device was switched off and on, its clock starts from zero.
  once.step(9000, () => ({...silent,blows:[{...blows[0],at:.001,age:.01}]}), full)
  assert(once.heard === .001 && once.moving, 'a blow after a new start')
}

// The chart: one value in the middle, slopes that belong to the heights everywhere
// and across the middle too, and no water that comes from nowhere.
{
  const pond = new m.Pond()
  pond.step(0, () => ({...silent,blows:[{at:0,age:0,angle:.7,force:1,inside:.5,soft:.003}]}), full)
  for (let t = 16; t < 300; t += 16) pond.step(t, () => silent, {...full,flow:.4,pour:[-.28,-.1]})
  for (const detail of [0,1]) {
    const {around, rows} = m.charts[detail], out = pond.paint(detail), dr = full.wet / (rows - 1)
    const at = (r, j, q) => out[4 * (r * around + (j + around) % around) + q]
    let volume = 0, high = 0, steep = 0, off = 0, bent = 0, wrong = 0
    for (let j = 0; j < around; j++) for (let q = 0; q < 4; q++) near(at(0, j, q), at(0, 0, q), 1e-7, 'the middle has one value')
    for (let r = 0; r < rows; r++) for (let j = 0; j < around; j++) {
      const a = 2 * Math.PI * j / around, R = r * dr
      volume += at(r, j, 0) * R; high += Math.abs(at(r, j, 0)) * R
      if (r < 1 || r > rows - 2) continue
      // Through the middle: the row -1 is the row 1 on the other side.
      const inner = r === 1 ? at(0, 0, 0) : at(r - 1, j, 0)
      const out1 = (at(r + 1, j, 0) - inner) / (2 * dr), side = (at(r, j + 1, 0) - at(r, j - 1, 0)) / (4 * Math.PI / around * R)
      const gx = out1 * Math.cos(a) - side * Math.sin(a), gz = out1 * Math.sin(a) + side * Math.cos(a)
      off = Math.max(off, Math.hypot(gx - at(r, j, 1), gz - at(r, j, 2))); steep = Math.max(steep, Math.hypot(at(r, j, 1), at(r, j, 2)))
      if (r < 4 || detail) continue
      const flux = ((at(r + 1, j, 1) - at(r - 1, j, 1)) * Math.cos(a) + (at(r + 1, j, 2) - at(r - 1, j, 2)) * Math.sin(a)) / (2 * dr) +
        (-(at(r, j + 1, 1) - at(r, j - 1, 1)) * Math.sin(a) + (at(r, j + 1, 2) - at(r, j - 1, 2)) * Math.cos(a)) / (4 * Math.PI / around * R)
      wrong += (flux - at(r, j, 3)) ** 2; bent += at(r, j, 3) ** 2
    }
    assert(steep > .02 && off < .12 * steep, `slopes ${off} of ${steep}`)
    if (!detail) assert(Math.sqrt(wrong / bent) < .06, 'curvature ' + Math.sqrt(wrong / bent))
    assert(Math.abs(volume) < .004 * high, 'the water keeps its volume ' + volume / high)
  }
}

// A drop raises a ring that runs outwards. The wall hears of it later.
{
  const pond = new m.Pond()
  pond.settle(full.water, full.wet)
  pond.tap(0, 0, .05, .001)
  const {around, rows} = m.charts[0], steep = row => { const o = pond.paint(0), at = 4 * row * around; return Math.hypot(o[at + 1], o[at + 2]) }
  pond.swells(.05)
  const soon = [steep(8), steep(rows - 6)]
  for (let i = 0; i < 6; i++) pond.swells(.05)
  assert(soon[0] > 20 * soon[1] && steep(rows - 6) > 5 * soon[1], 'the ring runs')
}

// The ripples. Below the threshold there is only what every wall makes at its foot,
// above it they grow e-fold after e-fold, first at the wall. Without the sound they
// calm down as the law says.
const ring = (f, size, angle = 0, shape = 0) => () => ({...silent,level:size,waves:m.starSizes.map((_, j) => ({hz:f * [1,2.7,5,8,11][j],
  power:j === shape ? [size ** 2,size ** 2 * Math.cos(2 * (j + 2) * angle),size ** 2 * Math.sin(2 * (j + 2) * angle)] : [0,0,0]}))})
const {sector, rows} = m.fanChart, fan = (pond, j, r, s) => pond.fans[(j * rows + r) * sector + s]
{
  const run = (size, ms, f = 146.83, pond = new m.Pond(), from = 0) => { for (let t = from; t <= from + ms; t += 16) pond.step(t, ring(f, size), full); return pond }
  const quiet = run(.5 / m.drive, 3000), loud = run(1, 3000)
  assert(Math.max(...quiet.fans) < .12, 'under the threshold ' + Math.max(...quiet.fans))
  near(fan(loud, 0, rows - 1, 0), Math.sqrt((m.drive - 1) / (m.drive + 2)), .02, 'grown')
  assert(fan(loud, 0, 3, 0) < .05, 'the middle over the lotus stays calm')
  // Between two crests of the rim nothing moves and nothing grows.
  assert(fan(loud, 0, rows - 1, sector / 2) < .08, 'a quiet node')
  const early = run(1, 90), late = run(1, 700)
  assert(fan(early, 0, rows - 1, 0) > 4 * fan(early, 0, 14, 0) && fan(late, 0, 14, 0) > .5, 'from the wall inwards')
  const k = m.waveNumber(146.83, h), calm = m.calmingOf(k, Math.PI * 146.83, h), start = fan(loud, 0, rows - 1, 0)
  for (let t = 3016; t <= 3016 + 160; t += 16) loud.step(t, () => silent, full)
  near(fan(loud, 0, rows - 1, 0) / start / Math.exp(-calm * .184), 1, .02, 'the ripples calm down by themselves')
}

// Two strikes make one figure of the fundamental, four fans and never eight. Their
// place is the sum of both, and no strike, hand or hour moves the lattice.
{
  const looks = new Set(), crests = new Set()
  for (const [one, two] of [[0,.7],[.4,2.1],[-1,.2]]) {
    const bowl = new m.BowlState(0, 146.83, {count:1,model:2,tool:1,amount:.76}), pond = new m.Pond()
    bowl.add(m.planHit(bowl, 0, {r:1,force:.9,angle:one}));bowl.add(m.planHit(bowl, .45, {r:1,force:1,angle:two}))
    for (let t = 0; t <= 1200; t += 16) {
      pond.step(t, t => bowl.read(t / 1000), full)
      if (t < 700 || t % 80) continue
      const row = Array.from({length:sector}, (_, s) => fan(pond, 0, rows - 2, s)), top = Math.max(...row)
      const tops = row.filter((v, s) => v > row[(s + 1) % sector] && v >= row[(s + sector - 1) % sector])
      assert(tops.length <= 1 || Math.max(...row) - Math.min(...row) < .02 * top, 'one crest in every quarter')
      crests.add(row.indexOf(top)); looks.add(JSON.stringify([...pond.lace()].map(v => +v.toFixed(5))))
    }
  }
  assert(crests.size > 2, 'the fans follow the metal')
  assert.equal(looks.size, 1, 'the lattice does not')
  // In the shader a ripple knows its place and the pitch, nothing else.
  const {liquid} = m.shaders, lattice = liquid.slice(liquid.indexOf('void wave('), liquid.indexOf('float lens('))
  assert(lattice.length > 2000 && !/\b(time|phase|wind|tip|handle|contact|sway|energy)\b/.test(lattice))
  assert.equal(lattice.match(/ wave\(vec2\(/g).length, m.stars.flat().length)
  assert(!/\b(time|phase)\b/.test(liquid.slice(liquid.indexOf('void main'))), 'water at rest is a mirror, it does not tremble')
}
// A singing rim has its crests a quarter of a wave beside the pad. The fans go round
// after the hand, the lattice under them stays.
{
  const bowl = new m.BowlState(0, 288, {count:1,model:2,tool:1,amount:.76}), pond = new m.Pond(), turn = 1.6
  bowl.add(m.planSong(bowl, 0))
  for (let i = 0; i < 100; i++) bowl.rub(m.planRub(bowl, bowl.song, i * .05, {force:.8,speed:.6,angle:turn * i * .05}))
  let way = 0, last
  for (let t = 0; t < 4900; t += 16) {
    pond.step(t, t => bowl.read(t / 1000), full)
    if (t < 1000) continue
    let x = 0, y = 0
    for (let s = 0; s < sector; s++) { const v = fan(pond, 0, rows - 4, s); x += v * Math.cos(2 * Math.PI * s / sector); y += v * Math.sin(2 * Math.PI * s / sector) }
    const crest = Math.atan2(y, x)
    if (last != null) way += Math.atan2(Math.sin(crest - last), Math.cos(crest - last))
    last = crest
    const behind = Math.atan2(Math.sin(4 * turn * t / 1000 + Math.PI - crest), Math.cos(4 * turn * t / 1000 + Math.PI - crest))
    assert(behind > 0 && behind < 1.6, 'a heavy follower ' + behind)
  }
  near(way / (4 * turn * 3.9), 1, .05, 'round with the hand')
}

// Silence. The water comes to rest, the chart is exactly flat and stays as it is.
{
  const pond = new m.Pond()
  pond.step(0, () => silent, full)
  assert(!pond.moving && pond.paint(0).every(v => v === 0))
  pond.step(16, ring(146.83, .8), full)
  for (let t = 32; t < 700; t += 16) pond.step(t, t => ({...ring(146.83, .8)(),blows:[{at:.02,age:t / 1000 - .02,force:1,angle:1,inside:0,soft:.003}].filter(b => b.age > 0)}), full)
  assert(pond.moving && pond.paint(0).some(v => Math.abs(v) > .01))
  let end = 700
  while (pond.moving && end < 30000) pond.step(end += 16, () => silent, full)
  assert(end > 2000 && end < 15000, 'at rest after ' + end)
  const {version} = (pond.paint(0), pond)
  for (let i = 0; i < 20; i++) { pond.step(end += 16, () => silent, full); assert(pond.paint(0).every(v => v === 0)) }
  assert(pond.version === version && pond.fans.every(v => v === 0), 'nothing to send to the card')
  // No water at all, and water that comes and goes.
  for (const state of [{water:.225,wet:0},{water:.23,wet:.34},{water:.915,wet:.96},full]) {
    for (let i = 0; i < 30; i++) pond.step(end += 16, ring(528, 1), {...state,flow:.7,pour:[-.28,-.1]})
    assert([...pond.paint(0),...pond.fans].every(Number.isFinite))
  }
  for (const t of [end,end - 50,end + 9e6]) pond.step(t, ring(528, 1), full)
  assert([...pond.paint(0)].every(Number.isFinite), 'a clock that jumps')
}

// The light on the floor, the same sum as `lens` in the shader. Its mean is what the
// table says, so after the division every figure costs as much light as it gives.
{
  const c = m.moments()
  for (const row of c) {
    const mean = p => row.reduce((s, v) => s + v ** p, 0) / 4
    near(mean(1), 0, 1e-12);near(mean(2), .5, 1e-12);near(mean(3), 0, 1e-12);near(mean(4), .375, 1e-12);near(mean(6), .3125, 1e-12)
  }
  for (let i = 0; i < 5; i++) for (let j = 0; j < i; j++) near(c[i].reduce((s, v, k) => s + v * c[j][k], 0) / 2, 0, i < 3 ? .36 : .71, 'mixed moments')
  // `powers` holds the root mean square bend of every shape, `side` the place between two crests.
  const light = (powers, side, x, z) => {
    let speed = 0
    const bends = powers.map((power, j) => {
      const b = [0,0,0], shares = m.stars[j].map(w => 1 + side * w[2]), total = shares.reduce((s, w) => s + w * w, 0)
      m.stars[j].forEach(([u, v], i) => {
        const s = -power * Math.sqrt(2 / total) * shares[i] * Math.cos((1 + 1.7 * j) * (u * x + v * z))
        b[0] += s * u * u; b[1] += s * v * v; b[2] += s * u * v
      })
      speed += (b[0] + b[1]) ** 2
      return b
    })
    let sum = 0
    for (let i = 0; i < 4; i++) {
      let xx = 1, zz = 1, xz = 0
      bends.forEach((b, j) => { xx += b[0] * c[j][i]; zz += b[1] * c[j][i]; xz += b[2] * c[j][i] })
      sum += .25 / Math.sqrt((xx * zz - xz * xz) ** 2 + m.sharp ** 2 + m.sweep ** 2 * speed)
    }
    const all = Math.hypot(...powers), at = Math.min(30.99, 32 * all / (1 + all)), i = Math.floor(at)
    const mean = m.evenness[i].map((v, n) => v + (m.evenness[i + 1][n] - v) * (at - i)), four = powers.map((p, j) => m.stars[j].length === 4 ? p * p : 0)
    const share = four.reduce((s, p) => s + p, 0) / (all * all || 1), pure = 2 * four[0] * side / (four.reduce((s, p) => s + p, 0) || 1)
    const [low, high, part] = pure < 1 ? [mean[0],mean[1],pure] : [mean[1],mean[2],pure - 1]
    return sum / (mean[3] + (low + (high - low) * part - mean[3]) * share)
  }
  const look = (powers, side) => {
    let mean = 0, top = 0, low = 9
    const count = 40000
    for (let n = 0; n < count; n++) {
      const v = light(powers, side, n * .754877666 % 1 * 600, n * .569840291 % 1 * 600)
      mean += v / count; top = Math.max(top, v); low = Math.min(low, v)
    }
    return {mean,top,low}
  }
  near(look([0,0,0,0,0], 0).mean, 1, .01, 'still water')
  for (const power of [.2,.5,.8,1.1,1.5,2,3,5]) for (const side of [0,.3,.5,.8,1]) near(look([power], side).mean, 1, .03, `power ${power}, side ${side}`)
  for (const j of [1,2,3,4]) for (const power of [.4,.9,1.4]) near(look(Array.from({length:j + 1}, (_, i) => i === j ? power : 0), .5).mean, 1, .05, `shape ${j}, power ${power}`)
  for (const mixed of [[.8,.5,.2],[1,.8,.4,.2,.1],[.4,.4,.4,.4,.4]]) near(look(mixed, .4).mean, 1, .05, 'all shapes at once')
  // Weak ripples only shade the floor, grown ones draw thin bright lines on it.
  const weak = look([.4], 1), {top, low} = look([1.6], 1)
  assert(weak.top < 1.2 && weak.low > .85, `soft shades ${weak.top} ${weak.low}`)
  assert(top > 3 && low < .55, `bright lines and dark fields ${top} ${low}`)
}

// The price. One bowl with the fine chart and three with the plain one, everything
// ringing, water pouring.
const cost = (count, detail) => {
  const ponds = Array.from({length:count}, () => new m.Pond()), bowls = ponds.map((_, i) => {
    const b = new m.BowlState(i, [146.83,288,528][i], {count:1,model:2,tool:1,amount:.76})
    for (let k = 0; k < 12; k++) b.add(m.planHit(b, k * .5, {r:1,force:1,angle:k}))
    return b
  })
  let spent = 0
  for (let n = 0; n < 360; n++) {
    const began = performance.now()
    ponds.forEach((pond, i) => { pond.step(n * 1000 / 60, t => bowls[i].read(t / 1000), {...full,flow:.5,pour:[-.28,-.1]}); pond.paint(detail); pond.lace() })
    if (n >= 60) spent += performance.now() - began
  }
  return spent / 300
}
const [one, three] = [cost(1, 0), cost(3, 1)]
assert(one < 8 && three < 16, `ms for a frame: ${one}, ${three}`)
console.log(`OK: waves by their laws, every display, a smooth middle, threshold, still lattice, fans, rest, even light; ${one.toFixed(2)} ms for one bowl, ${three.toFixed(2)} ms for three`)
