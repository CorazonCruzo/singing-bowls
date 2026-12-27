// Run with node checks/cymatics.test.cjs. The water of water.js against the laws
// it is made of: pace and calming of every swell, the smooth middle, the same water
// on every display, the threshold of the ripples, the incoming train and circular carriers, the light
// that is neither lost nor made, and the price of a frame.
'use strict'
const assert = require('node:assert/strict')
const vm = require('node:vm')
const {performance} = require('node:perf_hooks')
const {read} = require('./instrument.cjs')
const near = (a, b, eps, what = '') => assert(Math.abs(a - b) <= eps, `${what} ${a} != ${b}`)
const m = vm.runInNewContext(['water.js','materials.js','modes.js'].map(read).join(';\n') +
  `;({Pond,swells,offsets,orders,fanChart,charts,moments,sharp,sweep,steepness,drive,closeUp,basin,tension,earth,viscosity,film,clinging,
    besselAt,eigenvalues,waveNumber,swingOf,calmingOf,depthOf,shaders,BowlState,planHit,planSong,planRub,shapes,
    pressureTable,radialAt,terms,beadCount,beadK})`)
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
      const area = R * (r === rows - 1 ? .5 : 1)
      volume += at(r, j, 0) * area; high += Math.abs(at(r, j, 0)) * area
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

