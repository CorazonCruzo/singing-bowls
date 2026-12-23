// Run with node checks/cymatics.test.cjs. The figure on the water: the length of
// the waves, Bessel functions, the waves of a round basin and what the figure
// owes to the note, the mallet, the water, the force and the place of a strike.
'use strict'
const assert = require('node:assert/strict')
const vm = require('node:vm')
const {read} = require('./instrument.cjs')
const near = (a, b, eps, what = '') => assert(Math.abs(a - b) <= eps, `${what} ${a} != ${b}`)
const m = vm.runInNewContext(['vendor/geometry.js','scene.js','materials.js','modes.js'].map(read).join(';\n') +
  `;({waveNumber,shownWave,closeUp,basin,depthOf,besselAt,besselMap,besselChart,chartAt,eigenvalues,neighbours,petals,
    drawFigure,waterY,wetRadius,smoothstep,BowlState,planHit,planSong,planRub,ladderOf,shaders})`, {performance,setTimeout})

// ω²=(gk+σ/ρ·k³)·tanh(kh) at half of the pitch, for every note and level.
{
  for (const f of [60,108,146.83,288,528,1100,8500]) for (const h of [2e-4,.001,.005,.015,.045,.06]) {
    const k = m.waveNumber(f, h), w2 = (Math.PI * f) ** 2
    near((9.81 * k + 7.28e-5 * k ** 3) * Math.tanh(k * h) / w2, 1, 1e-9, `dispersion at ${f} Hz, ${h} m`)
  }
  // Water in a bowl is deep for waves of a few millimetres. What changes the
  // figure is the width of the water, and only a film of it changes the length.
  const wave = (f, h) => 2000 * Math.PI / m.waveNumber(f, h)
  near(wave(108, .045), 5.6, .1, 'mm at 108 Hz')
  near(wave(528, .045), 1.87, .03, 'mm at 528 Hz')
  near(wave(108, .015) / wave(108, .045), 1, 1e-6, 'deep water')
  assert(wave(60, .0015) < .95 * wave(60, .045), 'a film shortens the waves')
  // From the middle to the wall, truly and as drawn.
  const turns = f => m.waveNumber(f, .045) * m.basin * m.wetRadius(m.waterY(.76))
  for (const [f, low, high] of [[60,5,7],[108,8,10],[147,10.5,12.5],[220,14,16],[288,17,19.5],[528,26,28]]) {
    const k = m.shownWave(turns(f) / m.closeUp)
    assert(k > low && k < high, `${f} Hz is drawn with ${k}`)
  }
  assert(turns(108) > 85 && turns(528) > 260, 'the real waves are ten times finer')
  let last = 0
  for (let k = 0; k < 400; k += .5) {
    const shown = m.shownWave(k)
    assert(shown > last || !k, 'every tone has its own')
    assert(k > 200 || !last || shown - last < .51 && shown < 54)
    last = shown
  }
}

// J, J′ and J″ against the integral of Bessel, and the chart the shader reads.
const integral = (n, x, order = 0, N = 240) => {
  let sum = 0
  for (let i = 0; i < N; i++) {
    const t = 2 * Math.PI * i / N, a = n * t - x * Math.sin(t), s = Math.sin(t)
    sum += order === 0 ? Math.cos(a) : order === 1 ? s * Math.sin(a) : -s * s * Math.cos(a)
  }
  return sum / N
}
const table = m.besselMap(), {orders,width,reach} = m.besselChart
{
  assert.deepEqual([table.width,table.height,table.data.length], [width,orders,2 * width * orders])
  let worst = 0, slope = 0, second = 0, drawn = 0
  for (let x = 0; x < reach; x += .3137) {
    const j = m.besselAt(x, orders)
    for (let n = 0; n < orders; n++) {
      worst = Math.max(worst, Math.abs(j[n] - integral(n, x)))
      const d = n ? (j[n - 1] - j[n + 1]) / 2 : -j[1]
      slope = Math.max(slope, Math.abs(d - integral(n, x, 1)))
      // Bessel's equation gives J″, that is why the chart does not keep it.
      if (x > .3) second = Math.max(second, Math.abs(-d / x - (1 - n * n / x / x) * j[n] - integral(n, x, 2)))
      if (x < reach - .1) drawn = Math.max(drawn, Math.abs(m.chartAt(table, n, x) - j[n]))
    }
  }
  assert(worst < 1e-9 && slope < 1e-9 && second < 1e-8, [worst,slope,second].join())
  assert(drawn < 5e-4, 'a straight line between two points of the chart: ' + drawn)
}

