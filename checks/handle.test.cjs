const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const read = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8')
let now = 0
// Use the instrument's own gestures and the projected scene together.
// Substitute a clock and a log of actual contacts for the browser and audio.
const element = () => ({value:0,style:{},classList:{toggle() {}},addEventListener() {},
  querySelector: element,setAttribute() {}})
const document = {hidden:false,fullscreenEnabled:true,getElementById:element,addEventListener() {}}
const window = {addEventListener() {}}
const api = vm.runInNewContext(
  ['vendor/geometry.js','water.js','scene.js','terrace.js','gesture.js','mallet.js','modes.js','bowl.js'].map(read).join(';\n') +
  ';room={ctx:{state:"running"}};units=[1];wake=unlock=()=>{};\n' +
  '({Unit,Mallet,RimPath,ScrollTurn,Motion,headCamera,sceneFrame,settings,terrace,seated})',
  {performance:{now:()=>now},clearTimeout,document,window,matchMedia:()=>({matches:false})}
)
function take({portrait=false,angle=null,elevation=api.seated,yaw=0,wood=.69}={}) {
  const {Unit,Mallet,RimPath,ScrollTurn,Motion,headCamera,sceneFrame,settings,terrace} = api
  const [w,h,base] = portrait ? [390,844,142] : [1340,750,180]
  const seat = elevation>70 ? 86 : api.seated
  const tilt = elevation*Math.PI/180
  const camera = headCamera(w,h,w/2,h/2,base,seat*Math.PI/180,tilt,yaw)
  const geom = camera.bowl([0,0,1])
  const {x,y,r,view} = geom
  const hits = []
  Object.assign(settings,{seat,elevation,yaw})
  Object.assign(terrace,{w,h})
  const u = Object.assign(Object.create(Unit.prototype),{
    i:0,pose:new Mallet(),geom,path:new RimPath(),scroll:new ScrollTurn(),
    motion:new Motion(),level:()=>0,strike() {},
    knock(_,v) {
      assert(u.pose.touching)
      hits.push(v)
      u.pose.strike(v)
    }
  })
  function frame(ms) {
    now += ms
    u.advance(now)
    sceneFrame([u],now,{...settings,camera,tilt,quality:1,flow:0,fill:.7},w,h)
  }
  frame(0)
  if (angle != null) {
    u.steer(angle,now)
    frame(450)
  }
  function fingers() {
    const {tip,end} = u.geom.rod
    assert(Math.abs(tip.distanceTo(end)-1.407) < 1e-6)
    return view.point(tip.clone().lerp(end,wood))
  }
  const [cx,cy] = fingers()
  const direction = angle ?? Math.atan2(cy-y,cx-x)
  function pointer(d,side) {
    const c = Math.cos(direction), s = Math.sin(direction)
    return {clientX:cx+r*(d*c-side*s),clientY:cy+r*(d*s+side*c),
      timeStamp:now,buttons:1,pointerType:portrait?'touch':'mouse'}
  }
  u.down(pointer(0,0))
  assert(u.grasp)
  function drag(d,side=0) {
    const e = pointer(d,side)
    u.move(e)
    frame(16)
    const [gx,gy] = fingers()
    assert(Math.hypot(gx-e.clientX,gy-e.clientY)<.01,'the same point on the wood must stay under the hand')
  }
  return {u,hits,frame,drag,pointer}
}

for (const portrait of [true,false]) for (const angle of [null,0,Math.PI/2,-Math.PI/2,Math.PI]) {
  for (const [elevation,yaw,wood] of [[15,-.55,.52],[api.seated,0,.76],[21,0,.76],[80,.61,.96]]) {
    const {u,hits,frame,drag} = take({portrait,angle,elevation,yaw,wood})
    let previous = 0
    for (const d of [.14,.37,.71,1.08]) {
      drag(d)
      const strength = u.path.release()
      assert(strength>previous && strength<=1)
      previous = strength
    }
    drag(.22)
    assert.equal(u.path.release(),previous)
    u.up(false)
    assert.equal(hits.length,0)
    frame(240)
    assert.deepEqual(hits,[previous])
    assert(!u.pose.carry)
  }
}

// A sideways lead, reversal between frames, overshoot and a second draw
// while still holding the same grip must produce exactly two contacts.
{
  const {u,hits,drag,pointer,frame} = take({angle:0})
  drag(.01,.08)
  drag(.18,.14)
  drag(.85,.28)
  u.move(pointer(-2.5,0))
  assert(Math.abs(u.pose.carry.dx)<.25)
  frame(560)
  assert.equal(hits.length,1)
  assert(Math.abs(u.pose.angle)<.3)
  u.move(pointer(-.4,0))
  drag(.63)
  u.move(pointer(0,0))
  u.up(false)
  frame(300)
  assert.equal(hits.length,2)
}
for (const angle of [null,0]) for (const cancel of [true,false]) {
  const {u,drag,frame,hits} = take({angle})
  frame(750)
  drag(cancel ? .81 : .02)
  u.up(cancel)
  frame(250)
  assert(!u.pose.carry && !u.impact && !u.grasp)
  assert.equal(hits.length,0)
}

// Move from the lip toward the raised handle in many trackpad samples.
// It should still be there when the user presses. A plain outward flick
// in another direction continues to play without a button.
for (const reach of [true,false]) {
  const {u,frame,hits} = take()
  u.up(true)
  frame(300)
  const {x,y,r} = u.geom
  const rim = {clientX:x+r,clientY:y,pointerType:'mouse',timeStamp:now}
  u.down({...rim,buttons:1})
  u.up(false,now+30,rim)
  frame(500)
  if (reach) {
    const [[a,b],[c,d]] = u.geom.stick
    const handle = {...rim,clientX:.3*a+.7*c,clientY:.3*b+.7*d}
    for (let i=1;i<=20;i++) {
      u.move({...rim,clientX:x+r+(handle.clientX-x-r)*i/20,clientY:y+(handle.clientY-y)*i/20})
      frame(16)
    }
    u.down({...handle,buttons:1})
    assert(u.grasp && Math.abs(u.grasp.handle-.7)<.01)
    assert.equal(hits.length,1)
  } else {
    u.move({...rim,clientX:x+1.52*r})
    frame(64)
    u.move(rim)
    frame(200)
    assert.equal(hits.length,2)
  }
}
console.log('OK: grip projection, long draws, return, repeated strikes, jitter, cancellation, hovering and re-gripping')
