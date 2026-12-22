'use strict'
// Pointer, wheel, tuner and keyboard of the main instrument.
// The pointer stays with the bowl it started on, even over another bowl.
function closestBowl(e){
  return units.reduce((a,b)=>a.locate(e).r<=b.locate(e).r?a:b)
}
// Controls keep the whole gesture. A practice or a tape that plays by itself
// (studio.blocked) only keeps the bowls, the player can still look around.
const overControls=e=>e.target.closest('dialog,header,footer,.drawer,.tune')||document.querySelector('dialog[open]')
// A trackpad can reverse between animation frames. Preserve the peak of
// that backswing on browsers that group multiple samples in one event.
function moveMallet(u,e){
  const samples=e.getCoalescedEvents?.()
  if(samples?.length>1){
    for(const sample of samples)u.move(sample)
  }else u.move(e)
}
stage.addEventListener('pointerdown',e=>{
  if(e.button!==0||overControls(e)||lookDrag)return
  const u=units.find(u=>u.handleAt(e)>=0)||closestBowl(e)
  if(e.isTrusted)stage.setPointerCapture(e.pointerId)
  const p=u.locate(e)
  if(studio?.blocked()||(e.shiftKey&&!terrace.still)||(u.handleAt(e)<0&&p.r>1.37&&p.screen>1.13&&!e.target.closest('.metal'))){
    if(!contacts.size&&!terrace.still){
      units.forEach(u=>u.leaveRim())
      lookDrag={id:e.pointerId,x:e.clientX,y:e.clientY}
    }
    return
  }
  if(u.pose.grip)return
  contacts.set(e.pointerId,u)
  u.down(e)
})
document.addEventListener('pointermove',e=>{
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
  const u=e.buttons||overControls(e)?null:closestBowl(e)
  for(const other of units)if(other!==u)other.leaveRim()
  if(u&&!u.pose.grip)moveMallet(u,e)
})
stage.addEventListener('pointerleave',e=>{
  if(e.pointerType!=='touch')units.forEach(u=>u.leaveRim())
})
for(const name of ['pointerup','pointercancel','lostpointercapture']){
  document.addEventListener(name,e=>{
    if(lookDrag?.id===e.pointerId)lookDrag=null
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
  if(e.ctrlKey||e.metaKey||overControls(e)||contacts.size||lookDrag)return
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
      if (p.t - lastScrollHint > 2400) notice('Нажмите на чашу один раз, чтобы включить звук')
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
function openTuner(u){
  editing=u
  $('sustain').lastChild.textContent=u.locked?'Остановить пение':'Включить пение'
  $('tunerTitle').textContent='Чаша '+(u.i+1)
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
  editing.tune(frequency())
  $('tuner').close()
}
$('tuner').onclose=()=>{preview?.stop();preview=null}
$('dismiss').onclick=()=>$('tuner').close()
document.onkeydown=e=>{
  if(document.querySelector('dialog[open]')||e.ctrlKey||e.altKey||e.metaKey)return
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
  if(studio?.blocked())return
  const u=units[+e.key-1]
  if(u&&!e.repeat){cancelChimes();u.hit(.8);if(!studio?.noRub()){u.key=performance.now();keepTime()}}
}
document.onkeyup=e=>{const u=units[+e.key-1];if(u){u.key=0;if(!u.locked)u.unhum()}}
window.onblur=()=>{contacts.clear();lookDrag=null;units.forEach(u=>{u.up(true);u.key=0})}
document.onvisibilitychange=()=>{
  if(!document.hidden)return
  if(!studio?.background())hush()
  // Timers are about to slow down. Hand over the music well ahead.
  else conduct(performance.now())
}
count(1)