// A moving point of impact can fall anywhere between pressure rows.
// Compare the expansion with independent Miller evaluations, including
// both sides of the row boundaries and the low orders at the centre.
{
  const table=m.pressureTable(), list=m.swells(), last=m.fanChart.rows-1
  let error=0
  for(let i=0;i<list.length;i++){
    const {m:n,a}=list[i]
    for(let j=0;j<=last*4;j++){
      const row=Math.round(j/4), x=j*a/(4*last)
      const v=m.radialAt(table,(row*list.length+i)*m.terms,x-a*row/last)
      error=Math.max(error,Math.abs(v-m.besselAt(x,n)[n]))
    }
  }
  assert(error<1e-10, 'drop pressure '+error)
  const p=new m.Pond()
  p.settle(full.water,full.wet)
  const k=m.beadK, speed=(m.swingOf(k+.01,h)-m.swingOf(k-.01,h))/.02/m.basin
  p.land(.52,-.13,4e-5,.008)
  assert(p.impacts===1&&p.rings[3]>0&&p.fast.some(v=>v!==0))
  near(p.rings[2],speed*.008,1e-7,'distance during the remainder of the frame')
  p.step(0,()=>silent,full);p.step(40,()=>silent,full)
  near(p.rings[2],speed*.048,1e-6,'spreading ring')
  for(let i=0;i<=m.beadCount;i++)p.land(.5,i/100,4e-5,0)
  assert.equal(p.impacts,m.beadCount)
  near(p.rings[1],.01,1e-8,'retain the latest landings')
  p.spread(.5/speed)
  assert(!p.impacts&&p.rings.every(v=>v===0))
  p.land(.3,.1,1e-4,0);p.hush()
  assert(!p.impacts&&!p.moving&&p.rings.every(v=>v===0))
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
const ring = (f, size, angle = 0, shape = 0) => () => ({...silent,level:size,waves:m.orders.map((_, j) => ({hz:f * [1,2.7,5,8,11][j],
  power:j === shape ? [size ** 2,size ** 2 * Math.cos(2 * (j + 2) * angle),size ** 2 * Math.sin(2 * (j + 2) * angle)] : [0,0,0]}))})
const {sector, rows} = m.fanChart, fan = (pond, j, r, s) => pond.fans[(j * rows + r) * sector + s]
{
  const run = (size, ms, f = 146.83, pond = new m.Pond(), from = 0) => { for (let t = from; t <= from + ms; t += 16) pond.step(t, ring(f, size), full); return pond }
  const quiet = run(.5 / m.drive, 3000), loud = run(1, 3000)
  quiet.lace(); loud.lace()
  assert.equal(quiet.radiating,0)
  assert.equal(loud.radiating,1)
  assert(loud.cross[0]>0&&loud.cross.slice(0,sector).every(v=>v===loud.cross[0]),'no angular seam at the focus')
  assert(Math.max(...quiet.fans) === 0, 'under the threshold ' + Math.max(...quiet.fans))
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

// Launch a short packet at the rim only. Its nonlinear angular profile and
// group delay must survive independently of the instantaneous local fans.
{
  const p=new m.Pond(), tone=p.tones[0], f=146.83, r=14, i=r*sector
  p.settle(full.water,full.wet);p.tune(tone,0,f,tone)
  const k=tone.k, speed=(m.swingOf(k+.01,h)-m.swingOf(k-.01,h))/.02
  near(tone.arrival[r],radius*(1-r/(rows-1))/speed,1e-9,'subharmonic group delay')
  assert(tone.arrival[r]>tone.delay[r])
  p.fans.fill(.77,(rows-1)*sector,rows*sector)
  const wait=tone.arrival[r],dt=wait/40
  p.incoming(tone,0,dt,1,1,0,1)
  const peak=p.cross[(rows-1)*sector]-.16*.77
  p.fans.fill(0)
  for(let j=1;j<=39;j++)p.incoming(tone,0,dt,0,0,0,1)
  assert.equal(p.cross[i],0,'the nonlinear packet cannot outrun its group velocity')
  p.incoming(tone,0,dt*1.01,0,0,0,1)
  near(p.cross[i],peak*tone.spread[r]*Math.sqrt(.99),1e-6,'retarded nonlinear crest')
  assert(p.cross[i+sector/4]>.3*p.cross[i]&&p.cross[i+sector/2]===0,'the node is still a node')
  p.lace();assert.equal(p.radiating,1,'rays survive release')
}

// The wall can sound and fall silent entirely between displayed frames.
// Every substep contributes to both retarded maps, even when only the last
// one is sampled across the disc. Compare 16 ms and 64 ms displays.
{
  const fast=new m.Pond(), slow=new m.Pond()
  const hear=t=>ring(146.83,t>=630 ? 0 : t%128===16 ? .97 : .042,t*.0027)()
  for(let t=0;t<=896;t+=16){
    fast.step(t,hear,full)
    if(t%64)continue
    slow.step(t,hear,full)
    assert.deepEqual(slow.fans,fast.fans,'the growth law runs at every step')
    assert.deepEqual(slow.envelopes,fast.envelopes,'wall packets survive between frames')
    if(t===64){
      const pulse=Math.max(...slow.travel.slice(15*sector,16*sector))
      const wall=Math.max(...slow.travel.slice((rows-1)*sector,rows*sector))
      assert(pulse>.09&&wall<.04,'strong pulse inside after the wall went quiet')
    }
  }
  assert(!slow.travel.some(v=>v>0),'no stale wave train after the last pulse')
}

// Parseval on the disc, integrated for two seconds. Include the return itself
// (2 ms samples) and all the radial roots of m=1, including their interference.
{
  const list = m.swells(), atWall = list.map(({a,m:n}) => n === 1 ? m.besselAt(a, 1)[1] : 0)
  for (const soft of [.002,.006,.0112]) {
    const p = new m.Pond()
    p.settle(full.water, full.wet)
    p.kick({force:1, angle:.4, soft}, 0)
    let total = 0, slosh = 0, peak = 0
    for (let frame = 0; frame <= 1000; frame++) {
      let x = 0, z = 0
      for (let i = 0; i < list.length; i++) {
        const c = p.high[2*i], s = p.high[2*i+1], variance = list[i].share*(c*c+s*s)
        total += variance
        if (list[i].m === 1) { slosh += variance; x += c*atWall[i]; z += s*atWall[i] }
      }
      peak = Math.max(peak, 1000*m.basin*Math.hypot(x,z))
      p.swells(.002)
    }
    assert(slosh/total < .15 && peak < .25, 'excessive slosh')
    console.log('m=1', soft, (100*slosh/total).toFixed(4)+'%', peak.toFixed(4)+' mm')
  }
}

const strike = (force, tool, angle = .36, f = 146.83, pulse = 1, end = .22) => {
  const b = new m.BowlState(f<200?0:f<400?1:2, f, {count:1,model:2,tool,amount:.76,pulse})
  b.add(m.planHit(b, 0, {force, angle, r:1}))
  const p = new m.Pond(), hear = t => b.read(t/1000)
  for (let i = 0; i < end*60; i++) p.step(i*1000/60, hear, full)
  p.step(end*1000, hear, full)
  return p
}
const highest = (p,j) => Math.max(...p.fans.subarray(j*rows*sector,(j+1)*rows*sector))
const variance = p => m.orders.map((_,j) => {
  let sum = 0
  for (let r = 1; r < rows; r++) for (let s = 0; s < sector; s++)
    sum += r*(m.steepness[j]*fan(p,j,r,s))**2
  return sum
})
{
  for (const f of [108,146.83,288,528]) {
    for (const tool of [0,1,2]) {
      const quiet = strike(.2,tool,.36,f)
      assert(quiet.fans.every(v => v === 0) && Math.max(...quiet.travel) > .02)
    }
    const wood = strike(1,1,.36,f,1,.05)
    for (const j of [1,2,3]) assert(highest(wood,j) > .1, 'missing overtone '+(j+2)+' at '+f)
    const medium = strike(.55,0,.36,f), strong = strike(1,0,.36,f)
    assert(highest(medium,0) > .2 && highest(medium,0) < .7 && highest(strong,0) > .75)
    assert(variance(strong)[0] > 3*variance(medium)[0])
    const {wall,speed,loss,attenuation,delay} = strong.tones[0]
    near(m.swingOf(wall,h), 2*Math.PI*f, 1e-7, 'wall frequency')
    near(speed, (m.swingOf(wall+.01,h)-m.swingOf(wall-.01,h))/.02, 1e-7, 'group velocity')
    near(attenuation[16]*Math.sqrt(16/23), Math.exp(-loss*radius*(7/23)/speed), 1e-7)
    const centre = strong.travel.slice(0,sector)
    assert(centre[0]>0 && centre.every(x=>x===centre[0]))
    near(attenuation[0]*Math.sqrt(.10), Math.exp(-loss*delay[0]), 1e-8)
    const fixed = new Set()
    for(let frame=0;frame<12;frame++)fixed.add(JSON.stringify([...strike(1,0,.36,f,1,(12+frame)/60).lace()]))
    assert.equal(fixed.size,1,'no carrier drift at 60 Hz')
    console.log('centre',f,centre[0],delay[0],fixed.size)
    const packet = strike(.2,0,.36,f,1,delay[12]*.75)
    assert(packet.travel[12*sector] === 0 && packet.travel[23*sector] > 0, 'causal front')
  }
  // As the depth rises, the wall drives a wider band even at fixed radius.
  const pumpAt = water => {
    const p = new m.Pond()
    for (let i = 0; i <= 40; i++) p.step(16*i,ring(146.83,1),{water,wet:full.wet})
    return fan(p,0,14,0)
  }
  assert(pumpAt(.27) < .01 && pumpAt(.915) > .5)
  assert(strike(1,0,0,108).tones[0].range > 3*strike(1,0,0,528).tones[0].range)
  for (const t of [.15,.22,.35,.5]) {
    const tools = [2,0,1].map(tool => strike(1,tool,.36,146.83,1,t))
    const upper = tools.map(p => {
      const [base,...rest] = variance(p), sum = rest.reduce((a,b) => a+b,0)
      return sum/(base+sum)
    })
    console.log('upper slope variance', t, upper.map(v => v.toFixed(4)))
    assert(upper[0] < .05 && upper[1] > upper[0]+.025 && upper[2] > upper[1]+.09)
    if (t <= .22) for (const j of [1,2,3]) assert(highest(tools[2],j) > .3)
    assert(highest(tools[0],2) === 0 && highest(tools[0],3) === 0)
  }
  assert(highest(strike(1,1,.36,146.83,1,1.2),3) < .01, 'attack subsides')
}

// With an unsplit doublet a rotation is a circular shift of BOTH sampled
// envelopes and a rotation of the Cartesian gradient. Test the shader input
// including the azimuthal carrier at every radius and every angular bin.
{
  const first = strike(1,1,0,146.83,0), chart = first.paint(), {around} = m.charts[0]
  for (const step of [1,2,3]) {
    const angle = step*Math.PI/8, p = strike(1,1,angle,146.83,0), moved = p.paint()
    for (let i = 0; i < chart.length; i+=4) {
      const j = i-i%(4*around)+(i+4*step*around/16)%(4*around)
      near(moved[j],chart[i],1e-7)
      near(moved[j+1],chart[i+1]*Math.cos(angle)-chart[i+2]*Math.sin(angle),1e-6)
      near(moved[j+2],chart[i+2]*Math.cos(angle)+chart[i+1]*Math.sin(angle),1e-6)
    }
    const lace = p.lace()
    for (const [j,n] of m.orders.entries()) {
      const order = n*Math.max(1,Math.round(.43*full.wet*lace[4*j]/n))
      assert.equal(lace[4*j+2],order)
      for (let r = 0; r < rows; r++) for (let s = 0; s < sector; s++) {
        const a = s*Math.PI/(sector*n), b = a+angle-lace[4*j+3]
        near(Math.cos(order*b),Math.cos(order*a),1e-5,'curved carrier')
        const i = (j*rows+r)*sector, k = (s+step*sector*n/8)%sector
        near(fan(p,j,r,k),fan(first,j,r,s),1e-6,'standing wave')
        near(p.cross[i+k],first.cross[i+s],1e-6,'radiated cross waves')
        near(p.travel[i+k],first.travel[i+s],1e-6,'incoming wave')
      }
    }
  }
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
      crests.add(row.indexOf(top)); looks.add(JSON.stringify([...pond.lace()].filter((v,i) => i%4 < 2)))
      near(pond.origin, one, 1e-8)
    }
  }
  assert(crests.size > 2, 'the fans follow the metal')
  assert.equal(looks.size, 1, 'the lattice does not')
  // No carrier follows the rendering clock.
  const {liquid} = m.shaders, lattice = liquid.slice(liquid.indexOf('void wave('), liquid.indexOf('float lens('))
  assert(lattice.length > 2000 && !/\b(time|phase|wind|tip|handle|contact|sway|energy)\b/.test(lattice))
  assert(lattice.includes('m*(a-spec.w)') && lattice.includes('run=m*angle-path') && !/dot\(e,p\)|normalize\(now.full/.test(liquid))
  assert(lattice.includes('uv+bearing') && lattice.includes('uv-bearing') && lattice.includes('path+kr-wall'),
    'oblique arrivals have separate origins and a longer flight time')
  assert(!/\b(time|phase)\b/.test(liquid.slice(liquid.indexOf('void main'))), 'water at rest is a mirror, it does not tremble')
}
// A singing rim has its crests a quarter of a wave beside the pad. The fans go round
// after the hand, the lattice under them stays.
{
  const bowl = new m.BowlState(0, 288, {count:1,model:2,tool:1,amount:.76}), pond = new m.Pond(), turn = 1.6
  bowl.add(m.planSong(bowl, 0))
  for (let i = 0; i < 100; i++) bowl.rub(m.planRub(bowl, bowl.song, i * .05, {force:.8,speed:.6,angle:turn * i * .05}))
  let way = 0, last, origin
  for (let t = 0; t < 4900; t += 16) {
    pond.step(t, t => bowl.read(t / 1000), full)
    if (t < 1000) continue
    origin ??= pond.lace()[3]
    near(pond.lace()[3], origin, 1e-7, 'the carrier does not rotate with the hand')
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
  assert(pond.version === version && pond.envelopes.every(v => v === 0), 'nothing to send to the card')
  // No water at all, and water that comes and goes.
  for (const state of [{water:.225,wet:0},{water:.23,wet:.34},{water:.915,wet:.96},full]) {
    for (let i = 0; i < 30; i++) pond.step(end += 16, ring(528, 1), {...state,flow:.7,pour:[-.28,-.1]})
    assert([...pond.paint(0),...pond.envelopes].every(Number.isFinite))
  }
  for (const t of [end,end - 50,end + 9e6]) pond.step(t, ring(528, 1), full)
  assert([...pond.paint(0)].every(Number.isFinite), 'a clock that jumps')
}

// The light on the floor, the same sum as `lens` in the shader. Average over a wide
// area for several angles of incidence, amplitudes and mixtures.
{
  const c = m.moments()
  for (const row of c) {
    const mean = p => row.reduce((s, v) => s + v ** p, 0) / 4
    near(mean(1), 0, 1e-12);near(mean(2), .5, 1e-12);near(mean(3), 0, 1e-12);near(mean(4), .375, 1e-12);near(mean(6), .3125, 1e-12)
  }
  for (let i = 0; i < 5; i++) for (let j = 0; j < i; j++) near(c[i].reduce((s, v, k) => s + v * c[j][k], 0) / 2, 0, i < 3 ? .36 : .71, 'mixed moments')
  // Local ray directions near the wall. Two oppositely oblique waves with
  // the radial family, plus a travelling train at the wall frequency.
  // Sample independent positions over many wavelengths, not just the eight
  // normalisation points. The spread of flux matters as much as the mean.
  const light = (powers, across, wall = 0, nearRim = false) => {
    let mean = 0, top = 0, low = Infinity
    const count = 8192, H = new Float64Array(24), radial = Math.sqrt(1-across**2)
    const add = (amp, x, z, turn, pace, shift) => {
      const a = -amp*Math.cos(turn), b = amp*Math.sin(turn)
      for (let i = 0; i < 4; i++) {
        const h = a*pace[i]+b*(shift?.[i]||0), q = b*pace[i]-a*(shift?.[i]||0)
        H[i] += h*x*x; H[i+4] += h*z*z; H[i+8] += h*x*z
        H[i+12] += q*x*x; H[i+16] += q*z*z; H[i+20] += q*x*z
      }
    }
    for (let n = 0; n < count; n++) {
      H.fill(0)
      const r = (n*.754877666%1)*2400, arc = (n*.569840291%1)*2400
      for (let j = 0; j < powers.length; j++) {
        if (!powers[j]) continue
        const k = (1+1.7*j)**(2/3), p = powers[j]
        if(nearRim){
          // Two neighbouring angular orders, delayed unequally on the two sides.
          const oblique=Math.sqrt(1-4*across*across)
          add(.83*p*Math.sqrt(.26),-1,0,-k*r,c[j])
          for(const side of [-1,1]){
            add(.76*p*(side<0?.66:1),radial,side*across,k*(radial*r+side*across*arc)+(side<0?.78:0),c[j])
            add(.78*p*(side<0?1:.47),oblique,2*side*across,k*(oblique*r+2*side*across*arc)+(side>0?.52:0),c[j])
          }
        }else{
          add(p*Math.sqrt(.3),-1,0,-k*r,c[j])
          for (const side of [-1,1]) add(p*Math.sqrt(.85),radial,side*across,k*(radial*r+side*across*arc),c[j])
        }
      }
      if (wall) add(wall,-1,0,-r*1.59,[1,0,-1,0],[0,1,0,-1])
      let total = 0, here = 0
      for (let j = 0; j < m.offsets.length; j++) {
        const [u,v] = m.offsets[j]
        let flux = 0
        for (let i = 0; i < 4; i++) {
          const x = u*H[i]+v*H[i+12], z = u*H[i+4]+v*H[i+16], y = u*H[i+8]+v*H[i+20]
          flux += .25/Math.sqrt(((1+x)*(1+z)-y*y)**2+m.sharp**2+(m.sweep*(x+z))**2)
        }
        if (!j) here = flux
        total += flux
      }
      const value = 8*here/total/Math.sqrt(1+m.sharp**2)
      mean += value/count; top = Math.max(top,value); low = Math.min(low,value)
    }
    return {mean,top,low}
  }
  let min = 1, max = 0
  const check = (...args) => {
    const v = light(...args)
    min = Math.min(min,v.mean); max = Math.max(max,v.mean)
    near(v.mean,1,.03,'light '+args)
    return v
  }
  near(check([0],0).mean,1,.01,'still')
  for (const power of [.2,.5,.8,1.1,1.5,2,3,5]) for (const across of [.36,.55,.6,.7,.8,.9]) check([power],across)
  for (const power of [.2,.6,1.1,2,5]) for (const across of [.39,.43,.48]) check([power],across,.45,true)
  for (const j of [1,2,3,4]) for (const power of [.4,.9,1.4])
    check(Array.from({length:j+1},(_,i) => i===j?power:0),.65)
  for (const mixed of [[.8,.5,.2],[1,.8,.4,.2,.1],[.4,.4,.4,.4,.4]]) {
    check(mixed,.72); check(mixed,.72,.6); check(mixed,.43,.6,true)
  }
  check([0],0,1)
  const weak = check([.4],.7), {top,low} = check([1.6],.7)
  console.log('lens',min,max,weak,top,low)
  assert(weak.top < 1.2 && weak.low > .85, 'soft shades')
  assert(top > 3 && low < .55, 'bright lines and dark fields')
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
assert(one < 4 && three < 8, `ms for a frame: ${one}, ${three}`)
console.log(`OK: waves by their laws, every display, a smooth middle, contact spectrum, travelling and standing waves, rotation, rest, even light; ${one.toFixed(2)} ms for one bowl, ${three.toFixed(2)} ms for three`)
