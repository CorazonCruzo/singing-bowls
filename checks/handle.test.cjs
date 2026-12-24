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
  '({Unit,Mallet,RimPath,ScrollTurn,Motion,headCamera,sceneFrame,settings,terrace,seated,models,gripPoint,vessel,waterY,wetRadius,Frame,ensembleRest})',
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
// Measure the rendered lathe, independently of the motion solver.
// Distance to the convex envelope of bronze with a closed mouth, and to
// a full water cylinder. Negative values mean intrusion, in local radii.
{
  const {Mallet,headCamera,sceneFrame,settings,models,gripPoint,vessel,waterY,wetRadius}=api
  const mesh=models().mallet.attributes.position.array
  const water=waterY(1),wet=wetRadius(water)
  const planes=[]
  for(let i=1;i<=18;i++){
    const [r,h]=vessel[i],[a,b]=vessel[i-1]
    if(r>a)continue
    const length=Math.hypot(r-a,h-b),c=(h-b)/length,s=(a-r)/length
    planes.push([c,s,Math.max(...vessel.slice(0,19).map(([x,y])=>x*c+y*s))])
  }
  const seat=api.seated*Math.PI/180
  const camera=headCamera(1280,820,640,480,145,seat,seat,0,1,7.1,10*Math.PI/180)
  const state={...settings,camera,seat:api.seated,quality:1,flow:0,fill:1,multi:true}
  const places=[[-2.98,0,1],[-.395,.041,.95],[2.2,-.034,.915]]
  const team=places.map((place,i)=>({i,geom:camera.bowl(place),pose:new Mallet(),level:()=>0}))
  const pool=new api.Frame()
  const stats={}
  let prev,step=0
  function sample(t,label) {
    for(const {pose} of team)pose.advance(t,api.ensembleRest)
    const frame=sceneFrame(team,t,state,1280,820,pool)
    const visible=team.filter(u=>u.geom.stick)
    assert.equal(visible.length,1)
    assert.equal(frame.bowls.flat().filter(([name])=>name==='mallet').length,1)
    const {geom:{rod,place:[cx,cz,k]}}=visible[0]
    const m=rod.matrix.elements
    const pos=[cx+k*m[12],k*m[13],cz+k*m[14]]
    if(prev)step=Math.max(step,Math.hypot(...pos.map((x,j)=>x-prev[j])))
    prev=pos
    const record=stats[label]??={wall:Infinity,water:Infinity}
    for(const [ox,oz,scale] of places)for(let i=0;i<mesh.length;i+=3){
      const a=mesh[i],b=mesh[i+1],c=mesh[i+2]
      const x=(cx-ox+k*(a*m[0]+b*m[4]+c*m[8]+m[12]))/scale
      const y=k*(a*m[1]+b*m[5]+c*m[9]+m[13])/scale
      const z=(cz-oz+k*(a*m[2]+b*m[6]+c*m[10]+m[14]))/scale
      const r=Math.hypot(x,z)
      let gap=Math.max(y-1.006,r-1.005)
      if(gap<record.wall)for(const [u,v,w] of planes)gap=Math.max(gap,u*r+v*y-w)
      record.wall=Math.min(record.wall,gap)
      record.water=Math.min(record.water,Math.max(y-water,r-wet))
    }
  }
  sample(0,'rest')
  for(let t=4;t<=1200;t+=4){
    if(t===4)team[0].pose.guide(.4,t)
    if(t===400)team[1].pose.guide(1.18,t)
    if(t===800)team[2].pose.guide(2.55,t)
    sample(t,'transfer')
  }
  assert(step<.34,'largest step in four milliseconds '+step)
  const {pose,geom}=team[2]
  pose.grip=true
  pose.carry=gripPoint(geom,{handle:.74,baseX:0,baseY:0})
  for(let i=0;i<=100;i++){
    pose.carry.dx=1.05*i/100
    pose.carry.dy=.25*i/100
    sample(1200+4*i,'hold')
  }
  pose.drop(1600)
  for(let t=1604;t<=2000;t+=4)sample(t,'release')
  for(let t=2004;t<=2400;t+=4){
    if(t===2004)pose.guide(-.58,t)
    sample(t,'flight')
  }
  pose.grip=false
  for(let t=2404;t<=4800;t+=4){
    if(t%84===0)team[(t/84+1)%3].pose.guide(.2,t)
    sample(t,'redirect')
    assert(prev[1]<1.8,'rapid retargeting must not accumulate height')
  }
  console.log('Minimum gaps in bowl radii',stats)
  for(const {water,wall} of Object.values(stats))assert(wall>.0009&&water>0)
  // Three bowls carry distinct procedural engraving slots (0, 1, 2).
  const trio=sceneFrame(team,4820,state,1280,820,pool)
  assert.deepEqual(Array.from(trio.bowls,q=>q.find(([name])=>name==='metal')[1].place),[0,1,2])
}
// Natural mouse tremor (5-8 px sideways) during a click or long-press must keep
// charging the backswing and still strike on release, while a full circular rub
// stays silent on release.
{
  const {u,frame,hits}=take()
  u.up(true); frame(300)
  const {x,y,r}=u.geom
  const down={clientX:x+r*.94,clientY:y,buttons:1,pointerType:'mouse',timeStamp:now}
  u.down(down)
  frame(180)
  u.move({...down,clientX:down.clientX+2,clientY:down.clientY+7,timeStamp:now})
  frame(180)
  assert(u.tap && u.pose.pull>.25,'small tremor must keep charging tap backswing')
  u.up(false,now,{...down,clientX:down.clientX+2,clientY:down.clientY+7,buttons:0})
  frame(200)
  assert.equal(hits.length,1)
  // Now perform a deliberate circular rub and release: sings and stays silent on release.
  let sings=0
  u.sing=()=>{sings++}
  const before=hits.length
  const start={clientX:x+r*.94,clientY:y,buttons:1,pointerType:'mouse',timeStamp:now}
  u.down(start)
  for(let i=1;i<=30;i++){
    const a=i*Math.PI*2/30
    u.move({...start,clientX:x+r*.94*Math.cos(a),clientY:y+r*.36*Math.sin(a),timeStamp:now})
    frame(20)
  }
  u.up(false,now,{...start,buttons:0})
  frame(200)
  assert(sings>0 && hits.length===before)
}
console.log('OK: grip projection, long draws, return, repeated strikes, jitter, cancellation, hovering and re-gripping')
