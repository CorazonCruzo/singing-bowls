'use strict'
// The same three turned handles as in the Canvas edition.
document.querySelectorAll('#mallets i').forEach((sample,i)=>{
  sample.style.backgroundImage='url('+bowlArt['stick'+i]+')'
})
const compact=matchMedia('(max-width:760px)')
function moveModes(){
  const parent=compact.matches?$('miniModes'):$('modes')
  for(const id of modesUI)parent.append($(id))
  $('modes').hidden=compact.matches
}
compact.addEventListener('change',moveModes)
moveModes()

let opened=null,hideInterface
// Return the focus only after a deliberate close. A press elsewhere has
// already moved it. In a practice the button itself is hidden.
function closeDrawer(back=false){
  if(!opened)return
  const button=document.querySelector('[aria-controls="'+opened.id+'"]')
  opened.querySelector('.sliding')?.classList.remove('sliding')
  opened.hidden=true
  button.setAttribute('aria-expanded','false')
  opened=null
  parkInstrument()
  if(!back)return
  button.focus()
  if(document.activeElement!==button)$('menuButton').focus()
}
function openDrawer(button){
  const el=$(button.getAttribute('aria-controls')),already=opened===el
  closeDrawer(already)
  if(already)return
  parkInstrument()
  stopView()
  el.hidden=false;opened=el;button.setAttribute('aria-expanded','true')
  el.scrollTop=0
  const first=el.querySelector('#seatHeight')||el.querySelector('[aria-pressed=true]')||el.querySelector('input')
  first.focus({preventScroll:true})
}
for(const b of document.querySelectorAll('footer [aria-controls]'))b.onclick=()=>openDrawer(b)
for(const b of document.querySelectorAll('.drawer .close'))b.onclick=()=>closeDrawer(true)
// Native touch dragging can clear :active as soon as the thumb moves.
// The touch sequence still ends on the original range, even off the panel.
for(const field of document.querySelectorAll('#placePanel input[type=range]')){
  for(const name of ['touchstart','touchend','touchcancel']){
    field.addEventListener(name,e=>field.classList.toggle('sliding',e.targetTouches.length>0),{passive:true})
  }
}
$('placeMenu').onclick=()=>openDrawer($('placeButton'))
// beforetoggle runs synchronously even for a form submission or native Escape.
// Older engines notify via the open attribute before the next input event.
for(const d of document.querySelectorAll('dialog')){
  const park=()=>{
    closeDrawer()
    stopView()
    parkInstrument()
  }
  if('onbeforetoggle' in d)d.addEventListener('beforetoggle',park)
  else new MutationObserver(park).observe(d,{attributes:true,attributeFilter:['open']})
}
// The outside press owns the whole sequence, including a retargeted click.
const dismissing=new Set()
function absorb(e){
  e.preventDefault()
  e.stopImmediatePropagation()
}
document.addEventListener('pointerdown',e=>{
  dismissing.delete(e.pointerId)
  const dialog=document.querySelector('dialog[open]')
  if(dialog){
    if(e.target!==dialog)return
    const b=dialog.getBoundingClientRect()
    if(e.clientX>=b.left&&e.clientX<=b.right&&e.clientY>=b.top&&e.clientY<=b.bottom)return
  }else if(!opened||opened.contains(e.target))return
  dismissing.add(e.pointerId)
  absorb(e)
  if(dialog)dialog.close()
  else closeDrawer()
},true)
for(const name of ['pointerup','pointercancel','click']){
  document.addEventListener(name,e=>{
    if(!dismissing.has(e.pointerId))return
    if(name!=='pointerup')dismissing.delete(e.pointerId)
    else setTimeout(()=>dismissing.delete(e.pointerId),500)
    absorb(e)
  },true)
}
// Only the first gesture gets a follow-up hint. Turning the camera should
// leave the playing instructions available until the player tries the bowl.
stage.addEventListener('pointerdown',e=>{
  if(!contacts.has(e.pointerId)||body.dataset.mode!=='play')return
  if(body.dataset.draw){
    body.classList.add('touched')
    return
  }
  body.dataset.draw='hold'
  setTimeout(()=>body.classList.add('touched'),5200)
})
document.addEventListener('pointerup',e=>{
  if(body.dataset.draw==='hold'&&e.pointerType==='mouse')body.dataset.draw='flick'
})
document.addEventListener('pointercancel',()=>{
  if(body.dataset.draw)body.classList.add('touched')
})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!document.querySelector('dialog[open]'))closeDrawer(true)
})
function reveal(e){
  if(e.type==='pointermove'&&contacts.size)return
  body.classList.remove('immersed')
  clearTimeout(hideInterface)
  hideInterface=setTimeout(()=>{
    if(!reduce&&!uiOpen()&&
      (contacts.size||units.some(u=>u.locked)||practice||playing))body.classList.add('immersed')
  },3100)
}
for(const evt of ['pointerdown','pointermove','pointerup','keydown','focusin'])document.addEventListener(evt,reveal)

