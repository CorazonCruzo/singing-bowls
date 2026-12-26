'use strict'
// Pointer, wheel, tuner and keyboard of the main instrument.
// The pointer stays with the bowl it started on, even over another bowl.
function bowlScore(u,e){
  const p=u.locate(e)
  return (p.r<=1.05||p.body)?p.screen-4:p.screen
}
function closestBowl(e){
  return units.reduce((a,b)=>bowlScore(a,e)<=bowlScore(b,e)?a:b)
}
// Controls keep the whole gesture. A practice or a tape that plays by itself
// (studio.blocked) only keeps the bowls, the player can still look around.
// Two fingers on the scenery change the scale. A finger on a bowl plays on.
let pinch=null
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
  lookDrag=pinch=null
  lastPan=-Infinity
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
  if(samples?.length>1){
    for(const sample of samples)u.move(sample)
  }else u.move(e)
}
stage.addEventListener('pointerdown',e=>{
  if(e.button!==0||overControls(e)||pinch||lookDrag&&e.pointerType!=='touch')return
  withdrawn=true
  hoverAfter=-Infinity
  const near=closestBowl(e),np=near.locate(e)
  const holder=units.find(u=>u.handleAt(e)>=0)
  const u=holder&&(holder===near||(np.r>1.08&&!np.body))?holder:near
  if(e.isTrusted)stage.setPointerCapture(e.pointerId)
  const p=u===near?np:u.locate(e)
  const farR=units.length>1?1.52:1.62, farScreen=units.length>1?1.36:1.44
  if(studio?.blocked()||(e.shiftKey&&!terrace.still)||(u.handleAt(e)<0&&p.r>farR&&p.screen>farScreen&&!e.target.closest('.metal'))){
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
  if(uiOpen())return
  if(pinch){
    if(!pinch.fingers.has(e.pointerId))return
    pinch.fingers.set(e.pointerId,{x:e.clientX,y:e.clientY})
    changeView(settings.elevation,settings.yaw,pinch.zoom*spread()/pinch.from)
    return
  }
  if(lookDrag?.id===e.pointerId){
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
  const u=drawing&&drawing!==near&&drawing.locate(e).screen<=2.1&&(near.locate(e).r>1.15&&!near.locate(e).body)?drawing:near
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
// Keep a horizontal two-finger look gesture over the scenery even if
// the rim passes under the cursor. A vertical scroll still zooms.
let lastScrollHint=-Infinity, lastPan=-Infinity
stage.addEventListener('wheel',e=>{
  if(e.ctrlKey||e.metaKey||overControls(e)||contacts.size||lookDrag||pinch)return
  e.preventDefault()
  const u = closestBowl(e)
  const p = u.locate(e)
  const onBowl=!studio?.blocked()&&(p.screen<=1.20||u.handleAt(e)>=0||p.t-u.scroll.last<250)
  const horizontal=Math.abs(e.deltaX)>.32*Math.abs(e.deltaY)
  if(!terrace.still&&e.deltaMode===0&&(p.t-lastPan<190||(!onBowl&&horizontal))){
    if(p.t-lastPan>=190)units.forEach(u=>u.leaveRim())
    lastPan=p.t
    const target=gaze||settings
    const [tilt,yaw]=turnView(terrace.state.camera,target.elevation*radians,target.yaw,0,0,-e.deltaX,-e.deltaY)
    turnHead(tilt/radians,yaw)
    return
  }
  if (onBowl && !studio?.noRub()) {
    if (room?.ctx.state !== 'running' && navigator.userActivation?.hasBeenActive) unlock()
    if (room?.ctx.state !== 'running') {
      if (p.t - lastScrollHint > 2400) notice(()=>tr('unlock'))
      lastScrollHint = p.t
      return
    }
    u.roll(e)
    return
  }
  changeView(settings.elevation,settings.yaw,settings.zoom-e.deltaY*.00072)
},{passive:false})
const input=$('frequency'),steps=$('steps')
function showPitch(hz){
  const i=nearest(hz)
  steps.value=i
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
window.onblur=()=>{contacts.clear();lookDrag=pinch=null;units.forEach(u=>{u.up(true);u.key=0})}
document.onvisibilitychange=()=>{
  if(!document.hidden)return
  if(!studio?.background())hush()
  // Timers are about to slow down. Hand over the music well ahead.
  else conduct(performance.now())
}
count(1)
