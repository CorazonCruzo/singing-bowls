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
  '({Unit,Mallet,RimPath,ScrollTurn,Motion,headCamera,sceneLens,sceneFrame,settings,terrace,seated,models,gripPoint,vessel,waterY,wetRadius,Frame,ensembleRest,wideRest,narrowRest,newRod,striker,strikeGap,disc,StillWater,vec})',
  {performance:{now:()=>now},clearTimeout,document,window,matchMedia:()=>({matches:false})}
)
// The still renderer uses an ellipse. Reconstruct a point on the water
// from its light map and compare with the camera used by the flying bead.
for(const seat of [16,21,56,86])for(const place of [[0,0,1],[-2.7,.26,.86],[1.8,-.17,.93]]){
  const tilt=seat*Math.PI/180
  const {view}=api.headCamera(1280,820,640,462,180,tilt,tilt,0).bowl(place)
  const water=api.waterY(.76),wet=api.wetRadius(water)
  const [x,y,rx,ry,shear,skew]=api.disc(view,wet,water)
  const width=16,lookup=new Float32Array(width*width*3),rows=32,around=128
  api.StillWater.prototype.locate.call({image:{width},lookup},skew,around,rows)
  for(let i=0;i<width;i++)for(let j=0;j<width;j++){
    const u=(2*i+1)/width-1,v=(2*j+1)/width-1
    if(u*u+v*v>=1)continue
    const k=3*(j*width+i),index=lookup[k],theta=2*Math.PI*(index%around+lookup[k+1])/around
    const radius=wet*(Math.floor(index/around)+lookup[k+2])/(rows-1)
    const [px,py]=view.point(api.vec(radius*Math.cos(theta),water,radius*Math.sin(theta)))
    assert(Math.hypot(px-x-rx*u-shear*v,py-y-ry*v)<.001,'same landing in Canvas and WebGL')
  }
}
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
  assert.deepEqual(hits,cancel?[]:[1],'a long press on the wood charges too, only cancellation is silent')
}
for(const portrait of [false,true])for(const push of [false,true]){
  const {u,hits,drag,pointer,frame}=take({portrait})
  drag(.065)
  assert(u.path.canRelease,'a short lift from the mat arms the release')
  if(push)u.move(pointer(-.5,0))
  u.up(false,now)
  frame(250)
  assert.equal(hits.length,1,'a push or a release from the mat strikes just once')
  assert(hits[0]>.2 && !u.pose.carry)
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
// Real pointer routing, layout and shared rod on the same clock. Only the
// audio device and the final rasterisation are replaced. Test the pose at
// the exact time given to the voice, not just the target stored on down.
function playByHand(measure) {
  const {instrument}=require('./instrument.cjs')
  const page=instrument()
  const {run,move,fire}=page
  const {paint,show,vec,events,contacts}=run(`
    globalThis.devicePixelRatio=1
    terrace.daylight=()=>lightAt('day')
    const events=[]
    Unit.prototype.strike=function(r,force,angle,at){
      const voice={i:this.i,force,angle,at}
      events.push(voice)
      return voice
    }
    const paint=()=>{
      const t=performance.now()
      for(const u of units)u.advance(t)
      return sceneFrame(units,t,terrace.state,terrace.w,terrace.h,terrace.frame)
    }
    const show=(n,seat,w,h)=>{
      stage.clientWidth=w;stage.clientHeight=h
      Object.assign(settings,{seat,elevation:seat})
      count(n);layout();paint()
      return units
    }
    ;({paint,show,vec,events,contacts})`)
  const stage=page.$('stage')
  function event(type,x,y,touch=false,buttons=1){
    const e={clientX:x,clientY:y,buttons,button:0,pointerType:touch?'touch':'mouse',
      timeStamp:page.now,pointerId:1,isTrusted:true,target:stage}
    if(type==='pointerdown'){
      for(const l of stage.listeners)if(l.type===type)l.fn(e)
    }else fire(type,e)
  }
  const error=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)))
  const advance=dt=>{move(dt);paint()}
  let checks=0,swipes=0
  for(const [w,h] of [[1280,820],[390,844],[2560,850]])for(const seat of [21,35,60])for(const n of [1,2,3]){
    const team=show(n,seat,w,h),touch=w<500
    const places=team.map(u=>u.geom.place)
    const angles=n===1?[Math.PI,0,-.75*Math.PI,-.25*Math.PI,.75*Math.PI,.25*Math.PI,Math.PI/2,-Math.PI/2]:[Math.PI,0]
    for(const u of team)for(const a of angles){
      const {x,y,r,view}=u.geom
      const [px,py]=view.point(vec(Math.cos(a),1,Math.sin(a)))
      const direction=Math.atan2(py-y,px-x)
      for(const diagonal of [null,0,-35,35]){
        const d=direction+diagonal*Math.PI/180
        const label=[w,seat,n,u.i,a,diagonal]
        const count=events.length
        if(!touch){
          // Pass over a different sector just before pressing.
          event('pointermove',x-.45*r,y-.15*r,false,0)
          event('pointermove',x-.72*r,y+.16*r,false,0)
          advance(24)
        }
        event('pointerdown',px,py,touch)
        assert.equal(contacts.get(1)?.i,u.i,'capture '+label)
        assert(error(u.pose.target,a)<1e-5,'picked side '+label)
        advance(45)
        let endX=px,endY=py
        for(let j=1;j<=8;j++){
          const length=diagonal==null?(j%2?6:-5):.05*r*j
          endX=px+length*Math.cos(d)
          endY=py+length*Math.sin(d)
          event('pointermove',endX,endY,touch)
          advance(16)
        }
        if(diagonal==null)assert(u.tap,'jitter '+label)
        else assert(u.path.canRelease && u.path.free,'armed '+label)
        const pause=diagonal===-35?1200:600
        for(let j=0;j<pause;j+=60)advance(60)
        assert.equal(events.length,count,'no strike before release '+label)
        assert(error(u.pose.angle,a)<.001 && u.pose.gap>.31,'held side '+label)
        event('pointerup',endX,endY,touch,0)
        assert.equal(events.length,count+1,'one scheduled strike '+label)
        const voice=events.at(-1)
        assert.equal(voice.i,u.i)
        assert(voice.force>=(diagonal==null?.99:.60) && error(voice.angle,a)<1e-5,'scheduled force and side '+label+' '+JSON.stringify(voice))
        advance(voice.at-page.now)
        assert(u.pose.touching && !u.impact && !u.pose.flight && !team[0].pose.traveller?.arc,'landed '+label)
        assert.deepEqual(Array.from(team.filter(v=>v.geom.stick),v=>v.i),[u.i])
        const {rod,place:[cx,cz,k]}=u.geom
        const pad=rod.tip.clone().lerp(rod.end,(.265-.103)/1.407)
        assert(error(Math.atan2(pad.z,pad.x),a)<.001,'physical pad '+label)
        assert(measure(rod,'manual',cx,cz,k,places)<.03,'metal contact '+label)
        advance(140)
        if(!touch){
          event('pointermove',endX+3,endY-4,false,0)
          advance(25)
          assert(!u.pose.hover && error(u.pose.target,a)<.001,'no release drift '+label)
        }
        checks++
      }
      // The OS may pack a complete trackpad reversal into one move.
      // Its final sample can be back at the starting point or past
      // the opposite wall. Only the original side should sound.
      if(w===1280 && (a===0 || a===Math.PI)){
        const before=events.length
        event('pointerdown',px,py)
        advance(48)
        const sample=(d,ago)=>({clientX:px+d*(px-x),clientY:py+d*(py-y),
          timeStamp:page.now-ago,pointerId:1,pointerType:'mouse',buttons:1,isTrusted:true})
        const end=sample(a===0?0:-2.3,0)
        fire('pointermove',{...end,getCoalescedEvents:()=>[sample(.22,32),sample(.57,16)]})
        assert.equal(events.length,before+1,'strike during coalesced return')
        event('pointerup',end.clientX,end.clientY,false,0)
        const hit=events.at(-1)
        advance(hit.at-page.now)
        assert(events.length===before+1 && hit.i===u.i && hit.force>.95 && error(hit.angle,a)<1e-5)
        assert(u.pose.touching && u.geom.stick)
        advance(150)
        swipes++
      }
    }
  }
  // Redirect a pickup before the next frame. The physical rod must leave
  // from the last visible pose, including during a cross-bowl transfer.
  for(const n of [1,2,3]){
    const team=show(n,21,1280,820),u=team[0]
    const places=team.map(v=>v.geom.place),{x,y,r}=u.geom
    const left=[x-r,y],right=[x+r,y]
    event('pointermove',x-.5*r,y-.2*r,false,0)
    event('pointermove',...left,false,0)
    advance(44)
    const {rod,place:[cx,cz,k]}=u.geom
    assert(rod && (u.pose.flight || team[0].pose.traveller?.arc))
    let previous=[rod.tip.clone(),rod.end.clone()]
    event('pointerdown',...right)
    advance(0)
    for(const [j,end] of [rod.tip,rod.end].entries())assert(end.distanceTo(previous[j])<1e-6)
    advance(4)
    event('pointerup',...right,false,0)
    const {at,angle}=events.at(-1)
    assert(error(angle,0)<1e-5)
    while(page.now<at){
      advance(Math.min(4,at-page.now))
      assert.equal(team.filter(v=>v.geom.stick).length,1)
      for(const [j,end] of [rod.tip,rod.end].entries()){
        assert(end.distanceTo(previous[j])<.40,'redirect step '+[n,j,page.now])
        previous[j].copy(end)
      }
      measure(rod,'redirected tap',cx,cz,k,places)
    }
    assert(u.pose.touching && !u.pose.flight && !team[0].pose.traveller?.arc)
    assert(measure(rod,'redirected tap',cx,cz,k,places)<.03)
    // Releasing a draw that began without a button works even outside
    // the regular pickup zone. A return through the bowl cannot double it.
    if(n===1){
      advance(220)
      const drawn=[x+1.68*r,y],before=events.length
      event('pointermove',...drawn,false,0)
      advance(1350)
      assert(u.pose.hover && u.path.free)
      event('pointerdown',...drawn)
      assert(contacts.has(1) && u.path.canRelease)
      event('pointerup',...drawn,false,0)
      advance(230)
      assert.equal(events.length,before+1)
      assert(events.at(-1).force>.95 && error(events.at(-1).angle,0)<1e-5)
    }
  }
  console.log('OK: '+checks+' held strikes on screen and on the mesh, '+swipes+' coalesced swipes, redirected pickups, hover to press')
}