function mark(group,id){
  Array.from(group.children).forEach((el,i)=>pressed(el,i===id))
}
function space(id){
  settings.place=id;body.dataset.place=id
  mark(document.querySelector('.scenery'),id)
  if(!playing)room?.space(id)
  $('lighting').hidden=id===2
  $('motion').parentElement.hidden=id===2
  layout()
}
function syncLighting(){
  const select=$('daytime')
  select.value=settings.daytime
  const local=localLight(new Date().getHours())
  select.options[0].textContent=tr('auto')+' · '+(lang==='de'?tr(local):tr(local).toLocaleLowerCase(lang))
  select.refreshChoices?.()
  if(document.body.dataset.light!==currentLight(settings.daytime)||terrace.late)layout()
}
$('daytime').onchange=e=>{
  settings.daytime=e.target.value
  syncLighting();rememberSpace()
}
// By the clock the light moves on in steps too small to be seen.
setInterval(()=>{if(!document.hidden&&settings.daytime==='auto')syncLighting()},10000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncLighting()})
function markScale(id,value,output,suffix){
  const field=$(id)
  setRange(field,value)
  const text=Number(field.value).toLocaleString(lang)+suffix
  if($(output).value!==text)$(output).value=text
  if(field.getAttribute('aria-valuetext')!==text)field.setAttribute('aria-valuetext',text)
  return text
}
function markView(){
  const angle=settings.seat
  pressed($('front'),angle===seated)
  pressed($('higherView'),angle===50)
  pressed($('above'),angle===overhead)
  const degrees=markScale('seatHeight',angle,'angleValue','°')
  $('angleHint').textContent=degrees
  $('placeButton').title=tr('place')+' · '+tr('view')+' '+degrees
  const home=Math.abs(settings.yaw)<.001 && Math.abs(settings.elevation-settings.seat)<.05
  $('recenter').hidden=Math.abs(settings.zoom-defaultZoom)<.001 && home
  body.classList.toggle('looking',!home)
  $('tilt').max=maxPitch(settings.seat)
  markScale('tilt',settings.elevation,'tiltValue','°')
  markScale('zoom',settings.zoom*100,'zoomValue',' %')
}
function changeView(tilt,yaw,zoom,seat=settings.seat){
  returning=gaze=null
  settings.seat=seat
  settings.elevation=terrace.still?seat:clip(tilt,lookUp,maxPitch(seat))
  settings.yaw=terrace.still?0:clip(yaw,-panLimit,panLimit)
  settings.zoom=clip(zoom,.72,1.29)
  terrace.moved=true
  wake()
}
let returning,gaze,saveAngle
function keepAngle(){
  if(settings.height===settings.seat)return
  settings.height=settings.seat
  clearTimeout(saveAngle)
  saveAngle=setTimeout(rememberSpace,190)
}
function stopView(){
  // Freeze an interrupted glide at the nearest half degree. Preserve
  // the angle of the head relative to the bowl when snapping the seat.
  if(gaze&&settings.seat!==settings.height){
    const seat=Math.round(2*settings.seat)/2
    changeView(settings.elevation+seat-settings.seat,settings.yaw,settings.zoom,seat)
    keepAngle()
  }
  returning=gaze=null
}
function followView(tilt,yaw,zoom,seat){
  if(reduce||terrace.still){
    changeView(tilt,yaw,zoom,seat)
    keepAngle()
    return
  }
  returning=null
  gaze={elevation:clip(tilt,lookUp,maxPitch(seat)),yaw:clip(yaw,-panLimit,panLimit),
    zoom:clip(zoom,.72,1.29),seat,last:gaze?.last??performance.now()-12}
  wake()
}
function turnHead(tilt,yaw){
  const {zoom,seat}=gaze||settings
  followView(tilt,yaw,zoom,seat)
}
function zoomView(zoom){
  const {elevation,yaw,seat}=gaze||settings
  followView(elevation,yaw,zoom,seat)
}
function orbitBy(gesture,delta){
  // Keep the sub-step remainder for slow trackpads and dragging.
  gesture.angle=clip((gesture.angle??(gaze||settings).seat)+delta,16,overhead)
  const seat=Math.round(gesture.angle*2)/2
  followView(seat,0,defaultZoom,seat)
}
function centerView(){
  if(contacts.size)return
  stopView()
  if(reduce||terrace.still)return changeView(settings.seat,0,defaultZoom)
  returning={...settings,start:performance.now()}
  wake()
}
// Integrate trackpad input once per frame. The short response is
// monotone, independent of refresh rate and has no momentum after settling.
terrace.updateView=t=>{
  if(terrace.still)returning=gaze=null
  if(gaze){
    // Use one interpolation for seat and pitch. A centred bowl stays
    // centred. From a side view, limit the initial return speed.
    const degrees=Math.hypot(gaze.elevation-settings.elevation,(gaze.yaw-settings.yaw)/radians,
      gaze.seat-settings.seat,60*(gaze.zoom-settings.zoom))
    const dt=clip(t-gaze.last,1,40)
    const part=degrees<.012?1:Math.min(1-Math.exp(-dt/34),.204*dt/degrees)
    settings.seat=mix(settings.seat,gaze.seat,part)
    settings.zoom=mix(settings.zoom,gaze.zoom,part)
    settings.elevation=mix(settings.elevation,gaze.elevation,part)
    settings.yaw=mix(settings.yaw,gaze.yaw,part)
    terrace.moved=true
    gaze.last=t
    if(part===1){gaze=null;keepAngle()}
  }
  if(returning){
    const {start,elevation,seat,yaw,zoom}=returning
    const f=1-ease(clip((t-start)/320))
    settings.elevation=seat+f*(elevation-seat)
    settings.yaw=yaw*f
    settings.zoom=defaultZoom+f*(zoom-defaultZoom)
    if(!f)returning=null
    terrace.moved=true
  }
  if(terrace.moved)markView()
}
stage.addEventListener('pointerdown',stopView)
// A tape carries its own water, mallet and place.
function syncSound(){
  if(playing)return
  for(const u of units)if(u.synth)u.synth.material(settings.amount,settings.tool)
}
function markLevel(){
  const amount=markScale('level',Math.round(settings.amount*100),'percent',' %')
  $('waterButton').title=tr('water')+' · '+amount
}
function setLevel(value,immediate=false){
  settings.amount=clip(value)
  if(immediate){
    terrace.fill=settings.amount
    terrace.flow=0
    room?.endPour()
  }
  markLevel()
  syncSound();wake()
}
function chooseTool(id){
  settings.tool=id
  mark($('mallets'),id);syncSound();layout()
}
function rememberSpace(){
  const {place,amount,tool,cinema,daytime,motion,height}=settings
  save('room',{place,amount,tool,cinema,daytime,motion,height})
}
function recallSpace(options){
  if(!options)return
  if([0,1,2].includes(options.place))space(options.place)
  if([0,1,2].includes(options.tool))chooseTool(options.tool)
  if(Number.isFinite(options.amount))setLevel(options.amount,true)
  if(typeof options.motion==='boolean'&&!reduce)settings.motion=options.motion
  $('motion').checked=settings.motion
  if(Number.isFinite(options.height)){
    const angle=clip(options.height,16,overhead)
    settings.height=settings.elevation=settings.seat=angle
  }
  if(typeof options.cinema==='boolean'&&!reduce)settings.cinema=options.cinema
  if(options.daytime==='auto'||Object.hasOwn(sunlight,options.daytime))settings.daytime=options.daytime
  syncLighting()
  $('cinema').checked=settings.cinema
  layout()
}
function pourTo(target){
  unlock()
  if(target>terrace.fill)room.pour(terrace.fill,target)
  else room.endPour()
  setLevel(target);rememberSpace()
}
$('level').oninput=()=>pourTo(+$('level').value/100)
$('empty').onclick=()=>pourTo(0)
$('pour').onclick=()=>pourTo(1)
$('tilt').oninput=()=>changeView(+$('tilt').value,settings.yaw,settings.zoom)
$('zoom').oninput=()=>changeView(settings.elevation,settings.yaw,+$('zoom').value/100)
function orbit(angle){
  settings.height=angle
  changeView(angle,0,defaultZoom,angle)
  markView()
}
$('seatHeight').oninput=e=>orbit(+e.target.value)
$('seatHeight').onchange=rememberSpace
for(const [id,angle] of [['front',seated],['higherView',50],['above',overhead]]){
  $(id).onclick=()=>{orbit(angle);rememberSpace()}
}
$('recenter').onclick=centerView
$('motion').onchange=e=>{settings.motion=e.target.checked;rememberSpace();layout()}
$('cinema').onchange=e=>{settings.cinema=e.target.checked;rememberSpace();layout()}
for(const [j,b] of [...document.querySelector('.scenery').children].entries())
  b.onclick=()=>{space(j);rememberSpace()}
for(const [j,b] of [...$('mallets').children].entries())
  b.onclick=()=>{chooseTool(j);rememberSpace();closeDrawer(true)}

function translateControls(){
  $('placeButton').querySelector('span').dataset.short=tr('angle')
  markLevel()
  document.querySelectorAll('.marks span').forEach((el,i)=>el.textContent=ladder[i*12].name)
  if(editing){
    tunerLabels(editing)
    showPitch(input.valueAsNumber||values[editing.i])
  }
  syncLighting()
  markView()
}
initLanguage()
showChoices($('daytime'),'daytime',true)
volume()
languageListeners.push(translateBowls,translateStudio,translateControls)
translateBowls()
translateStudio()
recallSpace({...settings,...load('room',{})})
translateControls()
terrace.init().catch(err=>{
  console.error(err)
  notice(()=>tr('noScene'))
})
