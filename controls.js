'use strict'
body.style.setProperty('--walnut','url('+bowlArt.walnut+')')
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
  opened.hidden=true
  button.setAttribute('aria-expanded','false')
  opened=null
  if(!back)return
  button.focus()
  if(document.activeElement!==button)$('menuButton').focus()
}
function openDrawer(button){
  const el=$(button.getAttribute('aria-controls')),already=opened===el
  closeDrawer(already)
  if(already)return
  el.hidden=false;opened=el;button.setAttribute('aria-expanded','true')
  const first=el.querySelector('[aria-pressed=true]')||el.querySelector('input')
  first.focus({preventScroll:true})
}
for(const b of document.querySelectorAll('footer [aria-controls]'))b.onclick=()=>openDrawer(b)
for(const b of document.querySelectorAll('.drawer .close'))b.onclick=()=>closeDrawer(true)
$('placeMenu').onclick=()=>openDrawer($('placeButton'))
document.addEventListener('pointerdown',e=>{
  if(e.target.closest('header,footer,dialog,.tune')&&!e.target.closest('[aria-controls]'))closeDrawer()
},true)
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
    if(!opened&&!reduce&&!document.querySelector('dialog[open]')&&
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
  select.options[0].textContent='Авто · '+select.querySelector('[value="'+local+'"]').textContent.toLowerCase()
  if(document.body.dataset.light!==currentLight(settings.daytime)||terrace.late)layout()
}
$('daytime').onchange=e=>{
  settings.daytime=e.target.value
  syncLighting();rememberSpace()
}
// By the clock the light moves on in steps too small to be seen.
setInterval(()=>{if(!document.hidden&&settings.daytime==='auto')syncLighting()},10000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncLighting()})
function markView(){
  pressed($('front'),settings.seat!==overhead)
  $('heightControl').hidden=settings.seat===overhead
  $('seatHeight').value=settings.height
  pressed($('above'),settings.seat===overhead)
  const home=Math.abs(settings.yaw)<.001 && Math.abs(settings.elevation-settings.seat)<.05
  $('recenter').hidden=Math.abs(settings.zoom-1)<.001 && home
  body.classList.toggle('looking',!home)
  $('tilt').max=maxPitch(settings.seat)
  $('tilt').value=settings.elevation
  $('zoom').value=settings.zoom*100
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
let returning,gaze
function turnHead(tilt,yaw){
  if(reduce)return changeView(tilt,yaw,settings.zoom)
  returning=null
  gaze={elevation:clip(tilt,lookUp,maxPitch(settings.seat)),yaw:clip(yaw,-panLimit,panLimit),
    last:gaze?.last??performance.now()-12}
  wake()
}
function centerView(){
  if(contacts.size)return
  if(reduce||terrace.still)return changeView(settings.seat,0,1)
  gaze=null
  returning={...settings,start:performance.now()}
  wake()
}
// Integrate trackpad input once per frame. The short response is
// monotone, independent of refresh rate and has no momentum after settling.
terrace.updateView=t=>{
  if(terrace.still)returning=gaze=null
  if(gaze){
    const close=Math.abs(gaze.elevation-settings.elevation)+Math.abs(gaze.yaw-settings.yaw)/radians<.018
    const part=close?1:1-Math.exp(-Math.max(1,t-gaze.last)/31)
    settings.elevation=mix(settings.elevation,gaze.elevation,part)
    settings.yaw=mix(settings.yaw,gaze.yaw,part)
    terrace.moved=true
    gaze.last=t
    if(close)gaze=null
  }
  if(returning){
    const {start,elevation,seat,yaw,zoom}=returning
    const f=1-ease(clip((t-start)/320))
    settings.elevation=seat+f*(elevation-seat)
    settings.yaw=yaw*f
    settings.zoom=1+f*(zoom-1)
    if(!f)returning=null
    terrace.moved=true
  }
  if(terrace.moved)markView()
}
stage.addEventListener('pointerdown',()=>{returning=gaze=null})
// A tape carries its own water, mallet and place.
function syncSound(){
  if(playing)return
  for(const u of units)if(u.synth)u.synth.material(settings.amount,settings.tool)
}
function setLevel(value,immediate=false){
  settings.amount=clip(value)
  if(immediate){
    terrace.fill=settings.amount
    terrace.flow=0
    room?.endPour()
  }
  $('level').value=Math.round(settings.amount*100)
  $('percent').textContent=$('level').value+' %'
  $('waterButton').title='Вода · '+$('percent').textContent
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
    settings.height=clip(options.height,16,35)
    if(settings.seat!==overhead)settings.elevation=settings.seat=settings.height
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
$('seatHeight').oninput=e=>{
  const angle=settings.height=+e.target.value
  changeView(angle+settings.elevation-settings.seat,settings.yaw,settings.zoom,angle)
}
$('seatHeight').onchange=rememberSpace
$('front').onclick=()=>changeView(settings.height,0,1,settings.height)
$('above').onclick=()=>changeView(overhead,0,1,overhead)
$('recenter').onclick=centerView
$('motion').onchange=e=>{settings.motion=e.target.checked;rememberSpace();layout()}
$('cinema').onchange=e=>{settings.cinema=e.target.checked;rememberSpace();layout()}
for(const [j,b] of [...document.querySelector('.scenery').children].entries())
  b.onclick=()=>{space(j);rememberSpace()}
for(const [j,b] of [...$('mallets').children].entries())
  b.onclick=()=>{chooseTool(j);rememberSpace();closeDrawer(true)}

recallSpace({...settings,...load('room',{})})
markView()
terrace.init().catch(err=>{
  console.error(err)
  notice('Не удалось открыть сцену. Перезагрузите страницу.')
})