// Measure the rendered lathe, independently of the motion solver.
// Distance to the convex envelope of bronze with a closed mouth, and to
// a full water cylinder. Negative values mean intrusion, in local radii.
{
  const {Mallet,headCamera,sceneFrame,settings,models,gripPoint,vessel,waterY,wetRadius}=api
  // A generatrix of the cylindrical pad is a single long edge in the
  // rendered mesh. Sample its interior too, especially over the far lip.
  const mesh=Array.from(models().mallet.attributes.position.array)
  for(let i=0;i<52;i++)for(let j=1;j<24;j++){
    const a=i*Math.PI/26
    mesh.push(.111*Math.sin(a),.04+.581*j/24,.111*Math.cos(a))
  }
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
  const desktop={team,places,state,w:1280,h:820}
  function sample(t,label,{team,places,state,w,h}=desktop) {
    for(const {pose} of team)pose.advance(t,api.ensembleRest)
    const frame=sceneFrame(team,t,state,w,h,pool)
    const visible=team.filter(u=>u.geom.stick)
    assert.equal(visible.length,1)
    assert.equal(frame.bowls.flat().filter(([name])=>name==='mallet').length,1)
    const {geom:{rod,place:[cx,cz,k]}}=visible[0]
    const slot=4*visible[0].i
    for(const [ends,p] of [[frame.deck.starts,rod.tip],[frame.deck.ends,rod.end]]){
      assert(Math.abs(ends[slot+3]-places.at(-1)[2])<1e-8,'one scale for the shadow across all three bowls')
      assert(Math.abs(ends[slot+2]-k*p.y)<1e-8,'shadow cast from the actual height')
    }
    const m=rod.matrix.elements
    const pos=[cx+k*m[12],k*m[13],cz+k*m[14]]
    if(prev)step=Math.max(step,Math.hypot(...pos.map((x,j)=>x-prev[j])))
    prev=pos
    measure(rod,label,cx,cz,k,places)
  }
  function measure(rod,label,cx=0,cz=0,k=1,seats=[[0,0,1]]) {
    const record=stats[label]??={wall:Infinity,water:Infinity}
    const m=rod.matrix.elements
    let closest=Infinity
    for(const [ox,oz,scale] of seats)for(let i=0;i<mesh.length;i+=3){
      const a=mesh[i],b=mesh[i+1],c=mesh[i+2]
      const x=(cx-ox+k*(a*m[0]+b*m[4]+c*m[8]+m[12]))/scale
      const y=k*(a*m[1]+b*m[5]+c*m[9]+m[13])/scale
      const z=(cz-oz+k*(a*m[2]+b*m[6]+c*m[10]+m[14]))/scale
      const r=Math.hypot(x,z)
      let gap=Math.max(y-1.006,r-1.005)
      if(gap<closest)for(const [u,v,w] of planes)gap=Math.max(gap,u*r+v*y-w)
      closest=Math.min(closest,gap)
      record.wall=Math.min(record.wall,gap)
      record.water=Math.min(record.water,Math.max(y-water,r-wet))
    }
    return closest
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
  // The 360 × 740 layout has two small bowls in front of one large one.
  // Keep the physical handle size while switching between local coordinate
  // systems that differ by more than a factor of three.
  const phone=headCamera(360,740,180,246.55,96.02,seat,seat,0,1,5.5835)
  const row=[[0,0,1],phone.seatAt(82.08,484.49,56.44),phone.seatAt(254.88,486.12,52.58)]
  const compact={w:360,h:740,places:row,state:{...state,camera:phone},
    team:row.map((place,i)=>({i,geom:phone.bowl(place),pose:new Mallet(),level:()=>0}))}
  prev=null;step=0
  sample(0,'portrait',compact)
  for(let t=4;t<=1600;t+=4){
    if(t===4)compact.team[0].pose.guide(-.8,t)
    if(t===400)compact.team[1].pose.guide(-1.4,t)
    if(t===800)compact.team[2].pose.guide(2.85,t)
    if(t===1200)compact.team[0].pose.guide(1.4,t)
    sample(t,'portrait',compact)
  }
  assert(step<.34,'portrait transfer in four milliseconds '+step)
  const tilt=rod=>Math.acos((rod.end.y-rod.tip.y)/1.407)*180/Math.PI
  const {newRod,striker,strikeGap,narrowRest,wideRest}=api
  // The resting handle on a phone lies almost tangent to the near rim.
  // Lifting it towards the left shoulder used to kick the wood up by
  // half a radius. On return a change of support plane could kick it out.
  // Measure both ends in space, including the automatic pickup.
  for(const [seat,angle,spin] of [[21,2.16,0],[56,2.814,0],[56,2.683,3.8],
    [58,2.509,7],[68,1.222,-7],[86,-2.32,0]])for(const auto of [false,true]){
    const p=new Mallet(),rod=newRod(),previous={},velocity={}
    p.advance(0,narrowRest)
    for(let t=0;t<=3720;t+=4){
      if(t<=240){
        const a=angle+t*spin/1000
        if(auto)p.aim(a,t,.11)
        else p.guide(a,t,strikeGap(.8*(t/700)**.8))
      }
      p.advance(t,narrowRest)
      striker(p,{seat},true,rod)
      for(const key of ['tip','end']){
        const point=rod[key]
        if(previous[key]){
          const d=point.clone().sub(previous[key])
          assert(d.length()<(t<=240 ? .25 : .115),'smooth pickup and return '+[seat,auto,key,t])
          if(velocity[key])assert(d.distanceTo(velocity[key])<.055,'no kick from clearance '+[seat,auto,key,t])
          velocity[key]=d
        }
        previous[key]=point.clone()
      }
      if(t%28===0&&(t<=240||t>=1692&&p.moving))measure(rod,'pickup')
    }
    assert(!p.moving,'arrived back on the mat '+[seat,angle,auto])
  }
  // On the broad right-hand draw the elbow used to carry the end well
  // outside the frame. Sample the entire accelerating stroke, with room
  // beyond the last marked point for the rounded end of the wood.
  for(const degrees of [21,30]){
    const a=degrees*Math.PI/180,r=.249*820
    const camera=headCamera(1280,820,640,.554*820,r,a,a,0,1,api.sceneLens(1280,820,r))
    const {view}=camera.bowl([0,0,1])
    const rod=newRod()
    for(let j=-8;j<=16;j++){
      const p=new Mallet()
      p.advance(0,wideRest)
      p.guide(j*Math.PI/32,1,strikeGap(1))
      for(let t=4;t<=420;t+=4)p.advance(t,wideRest)
      p.windUp(420,false,1)
      const {end}=p.swing
      for(let t=420;t<end;t+=4){
        p.advance(t,wideRest)
        striker(p,{seat:degrees},false,rod)
        assert(view.point(rod.end)[0]<1248,'keep a loaded right-hand draw in view')
      }
    }
  }
  for(const compact of [false,true])for(const seat of [21,86]){
    const rest=compact?narrowRest:wideRest,rod=newRod()
    const poseAt=p=>striker(p,{seat},compact,rod)
    const stroke=(angle,force,tool)=>{
      const p=new Mallet()
      p.guide(angle,0,strikeGap(force))
      p.advance(0,rest)
      assert(poseAt(p).position.toArray().every(Number.isFinite),'guide before first paint')
      for(let t=4;t<=420;t+=4)p.advance(t,rest)
      p.windUp(420,false,force)
      const {gap,duration,end}=p.swing
      let wrist=0
      for(let i=0;i<=24;i++){
        p.advance(i===24?end:420+duration*i/24,rest)
        poseAt(p)
        if(i===12){
          assert(p.gap>.70*gap&&p.gap<.85*gap,'accelerate towards contact')
          wrist=tilt(rod)
        }
        const distance=measure(rod,'swing')
        if(i===24)assert(p.touching&&distance<.022,'pad must actually reach the bronze '+[angle,force,distance])
      }
      const height=rod.tip.y,at=tilt(rod)
      p.strike(force,tool)
      let rebound=0
      for(let t=4;t<=276;t+=4){
        p.advance(end+t,rest);poseAt(p)
        if(!(t%12))measure(rod,'rebound')
        rebound=Math.max(rebound,p.recoil)
      }
      assert(p.gap>.01&&p.recoil<.02,'release the bell gently after the bounce')
      return {height,at,wrist,rebound}
    }
    const marks=[]
    for(const a of [0,Math.PI/2,Math.PI,-Math.PI/2]){
      const light=stroke(a,.22,0),firm=stroke(a,.98,0)
      assert(light.height>firm.height+.11&&firm.at>light.at+6,'lower a loaded strike '+[seat,a])
      assert(firm.wrist>firm.at+2,'turn the wrist during a loaded stroke')
      marks.push(firm.at)
    }
    assert(Math.max(...marks)-Math.min(...marks)>11,'vary the inclination around the rim')
    const [suede,wood,felt]=[0,1,2].map(tool=>stroke(.32,.92,tool).rebound)
    assert(wood>1.23*suede&&suede>1.3*felt,'tool-specific rebound '+[suede,wood,felt])
    for(const speed of [-3,3]){
      const p=new Mallet()
      p.grip=true;p.advance(0,rest)
      let lo=90,hi=0,previous
      for(let t=4;t<=2440;t+=4){
        const a=speed*t/1000
        p.guide(Math.atan2(Math.sin(a),Math.cos(a)),t);p.press(.74,.7,t);p.advance(t,rest)
        poseAt(p)
        if(t<300)continue
        if(previous)assert(previous.distanceTo(rod.end)<.036,'smooth wrist through the angle seam')
        lo=Math.min(lo,tilt(rod));hi=Math.max(hi,tilt(rod))
        previous=rod.end.clone()
        if(t%24===0)assert(measure(rod,'rub')<.019,'the pad follows the whole lip')
      }
      assert(hi-lo>6,'the elbow follows a continuous circle')
    }
  }
  playByHand(measure)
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
// Freehand (no-button) and direct quick-tap striking at the default 80% zoom
// and 21 deg seat: wide swings, soft strikes, handle-side diagonals, off-angle
// returns on all 8 directions, 60 Hz side switching and slipped quick taps.
{
  const {instrument}=require('./instrument.cjs')
  const page=instrument()
  const {run,move,fire}=page
  const ctx=run(`
    globalThis.devicePixelRatio=1
    terrace.daylight=()=>lightAt('day')
    const events=[]
    Unit.prototype.strike=function(r,force,angle,at){
      const voice={i:this.i,force,angle,at};events.push(voice);return voice
    }
    const paint=()=>{
      const t=performance.now()
      for(const u of units)u.advance(t)
      return sceneFrame(units,t,terrace.state,terrace.w,terrace.h,terrace.frame)
    }
    const show=(n=1)=>{
      stage.clientWidth=1280;stage.clientHeight=820
      Object.assign(settings,{seat:seated,elevation:seated,zoom:defaultZoom})
      count(n);parkInstrument();layout();paint();unlock()
      return units
    }
    ;({paint,show,vec,events,defaultZoom,seated})`)
  assert.equal(ctx.defaultZoom,.8)
  assert.equal(ctx.seated,21)
  const stage=page.$('stage')
  const ev=(type,x,y,buttons=0)=>{
    const e={clientX:x,clientY:y,buttons,button:0,pointerType:'mouse',
      timeStamp:page.now,pointerId:1,isTrusted:true,target:stage}
    if(type==='pointerdown'){for(const l of stage.listeners)if(l.type===type)l.fn(e)}
    else fire(type,e)
  }
  const step=dt=>{move(dt);ctx.paint()}
  // Wide 220px swing, gentle 140px/s tap, handle-side diagonals, front belly from mat
  for(const [label,deg,pullPx,diagDeg,speed,fromMat] of [
    ['wide 220px',0,220,0,400,false],
    ['soft 140px/s',0,45,0,140,false],
    ['right toward handle',0,60,-25,400,false],
    ['far lip diag',-90,60,30,400,false],
    ['front belly from mat',45,84,0,400,true],
  ]){
    const [u]=ctx.show(1),{x,y,view}=u.geom,a=deg*Math.PI/180
    const [px,py]=fromMat?view.point(ctx.vec(.96*Math.cos(a),.60,.96*Math.sin(a))):view.point(ctx.vec(Math.cos(a),1,Math.sin(a)))
    const dir=Math.atan2(py-y,px-x)+diagDeg*Math.PI/180
    if(fromMat){ev('pointerdown',x,y,1);step(20);ev('pointerup',x,y,0);step(2200);ev('pointermove',px,py,0);step(16)}
    else{ev('pointerdown',px,py,1);step(24);ev('pointerup',px,py,0);step(160)}
    const before=ctx.events.length
    const outSteps=Math.max(4,Math.round(pullPx/12))
    for(let i=1;i<=outSteps;i++){
      const d=pullPx*i/outSteps
      ev('pointermove',px+d*Math.cos(dir),py+d*Math.sin(dir),0);step(16)
      assert(u.pose.seen!==-Infinity,'no drop during freehand pull: '+label)
    }
    const inSteps=Math.max(2,Math.round(1000*(pullPx+20)/(speed*16)))
    for(let i=1;i<=inSteps;i++){
      const f=i/inSteps,d=pullPx*(1-f)-20*f
      ev('pointermove',px+d*Math.cos(dir),py+d*Math.sin(dir),0);step(16)
    }
    step(120)
    assert.equal(ctx.events.length,before+1,'freehand strike: '+label)
  }
  // Off-angle returns (+25 deg) on all 8 directions at 21 deg
  for(const deg of [0,45,90,135,180,-135,-90,-45]){
    const [u]=ctx.show(1),{x,y,view}=u.geom,a=deg*Math.PI/180
    const [px,py]=view.point(ctx.vec(Math.cos(a),1,Math.sin(a)))
    const dir=Math.atan2(py-y,px-x)
    ev('pointerdown',px,py,1);step(20);ev('pointerup',px,py,0);step(160)
    const before=ctx.events.length
    for(let i=1;i<=6;i++){ev('pointermove',px+(70*i/6)*Math.cos(dir),py+(70*i/6)*Math.sin(dir),0);step(16)}
    const [tx,ty]=view.point(ctx.vec(Math.cos(a+.43),1,Math.sin(a+.43)))
    const sx=px+70*Math.cos(dir),sy=py+70*Math.sin(dir)
    for(let i=1;i<=5;i++){ev('pointermove',sx+(tx-sx)*i/5,sy+(ty-sy)*i/5,0);step(16)}
    step(120)
    assert.equal(ctx.events.length,before+1,'off-angle freehand return deg='+deg)
  }
  // Consecutive freehand strikes across 12 sides on the same bowl without clicking
  {
    const [u]=ctx.show(1),{x,y,view}=u.geom
    ev('pointerdown',x,y,1);step(20);ev('pointerup',x,y,0);step(200)
    for(const deg of [0,180,-90,90,45,-45,135,0,90,-135,0,-90]){
      const a=deg*Math.PI/180,[px,py]=view.point(ctx.vec(Math.cos(a),1,Math.sin(a)))
      const dir=Math.atan2(py-y,px-x),before=ctx.events.length
      ev('pointermove',px,py,0);step(16)
      for(let i=1;i<=6;i++){ev('pointermove',px+i*12*Math.cos(dir),py+i*12*Math.sin(dir),0);step(16)}
      for(let i=5;i>=-2;i--){ev('pointermove',px+i*12*Math.cos(dir),py+i*12*Math.sin(dir),0);step(16)}
      step(120)
      assert.equal(ctx.events.length,before+1,'consecutive freehand side deg='+deg)
    }
  }
  // Quick click-taps with natural 12-22px slip never vanish into silent rim sliding
  for(const [n,dx,dy] of [[1,0,18],[1,0,22],[1,-8,18],[1,10,16],[3,-8,10]]){
    const [u]=ctx.show(n),[px,py]=u.geom.view.point(ctx.vec(1,1,0)),before=ctx.events.length
    ev('pointerdown',px,py,1);step(20)
    ev('pointermove',px+dx,py+dy,1);step(20)
    ev('pointerup',px+dx,py+dy,0);step(120)
    assert.equal(ctx.events.length,before+1,'quick tap slip '+[n,dx,dy])
  }
  // Circling away from a freehand backswing (e.g. from right side down below
  // the cushion) must abandon the old draw so the mallet never freezes.
  {
    const [u]=ctx.show(1),{x,y,r,view}=u.geom
    const [rx,ry]=view.point(ctx.vec(1,1,0))
    ev('pointerdown',rx,ry,1);step(20);ev('pointerup',rx,ry,0);step(160)
    for(let i=1;i<=6;i++){ev('pointermove',rx+i*14,ry,0);step(16)}
    assert(u.path.free && Math.abs(u.pose.target)<.2)
    for(let i=1;i<=12;i++){
      const a=(i/12)*Math.PI/2,rad=1.5-.25*(i/12)
      ev('pointermove',x+rad*r*Math.cos(a),y+rad*r*Math.sin(a),0);step(16)
    }
    step(180)
    assert(!u.path.free && Math.abs(u.pose.target-Math.PI/2)<.25 && u.pose.gap<.05,'mallet follows cursor instead of freezing')
    // Also never stay frozen on this.stop after a strike when moving outside.
    ev('pointermove',rx,ry,0);step(16)
    for(let i=1;i<=6;i++){ev('pointermove',rx+i*12,ry,0);step(16)}
    for(let i=5;i>=-1;i--){ev('pointermove',rx+i*12,ry,0);step(16)}
    step(300)
    ev('pointermove',x,y+1.25*r,0);step(16)
    ev('pointermove',x-15,y+1.22*r,0);step(16)
    step(180)
    assert(!u.path.stop && Math.abs(u.pose.target-Math.PI/2)<.35,'stop clears cleanly after follow-through')
  }
}
console.log('OK: grip projection, long draws, return, repeated strikes, jitter, cancellation, hovering, freehand and re-gripping')