// J′(α)=0 at the wall. The first ones are in every handbook.
{
  const known = {0:[3.8317,7.0156,10.1735],2:[3.0542,6.7061,9.9695],3:[4.2012,8.0152,11.3459],4:[5.3176,9.2824],5:[6.4156,10.5199],6:[7.5013,11.7349]}
  for (const [n, list] of Object.entries(known)) for (const [i, a] of list.entries()) near(m.eigenvalues(+n)[i], a, 1e-4, `α ${n},${i + 1}`)
  for (const [n] of m.petals) {
    const list = m.eigenvalues(n)
    assert(list.length > 10 && list.every((a, i) => Math.abs(integral(n, a, 1)) < 1e-9 && (!i || a - list[i - 1] > 3)), 'order ' + n)
    // The shares pass smoothly from one wave to the next along the whole scale.
    let last
    for (let k = 2; k < 54; k += .01) {
      const {a, b, one, two, answer} = m.neighbours(n, k), share = {[a]:one,[b]:two}
      near(one * one + two * two, 1, 1e-12)
      assert(answer >= 0 && answer <= 1.25)
      if (last) for (const key of new Set([...Object.keys(share),...Object.keys(last.share)]))
        assert(Math.abs((share[key] || 0) - (last.share[key] || 0)) < .02, `a jump of J${n} at ${k}`)
      last = {share,answer}
    }
    const pure = m.neighbours(n, list[3])
    near(Math.max(pure.one, pure.two), 1, 1e-9, 'its own tone moves one wave alone')
  }
}

// The figure as the shader draws it, see `mandala` in materials.js.
const blank = () => ({figure:Array(4 * m.petals.length).fill(0),stance:Array(4 * m.petals.length).fill(0),relief:[0,0,0,0],ripples:[0,0,0,0]})
function paint({f = 146.83, tool = 0, fill = .76, force = .85, r = 1, angle = .2, t = .4, id = 0, sing, palm} = {}) {
  const b = new m.BowlState(id, f, {count:1,model:2,tool,amount:fill}, 48000), out = blank(), water = m.waterY(fill)
  if (sing) {
    b.add(m.planSong(b, 0))
    for (let at = 0; at < t; at += .05) b.rub(m.planRub(b, b.song, at, {force,speed:.6,angle:angle + sing * at}))
  } else b.add(m.planHit(b, 0, {r,force,angle}))
  if (palm) b.press(palm, 1)
  const state = b.read(t)
  m.drawFigure(out, state, {fill,water,wet:m.wetRadius(water)})
  return {...out,state}
}
const chart = (n, x) => {
  const u = x * width / reach, i = Math.floor(u), at = 2 * (n * width + i)
  return table.data[at] + (table.data[at + 2] - table.data[at]) * (u - i)
}
function height({figure,stance,relief}, q, a, pixel = 0) {
  const [beta, , middle] = relief, whole = middle + (1 - middle) * q * q
  let high = 0, wave = 0, even = 0
  for (let i = 0; i < m.petals.length; i++) {
    const [k, l, one, two] = figure.slice(4 * i, 4 * i + 4), [n, at, still, tall] = stance.slice(4 * i, 4 * i + 4)
    const v = tall || one || two ? (one * chart(n, k * q) + two * chart(n, l * q)) * Math.exp(-.9 * (l * pixel) ** 2) : 0
    wave += v * Math.cos(n * (a - at)); even += .5 * v * v
    if (!tall) continue
    const soft = .02 * tall * tall
    high += Math.sqrt(whole * (even + still * (wave * wave - even)) + soft) - Math.sqrt(soft)
    wave = even = 0
  }
  return high + beta * high * high
}
const grid = []
for (let q = .06; q < 1; q += .06) for (let a = 0; a < 6.28; a += Math.PI / 24) grid.push([q, a])
// The eye sees slopes, along the radius and across it.
const slopes = (p, pixel) => grid.flatMap(([q, a]) => [height(p, q + .004, a, pixel) - height(p, q - .004, a, pixel),
  height(p, q, a + .004 / q, pixel) - height(p, q, a - .004 / q, pixel)])
