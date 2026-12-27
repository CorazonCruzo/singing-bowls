'use strict'
// Pointer, wheel, tuner and keyboard of the main instrument.
// The pointer stays with the bowl it started on, even over another bowl.
function bowlScore(u,e){
  const p=u.locate(e)
  return p.edge===0 ? p.screen-4 : p.edge
}
function closestBowl(e){
  return units.reduce((a,b)=>bowlScore(a,e)<=bowlScore(b,e)?a:b)
}
// Controls keep the whole gesture. A practice or a tape that plays by itself
// (studio.blocked) only keeps the bowls, the player can still look around.
// Two fingers on the scenery change the scale. A finger on a bowl plays on.
let pinch=null,nativeZoom=null,swipe=null
function spread(){
  const [a,b]=pinch.fingers.values()
  return Math.max(20,Math.hypot(a.x-b.x,a.y-b.y))
}
const overControls=e=>uiOpen()||e.target.closest('dialog,header,footer,.drawer,.tune')
let hoverAfter=-Infinity,withdrawn=true
function parkInstrument(){
  for(const id of [...contacts.keys(),lookDrag?.id,...(pinch?.fingers.keys()??[])]){
    if(id!=null&&stage.hasPointerCapture(id))stage.releasePointerCapture(id)
  }
  contacts.clear()
  lookDrag=pinch=nativeZoom=swipe=null
  cancelChimes()
  for(const u of units){
    u.up(true)
    u.leaveRim()
    u.key=0
    if(!u.locked)u.unhum()
    u.pose=new Mallet()
  }
  body.classList.remove('immersed')
  withdrawn=false
  hoverAfter=performance.now()+450
}
// A trackpad can reverse between animation frames. Preserve the peak of
// that backswing on browsers that group multiple samples in one event.
function moveMallet(u,e){
  if(uiOpen())return
  const samples=e.getCoalescedEvents?.()
  // Some devices give us a single intermediate pen sample and a more
  // recent endpoint. Do not lose either the turn or the final pressure.
  if(samples?.length){
    for(const sample of samples)u.move(sample)
    const last=samples.at(-1)
    if(last.clientX===e.clientX&&last.clientY===e.clientY&&last.pressure===e.pressure)return
  }
  u.move(e)
}
stage.addEventListener('pointerdown',e=>{
  if(overControls(e)||pinch||nativeZoom||lookDrag&&e.pointerType!=='touch')return
  swipe=null
  if(e.button===2&&e.pointerType==='mouse'&&!contacts.size){
    e.preventDefault()
    if(e.isTrusted)stage.setPointerCapture(e.pointerId)
    units.forEach(u=>u.leaveRim())
    lookDrag={id:e.pointerId,orbit:true,y:e.clientY}
    return
  }
  if(e.button!==0||lookDrag?.orbit)return
  withdrawn=true
  hoverAfter=-Infinity
  const near=closestBowl(e),np=near.locate(e)
  const holder=units.find(u=>u.handleAt(e)>=0)
  const drawn=units.find(u=>u.holdingDraw(e))
  const u=nearMetal(np)?near:drawn||holder||near
  if(e.isTrusted)stage.setPointerCapture(e.pointerId)
  const p=u===near?np:u.locate(e)
  // Allow a full draw beyond the visible silhouette, including above the
  // far lip. The rest of the background stays available for the camera.
  const beyond=p.edge>Math.max(22/u.geom.r,units.length>1?.39:.51)
  if(studio?.blocked()||(e.shiftKey&&!terrace.still)||(!holder&&!drawn&&beyond)){
    if(lookDrag){
      const {id,x,y}=lookDrag
      lookDrag=null
      pinch={fingers:new Map([[id,{x,y}],[e.pointerId,{x:e.clientX,y:e.clientY}]]),zoom:settings.zoom}
      pinch.from=spread()
    }else if(!contacts.size&&(!terrace.still||e.pointerType==='touch')){
      units.forEach(u=>u.leaveRim())
      lookDrag={id:e.pointerId,x:e.clientX,y:e.clientY}
    }
    return
  }
  if(u.pose.grip||lookDrag)return
  for(const other of units)if(other!==u)other.leaveRim()
  contacts.set(e.pointerId,u)
  u.down(e)
})
document.addEventListener('pointermove',e=>{
  if(uiOpen()||nativeZoom)return
  if(pinch){
    if(!pinch.fingers.has(e.pointerId))return
    pinch.fingers.set(e.pointerId,{x:e.clientX,y:e.clientY})
    changeView(settings.elevation,settings.yaw,pinch.zoom*spread()/pinch.from)
    return
  }
  if(lookDrag?.id===e.pointerId){
    if(lookDrag.orbit){
      const dy=lookDrag.y-e.clientY
      lookDrag.y=e.clientY
      if(dy)orbitBy(lookDrag,dy*105/stage.clientHeight)
      return
    }
    const target=gaze||settings
    const [tilt,yaw]=turnView(terrace.state.camera,target.elevation*radians,target.yaw,
      lookDrag.x,lookDrag.y,e.clientX,e.clientY)
    lookDrag.x=e.clientX
    lookDrag.y=e.clientY
    turnHead(tilt/radians,yaw)
    return
  }
  if(lookDrag)return
  if(room?.ctx.state==='closed'||studio?.noRub())return
  const active=contacts.get(e.pointerId)
  if(active){moveMallet(active,e);return}
  if(e.pointerType==='touch')return
  // A slow frame can outlast any deadline. A mouse left over a new
  // bowl must actually leave the pickup zone and come back, or press.
  const near=e.buttons||overControls(e)?null:closestBowl(e)
  if(!withdrawn||performance.now()<hoverAfter){
    withdrawn=!e.buttons&&(!near||near.locate(e).screen>1.34)
    return
  }
  const drawing=near&&units.find(v=>v.pose.hover&&v.path.free)
  const u=drawing&&drawing!==near&&drawing.locate(e).screen<=2.1&&!nearMetal(near.locate(e))?drawing:near
  for(const other of units)if(other!==u)other.leaveRim()
  if(u&&!u.pose.grip)moveMallet(u,e)
})
stage.addEventListener('pointerleave',e=>{
  if(e.pointerType!=='touch')units.forEach(u=>u.leaveRim())
})
for(const name of ['pointerup','pointercancel','lostpointercapture']){
  document.addEventListener(name,e=>{
    if(lookDrag?.id===e.pointerId)lookDrag=null
    if(pinch?.fingers.delete(e.pointerId)){
      // The finger that stays goes on looking around.
      const [[id,at]]=pinch.fingers
      pinch=null;lookDrag={id,...at}
    }
    const active=contacts.get(e.pointerId)
    if(active){
      // A fast trackpad gesture can end between two pointermove events.
      if(name==='pointerup'&&active.pose.grip&&!studio?.noRub())active.move(e)
      active.up(name!=='pointerup',e.timeStamp,e)
      // On a touch screen only the release counts as permission for sound.
      if(name==='pointerup')unlock()
    }
    contacts.delete(e.pointerId)
  })
}
stage.addEventListener('contextmenu',e=>{if(!overControls(e))e.preventDefault()})
// WebKit reports absolute scale relative to gesturestart. Touchscreen
// pointers keep their own pinch. Ignore duplicate wheel events.
for(const type of ['gesturestart','gesturechange','gestureend']){
  stage.addEventListener(type,e=>{
    if(type==='gestureend')nativeZoom=null
    if(overControls(e))return
    e.preventDefault()
    if(type==='gestureend'||contacts.size||lookDrag||pinch)return
    if(type==='gesturestart'){
      units.forEach(u=>u.leaveRim())
      nativeZoom=(gaze||settings).zoom/(e.scale||1)
      swipe=null
    }else if(nativeZoom&&e.scale>0)zoomView(nativeZoom*e.scale)
  },{passive:false})
}
// WheelEvent has no device type. Lines/pages and common fixed pixel
// detents indicate a wheel. A continuous swipe retains its initial
// axis and owner even if the moving bowl passes under the cursor.
function wheelStep(e){
  if(e.deltaMode)return true
  const y=Math.abs(e.deltaY)
  return !e.deltaX&&y>0&&(y%100===0||y%120===0||y>=48&&Math.abs(e.wheelDeltaY)===120)
}
let lastScrollHint=-Infinity
stage.addEventListener('wheel',e=>{
  if(overControls(e))return
  e.preventDefault()
  if(contacts.size||lookDrag||pinch||nativeZoom||!units[0]?.geom)return
  const unit=e.deltaMode===1?32:e.deltaMode===2?180:1
  const modified=e.ctrlKey||e.metaKey
  const modifier=modified?'zoom':e.shiftKey?'orbit':''
  const t=performance.now()
  if(!swipe||t-swipe.last>180||swipe.modifier!==modifier||swipe.mode!==e.deltaMode||!units.includes(swipe.u)||
      Math.hypot(e.clientX-swipe.x,e.clientY-swipe.y)>16){
    const u=closestBowl(e),p=u.locate(e)
    const bowl=!studio?.noRub()&&(p.r<=1.15||p.body||u.handleAt(e)>=0)
    const horizontal=!terrace.still&&Math.abs(e.deltaX)>Math.abs(e.deltaY)
    const route=modifier||(bowl?'sing':wheelStep(e)?'zoom':horizontal?'pan':'orbit')
    swipe={route,modifier,mode:e.deltaMode,x:e.clientX,y:e.clientY,u}
    if(route==='sing')stopView()
    else units.forEach(v=>v.leaveRim())
  }
  swipe.last=t
  const {route,u}=swipe
  if(route==='zoom'){
    // Fine ctrl-wheel deltas are a touchpad pinch. A detent with
    // Ctrl or Cmd should have the same scale as an ordinary detent.
    const gain=modified&&!wheelStep(e) ? .007 : .00085
    zoomView((gaze||settings).zoom*Math.exp(-e.deltaY*unit*gain))
    return
  }
  if(route==='orbit'){
    // Shift may move the wheel delta to the horizontal axis.
    const delta=e.deltaY||(e.shiftKey?e.deltaX:0)
    if(delta)orbitBy(swipe,-delta*unit*(e.shiftKey ? .055 : .093))
    return
  }
  if(route==='pan'){
    const {elevation,yaw}=gaze||settings
    turnHead(elevation,yaw-.96*e.deltaX/terrace.state.camera.focal)
    return
  }
  if(units.includes(u)&&!studio?.noRub()){
    if (room?.ctx.state !== 'running' && navigator.userActivation?.hasBeenActive) unlock()
    if (room?.ctx.state !== 'running') {
      if (t - lastScrollHint > 2400) notice(()=>tr('unlock'))
      lastScrollHint = t
      return
    }
    u.roll(e)
  }
},{passive:false})
const input=$('frequency'),steps=$('steps')
function showPitch(hz){
  const i=nearest(hz)
  setRange(steps,i)
  $('selected').textContent=(Math.abs(ladder[i].hz-hz)>.006?'≈ ':'')+ladder[i].name
  steps.setAttribute('aria-valuetext',$('selected').textContent)
  $('lower').disabled=hz/2<60
  $('higher').disabled=hz*2>1100
}
function pick(i){
  const hz=ladder[snap(i)].hz
  input.value=Number(hz.toFixed(2))
  showPitch(hz)
}
function tunerLabels(u){
  $('sustain').lastChild.textContent=tr(u.locked?'stopSong':'startSong')
  $('tunerTitle').textContent=tr('bowl',u.i+1)
}
function openTuner(u){
  editing=u
  tunerLabels(u)
  input.value=Number(values[u.i].toFixed(2))
  showPitch(values[u.i])
  $('tuner').showModal()
}
steps.oninput=()=>pick(+steps.value)
input.oninput=()=>{if(input.validity.valid)showPitch(input.valueAsNumber)}
function octave(scale){
  if(!input.reportValidity())return
  const hz=frequency()*scale
  if(hz<60||hz>1100)return
  input.value=Number(hz.toFixed(2))
  showPitch(hz)
}
$('stepDown').onclick=()=>pick(nearest(input.valueAsNumber||values[editing.i])-1)
$('stepUp').onclick=()=>pick(nearest(input.valueAsNumber||values[editing.i])+1)
$('sustain').onclick=()=>{
  if(!editing.locked){
    if(!input.reportValidity())return
    editing.tune(frequency(),false)
  }
  editing.lock.click()
  $('tuner').close()
}
$('lower').onclick=()=>octave(.5)
$('higher').onclick=()=>octave(2)
function frequency(){
  const hz=input.valueAsNumber,exact=ladder[nearest(hz)].hz
  return Math.abs(hz-exact)<.005?exact:hz
}
$('listen').onclick=()=>{
  if(!input.reportValidity())return
  unlock();preview?.stop();preview=new Bronze(room,frequency(),editing.i,soundProfile());preview.hit(.64)
}
$('tone').onsubmit=e=>{
  e.preventDefault()
  editing.tune(frequency(),false)
  $('tuner').close()
}
$('tuner').onclose=()=>{preview?.stop();preview=null}
$('dismiss').onclick=()=>$('tuner').close()
// Digits by their place on the keyboard: with Shift, and in some layouts
// without it, the same key prints another sign.
const bowlOf=e=>units[(/^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1]??e.key)-1]
const glances={ArrowLeft:[0,6],ArrowRight:[0,-6],ArrowUp:[-5,0],ArrowDown:[5,0]}
const scales={'+':1.06,'=':1.06,'-':1/1.06}
document.onkeydown=e=>{
  if(uiOpen()||e.ctrlKey||e.altKey||e.metaKey)return
  if(e.code==='Space'){
    if(e.target.matches('button:not(.metal),input,select')&&e.target.matches(':focus-visible'))return
    e.preventDefault()
    if(!e.repeat){
      if(studio)studio.silence()
      else hush()
    }
    return
  }
  if(e.key==='Home'&&!e.target.matches('input,select,textarea')&&!contacts.size){
    e.preventDefault()
    lookDrag=null
    centerView()
    return
  }
  if(Object.hasOwn(glances,e.key)||Object.hasOwn(scales,e.key)){
    // Sliders and lists keep their own arrows.
    if(e.target.matches('input,select,textarea')||contacts.size||lookDrag||pinch)return
    e.preventDefault()
    const {elevation,yaw}=gaze||settings,[down,left]=glances[e.key]??[]
    if(glances[e.key])turnHead(elevation+down,yaw+left*radians)
    else changeView(elevation,yaw,settings.zoom*scales[e.key])
    return
  }
  if(studio?.blocked())return
  const u=bowlOf(e)
  if(u&&!e.repeat){
    cancelChimes();u.hit(.8,e.shiftKey?softly:plainly)
    if(!studio?.noRub()){u.key=performance.now();u.keyForce=e.shiftKey?.4:.8;keepTime()}
  }
}
document.onkeyup=e=>{const u=bowlOf(e);if(u){u.key=0;if(!u.locked)u.unhum()}}
window.onblur=()=>{contacts.clear();lookDrag=pinch=nativeZoom=swipe=null;units.forEach(u=>{u.up(true);u.key=0})}
document.onvisibilitychange=()=>{
  if(!document.hidden)return
  if(!studio?.background())hush()
  // Timers are about to slow down. Hand over the music well ahead.
  else conduct(performance.now())
}
count(1)