const picture = how => slopes(paint(how))
// 0 for the same figure whatever its height, 1 for two that have nothing in common.
const differ = (x, y) => {
  const centre = v => { const mean = v.reduce((s, h) => s + h, 0) / v.length; return v.map(h => h - mean) }
  const a = centre(x), b = centre(y), dot = (u, v) => u.reduce((s, h, i) => s + h * v[i], 0)
  return 1 - dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b))
}
const spread = v => { const mean = v.reduce((s, h) => s + h, 0) / v.length; return Math.sqrt(v.reduce((s, h) => s + (h - mean) ** 2, 0) / v.length) }

// Every note of the scale has a figure of its own and leads smoothly to the next.
{
  const scale = Array.from({length:49}, (_, i) => 440 * 2 ** ((i - 33) / 12)), all = scale.map(f => picture({f}))
  let closest = 1
  for (let i = 0; i < all.length; i++) {
    assert(all[i].every(Number.isFinite) && spread(all[i]) > 2e-5, 'a figure at ' + scale[i])
    for (let k = 0; k < i; k++) closest = Math.min(closest, differ(all[i], all[k]))
  }
  assert(closest > .01, 'two notes look alike: ' + closest)
  let last
  for (let f = 140; f < 160; f += .1) {
    const now = picture({f})
    if (last) assert(differ(now, last) < .02, 'a jump of the figure at ' + f)
    last = now
  }
}
// The mallet, the water, the force, the place and the bowl.
const share = (p, j) => {
  const tall = m.petals.map(([, shape], i) => shape === j ? p.stance[4 * i + 3] : 0).reduce((s, v) => s + v, 0)
  return tall / p.relief[1]
}
{
  const base = picture({})
  for (const [what, how, least] of [['wood',{tool:1},.02],['felt',{tool:2},.01],['little water',{fill:.25},.2],['a full bowl',{fill:1},.001],
    ['another place',{angle:.7},.2],['inside the bowl',{r:.2},.01],['another bowl',{id:2},.003]])
    assert(differ(base, picture(how)) > least, `${what}: ${differ(base, picture(how))}`)
  // Wood wakes the finest shapes, felt almost none of them.
  const fine = tool => [1,2,3,4].reduce((s, j) => s + share(paint({tool,t:.05}), j), 0)
  assert(fine(1) > 1.2 * fine(0) && fine(0) > 1.2 * fine(2), [0,1,2].map(fine).join())
  // They melt within seconds and leave the four crests of the fundamental.
  const later = [.05,.5,1.5,3,6].map(t => share(paint({tool:1,t}), 0))
  assert(later.every((v, i) => !i || v > later[i - 1]) && later[0] < .5 && later.at(-1) > .8, 'melting: ' + later)
  // The palm takes them first.
  const before = paint({tool:1,t:.1}), under = paint({tool:1,t:.25,palm:.1}), free = paint({tool:1,t:.25})
  const left = [0,1,2,3,4].map(j => share(under, j) / share(free, j))
  assert(left[0] > 1 && left[1] < .6 && left.every((v, j) => !j || v <= left[j - 1]), 'the palm: ' + left)
  assert(under.relief[1] < .75 * before.relief[1])
  // Plain circles: from the middle more than from the rim, from felt most.
  const rings = how => share(paint(how), -1)
  assert(rings({r:.2}) > 1.6 * rings({}) && rings({tool:2}) > 1.5 * rings({}) && rings({}) > 1.3 * rings({tool:1}))
  // Force: higher, sharper and with ripples of the true size only when loud.
  const [soft, middle, hard] = [.2,.5,1].map(force => paint({force,t:.05}))
  assert(soft.relief[1] < middle.relief[1] && middle.relief[1] < hard.relief[1])
  const sharp = p => p.relief[0] * p.relief[1]
  assert(sharp(soft) < .3 && sharp(hard) > 3 * sharp(soft), 'crests get narrow')
  assert(soft.ripples[2] === 0 && hard.ripples[2] > .3)
  near(hard.ripples[0], 114, 1.5, 'the ripples keep their length')
  assert.equal(hard.ripples[1] % 4, 0)
  // A full bowl swings most at the water line, so its waves are steeper.
  const steep = fill => spread(picture({fill})) / m.wetRadius(m.waterY(fill))
  assert(steep(.25) < .9 * steep(.85), [steep(.25),steep(.85)].join())
}
// Each shape has 2n equal petals around the bowl, a crest under the mallet, and
// the whole figure turns only with the hand.
{
  for (const angle of [-2.9,-.4,.2,1.3]) {
    const p = paint({tool:1,t:.005,angle})
    for (const [i, [n, shape]] of m.petals.entries()) {
      if (shape < 0) continue
      const w = p.state.waves[shape], base = shape + 2
      assert.equal(p.stance[4 * i], n)
      assert.equal(n / base % 2, 1, 'a family shares its crests')
      near(Math.cos(2 * base * (w.antinode - angle)), 1, .02, `shape ${base} stands under the strike at ${angle}`)
      assert(w.contrast > .97)
    }
    const alone = {...p,figure:p.figure.map((v, i) => m.petals[i >> 2][1] === 0 ? v : 0),
      stance:p.stance.map((v, i) => i % 4 === 3 && m.petals[i >> 2][1] ? 0 : v)}
    for (const q of [.3,.6,.9]) for (const a of [.1,.5,1.2]) {
      const h = height(alone, q, a)
      near(height(alone, q, a + Math.PI / 2), h, 1e-9, 'a quarter turn')
      near(height(alone, q, 2 * p.stance[5] - a), h, 1e-9, 'a mirror')
    }
  }
  const sung = [2,2.02].map(t => paint({sing:1.5,t}))
  for (const [j, w] of sung[1].state.waves.entries()) {
    const n = 2 * (j + 2), turn = Math.atan2(Math.sin(n * (w.antinode - .2 - 1.5 * 2.02)), Math.cos(n * (w.antinode - .2 - 1.5 * 2.02))) / n
    // The last planned rub is where the hand is now.
    assert(Math.abs(turn) < .08 && w.contrast === 1, `shape ${j + 2} goes with the mallet: ${turn}`)
  }
}
// Lifting the mallet and coming back leaves no jump on the water.
{
  const b = new m.BowlState(0, 147, {count:1,model:2}, 48000)
  b.add(m.planHit(b, 0, {r:1,force:.7,angle:.9}))
  b.add(m.planSong(b, 1))
  const plans = []
  for (const [from, to] of [[1,2],[2.4,3.2]]) for (let at = from; at < to; at += .09) plans.push(at)
  for (const at of plans) b.rub(m.planRub(b, b.song, at, {force:.8,speed:.5,angle:1.65 * at}))
  let last
  for (let t = .5; t < 4; t += .0005) {
    const now = b.read(t).waves.map(({level,antinode,contrast}, j) => [level,level * contrast * Math.cos(2 * (j + 2) * antinode),level * contrast * Math.sin(2 * (j + 2) * antinode)])
    if (last) now.forEach((v, j) => assert(Math.hypot(...v.map((x, i) => x - last[j][i])) < .012, `shape ${j + 2} jumps at ${t}`))
    last = now
  }
}
// No edge, no NaN and nothing finer than the pixels.
{
  for (const f of [60,440,1100]) for (const fill of [0,.003,.02,.5,1]) for (const force of [0,.01,1]) for (const id of [0,1,2]) {
    const p = paint({f,fill,force,id,tool:1,t:.02}), {figure,stance,relief,ripples} = p
    assert([...figure,...stance,...relief,...ripples,p.crest].every(Number.isFinite), [f,fill,force,id].join())
    assert(m.petals.every((_, i) => figure[4 * i] < reach && figure[4 * i + 1] < reach), 'inside the chart')
    assert(p.crest >= .3 && p.crest <= 1)
  }
  for (const heard of [{},{waves:undefined,level:1},{waves:paint({force:0}).state.waves}]) {
    const out = blank()
    m.drawFigure(out, heard, {fill:.76,water:.75,wet:.95})
    assert(out.figure.every(v => v === 0) && out.relief[1] === 0, 'silence leaves the water flat')
  }
  // A petal thinner than two pixels is gone, a wide one is untouched.
  const p = paint({f:1100,tool:1,t:.05}), far = slopes(p, 1 / 20), close = slopes(p, 1 / 400)
  assert(spread(far) < .1 * spread(close), 'no moiré: ' + spread(far) / spread(close))
  assert(differ(close, slopes(p)) < .02)
  // The numbers of the chart are the same in the shader.
  for (const code of [m.shaders.liquid,m.shaders.surface]) {
    assert(code.includes(`const vec2 grid=vec2(${width}.,${orders}.)`) && code.includes(`*r*${width / reach}.+.5`))
    assert(code.includes(`figure[${m.petals.length}],stance[${m.petals.length}]`) && code.includes(`i<${m.petals.length};`))
  }
}
console.log('OK: length of the waves, Bessel chart, waves of a round basin, 49 notes, mallets, water, force, palm, petals, singing, no moiré')
