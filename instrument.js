'use strict'
const $=id=>document.getElementById(id),stage=$('stage')
const names=['До','До♯','Ре','Ре♯','Ми','Фа','Фа♯','Соль','Соль♯','Ля','Ля♯','Си']
const snap=n=>Math.min(48,Math.max(0,n))
const ladder=Array.from({length:49},(_,i)=>({
  name:names[i%12]+'₂₃₄₅₆'[Math.floor(i/12)],hz:440*2**((i-33)/12)
}))
const nearest=hz=>snap(Math.round(33+12*Math.log2(hz/440)))
const values=[14,21,26].map(i=>ladder[i].hz)
const hzText=n=>Number(n.toFixed(2)).toLocaleString('ru-RU',{useGrouping:false})
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
settings.motion=!reduce
const terrace=new Terrace()
document.addEventListener('visibilitychange',()=>{
  clearTimeout(terrace.idle)
  terrace.tick=null
  if(!document.hidden)wake()
})
let studio=null
let room,units=[],frame,oldVolume=55,editing,preview
const contacts=new Map()
function volume(){
  const v=+$('volume').value
  if(v) oldVolume=v
  $('mute').querySelector('use').setAttribute('href',v?'#sound':'#silent')
  $('mute').ariaLabel=v?'Выключить звук':'Включить звук'
  room?.volume(v/100)
}
function unlock(){
  if(!room){
    room=new Room(new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'}))
    volume();room.space(settings.place)
  }
  if(room.ctx.state==='suspended' && !room.ctx.startRendering)room.ctx.resume()
}
function soundProfile(){
  if(studio?.legacy())return studio.shape()
  return {...studio?.shape(),count:units.length,amount:settings.amount,tool:settings.tool}
}
function wake(){if(!frame)frame=requestAnimationFrame(draw)}
function draw(t){
  frame=0
  for(const u of units){
    if(!u.pose.grip&&!u.impact&&(u.locked||u.key&&t-u.key>280)&&(!u.sung||t-u.sung>45))u.sing(.8,.51,t,!!u.locked)
    u.advance(t)
    if(u.locked||u.key||t-u.last<12000||u.pose.needsFrame)wake()
    else if(u.synth&&!u.pose.moving)u.damp()
  }
  terrace.paint(t)
}
class Unit{
  constructor(i){
    this.i=i;this.last=-Infinity;this.energy=0;this.pose=new Mallet();this.key=0;this.ripples=[]
    this.motion=new Motion()
    this.path=new RimPath()
    this.scroll=new ScrollTurn()
    const el=this.el=document.createElement('div')
    el.className='unit'
    el.innerHTML='<button class="metal"></button><div class="toneLabel"></div><div class="tune"><button class="pitch" aria-haspopup="dialog" title="Настроить частоту"></button><button class="lock" aria-pressed="false" title="Остановить пение"><svg><use href="#waves"/></svg></button></div>'
    stage.append(el)
    const btn=this.btn=el.firstElementChild,lock=this.lock=el.querySelector('.lock')
    this.updateLock=()=>{
      lock.title=this.locked?'Остановить пение':'Включить непрерывное пение'
      lock.ariaLabel=lock.title+', чаша '+(i+1)
      lock.setAttribute('aria-pressed',String(!!this.locked))
    }
    this.updateLock()
    lock.onclick=()=>{
      unlock();this.locked=!this.locked
      this.updateLock()
      if(this.locked)this.sing(.8,.51,performance.now(),true)
    }
    this.label=el.querySelector('.toneLabel')
    this.tuning=el.querySelector('.pitch')
    this.tuning.onclick=()=>openTuner(this)
    this.tune(values[i],false)
    // Space can switch :focus-visible on after a pointer strike. Show
    // the note marker only when focus arrived through the keyboard.
    btn.onfocus=()=>btn.classList.toggle('keyFocus',btn.matches(':focus-visible'))
    btn.addEventListener('pointerdown',()=>btn.classList.remove('keyFocus'))
    btn.oncontextmenu=e=>e.preventDefault()
    btn.ondragstart=e=>e.preventDefault()
    btn.onclick=e=>{if(e.detail===0&&!e.pointerType)this.hit(.7)}
  }
  locate(e) {
    const {x, y, r, view} = this.geom
    const sx = e.clientX - x, sy = e.clientY - y
    const p = handPoint(view, sx / r, sy / r)
    p.centre = p.screen < Math.min(.10, 11 / r)
    const now = performance.now()
    p.t = e.isTrusted && e.timeStamp > 0 && Math.abs(now-e.timeStamp)<1500 ? e.timeStamp : now
    p.active = !!e.buttons
    p.pen = e.pointerType === 'pen' ? e.pressure : 0
    return p
  }
  point(angle, t, pull = 0) {
    this.pose.aim(angle, t, pull)
    wake()
  }
  get rest() {
    return units.length > 1 ? ensembleRest : terrace.w < terrace.h * 1.13 ? narrowRest : wideRest
  }
  steer(angle, t, gap = 0, transfer = false) {
    if (!this.pose.rest) this.pose.advance(t, this.rest)
    this.pose.guide(angle, t, gap, transfer)
    wake()
  }
  prepareHit(r, strength, t, moving = false) {
    if (this.impact) this.contact()
    this.pose.windUp(t, moving)
    this.impact = {r, strength, touch:this.touch,at:this.pose.swing.end}
    wake()
  }
  contact() {
    // A second press can arrive before the next animation frame. Finish
    // the previous downswing before moving the mallet to the new point.
    const {r, strength, touch} = this.impact
    this.impact = null
    if (!this.pose.touching) this.pose.land()
    this.knock(r, strength, false, touch)
  }
  roll(e) {
    if (this.pose.grip || this.impact || this.locked || this.key) return
    const p = this.locate(e)
    const angle = this.pose.moving ? this.pose.target : p.centre ? this.rest.angle : p.a
    this.pose.hover = true
    this.hoverAt = null
    this.path.clear()
    this.scroll.push(e.deltaX, e.deltaY, e.deltaMode, p.t)
    this.steer(angle, p.t)
  }
  advance(t) {
    const p = this.pose
    const frameMs = clip(t - (this.lastFrame ?? t), 0, 370)
    this.lastFrame = t
    if (this.tap) p.pull = strikeGap(tapForce(this.tap, this.path.movedAt ?? t))
    const turn = this.scroll.take(t)
    if (turn) {
      this.steer(wrapAngle(p.target + turn), t)
      this.stroke = {t, r:1, pen:0, active:true}
    }
    p.advance(t, this.rest)
    if (this.impact && t>=this.impact.at) this.contact()
    // Friction comes from how far the pad actually slid on the metal.
    // The player can reposition the hand in the air without singing.
    const input = this.stroke
    if (!room || !input || !p.touching || t - input.t > Math.max(125,frameMs)) {
      this.motion.prev = null
      return
    }
    const r = this.geom.r
    const m = this.motion.move({
      t, a: p.angle, r: 1, x: r * Math.cos(p.angle), y: r * Math.sin(p.angle),
      pen: input.pen, active: input.active
    },frameMs)
    if (m?.force && (!this.sung || t - this.sung >= 19)) this.sing(m.force, m.speed, t)
  }
  handleAt(e) {
    const {stick, r} = this.geom
    if (!stick) return -1
    const [[x, y], [x2, y2]] = stick, dx = x2 - x, dy = y2 - y
    const k = clip(((e.clientX - x) * dx + (e.clientY - y) * dy) / (dx * dx + dy * dy || 1))
    const offset = Math.hypot(e.clientX - x - dx * k, e.clientY - y - dy * k)
    return offset < Math.max(e.pointerType === 'touch' ? 18 : 10, r * .135) ? k : -1
  }
  reachingHandle(e) {
    // After playing a note the cursor is usually on the lip. Let it
    // approach the wood without turning the head away on every sample.
    const start = this.reach, {stick,r} = this.geom
    if (!start || !stick || this.pose.lift < .9 || this.pose.hover) return false
    const [[x,y],[ex,ey]] = stick
    const dx = mix(x,ex,.72)-start.x, dy = mix(y,ey,.72)-start.y
    const u = e.clientX-start.x, v = e.clientY-start.y
    const len = Math.hypot(dx,dy), along = (u*dx+v*dy)/(len||1)
    if (along >= 0 && along <= len+.4*r &&
        Math.abs(u*dy-v*dx) <= len*Math.min(.19*r,3+.39*along)) return true
    this.reach = null
    return false
  }
  down(e) {
    if (this.impact) this.contact()
    const p = this.locate(e)
    const hand = this.pose
    this.touch = e.pointerType === 'touch'
    unlock()
    this.origin = {x:e.clientX, y:e.clientY, stamp:e.timeStamp}
    this.reach = null
    this.driftAt = null
    this.tap = null
    this.stroke = null
    this.hoverAt = null
    this.scroll = new ScrollTurn()
    hand.grip = true
    hand.hover = false
    const handle = this.handleAt(e)
    if (!studio?.noRub() && handle >= 0 && (hand.lift < .72 || handle > .32)) {
      const table = hand.lift < .72
      const angle = wrapAngle(hand.angle)
      const g = this.grasp = new HandleDrag(p,handle,angle,table,hand.gap,this.geom.view.seat)
      hand.carry = gripPoint(this.geom,g)
      if (table) hand.pickup = hand.lift
      const free = table || hand.gap > .06
      this.path.begin(g.sample(p,0,0),free,!free)
      this.point(angle,p.t,hand.gap)
      return
    }
    const angle = p.centre ? hand.moving ? hand.angle : this.rest.angle : p.bearing
    const free = p.r > 1.14 && !p.body
    this.path.begin(p, free, true)
    this.tap = p
    this.steer(angle, p.t, strikeGap(tapForce(p, p.t)))
    if (p.r < .31 && this.level(p.t) > .035) {
      this.pending = setTimeout(() => { this.pending = 0; this.damp() }, 420)
    }
  }
  leaveRim() {
    this.hoverAt = null
    if (!this.pose.hover) return
    this.stroke = null
    this.path.clear()
    this.scroll = new ScrollTurn()
    this.pose.hover = false
    this.pose.seen = performance.now()
    wake()
  }
  moveHandle(p,step) {
    const hand = this.pose, g = this.grasp
    if (step.gap && (!hand.carry || hand.carry.start != null)) {
      hand.carry = gripPoint(this.geom,g)
    }
    if (hand.carry && hand.carry.start == null) {
      // Stop the physical grip at the same point as the swept head.
      const fraction = step.fraction ?? (step.impact ? 0 : 1)
      hand.carry.dx = mix(hand.carry.dx,p.dx-hand.carry.baseX,fraction)
      hand.carry.dy = mix(hand.carry.dy,p.dy-hand.carry.baseY,fraction)
      hand.seen = p.t
      wake()
    }
    if (step.gap || step.impact) {
      this.stroke = null
      this.point(step.angle,p.t,step.gap)
      if (step.impact) {
        if (g.table) g.rebase(step.angle)
        this.prepareHit(1,step.impact,p.t,true)
      }
      return true
    }
    if (this.path.origin) return true
    // A sustained turn with the pad on the metal resumes ordinary rubbing.
    g.rebase(step.angle)
    if (hand.carry && hand.carry.start == null) hand.drop(p.t)
    return false
  }
  move(e) {
    let p = this.locate(e)
    const hand = this.pose
    if (this.impact) return
    if (!hand.grip) {
      const handle = this.handleAt(e)
      if (handle >= 0 && !hand.moving) return this.leaveRim()
      if (handle > .32 && !hand.hover || this.reachingHandle(e)) {
        if (hand.lift > .96) hand.seen = p.t
        return
      }
      // After unlocking sound, an outward and back flick also works
      // without a button. Entering from the background alone is silent.
      const fromBowl = room && room.ctx.state !== 'suspended' && this.hoverAt?.r <= 1.2
      const outside = p.screen > (fromBowl ? 2.1 : 1.34)
      const returning = outside && this.path.free && p.t-this.path.drawnAt<850 &&
        this.path.last && rimContact(this.path.last,p,this.path.contactRadius)
      if (this.locked || this.key || (outside && !returning)) {
        this.leaveRim()
        return
      }
      if (p.t - this.scroll.last < 230) return
      if (!this.hoverAt || (!hand.hover && this.hoverAt.r>1.2 && p.r<=1.2)) {
        this.hoverAt = p
        this.path.begin(p)
        return
      }
      if (Number.isFinite(this.scroll.last)) {
        if (Math.hypot(p.x - this.hoverAt.x, p.y - this.hoverAt.y) < 9) return
        this.scroll = new ScrollTurn()
      }
      if (!hand.hover) {
        if (p.centre || (!room && (p.r < .65 || p.r > 1.22))) {
          this.hoverAt = null
          return
        }
        const draw = fromBowl && p.r > 1.10 && p.screen > this.hoverAt.screen+.05
        if (!draw && Math.abs(wrapAngle(p.a - this.hoverAt.a)) < .045) return
        hand.hover = true
      }
      if (p.r <= 1.2) this.hoverAt = p
    }
    if (this.grasp) {
      const dx = (e.clientX-this.origin.x)/this.geom.r
      const dy = (e.clientY-this.origin.y)/this.geom.r
      p = this.grasp.sample(p,dx,dy)
    } else if (this.origin) {
      const travel = Math.hypot(e.clientX - this.origin.x, e.clientY - this.origin.y)
      // Measure the beginning of the draw below the tap's jitter threshold.
      // The player may spend several frames moving through these first pixels.
      if (this.tap && travel >= (this.touch ? 3 : 1.5)) this.driftAt ??= p.t
      if (this.tap && travel < (this.touch ? 7 : 4)) {
        this.tap.pen = Math.max(this.tap.pen, p.pen)
        return
      }
      if (this.tap && this.driftAt != null && p.t-this.driftAt < 300) this.path.movedAt ??= this.driftAt
      clearTimeout(this.pending)
      this.pending = 0
    }
    const step = this.path.follow(p, !hand.grip)
    if (this.tap && this.path.origin && !this.path.free) return
    this.tap = null
    if (!step) {
      this.stroke = null
      return
    }
    if (this.grasp && this.moveHandle(p,step)) return
    hand.pickup = 1
    this.steer(step.angle, p.t, step.gap, step.transfer)
    this.stroke = step.gap || step.transfer || step.impact ? null : p
    if (step.impact && room) this.prepareHit(1, step.impact, p.t, true)
  }
  up(cancelled, sampledAt, e) {
    clearTimeout(this.pending)
    this.pending = 0
    const t = performance.now()
    if (!cancelled) {
      if (this.tap) this.prepareHit(Math.min(1, this.tap.r), releaseForce(this.tap,this.origin.stamp,sampledAt,t), t)
      else {
        const force = this.path.release()
        if (force) this.prepareHit(1, force, t)
      }
    }
    if (cancelled) {
      this.impact = null
      this.pose.swing = null
    }
    if (this.grasp && !this.impact) {
      this.pose.pull = 0
      if (this.pose.carry?.start == null) this.pose.drop(t)
    }
    if (this.pose.grip) this.pose.seen = this.pose.pickup < .95 ? -Infinity : t
    this.pose.pickup = 1
    // A click can be the only sample on the rim before a large trackpad
    // flick. Retain that starting point, without keeping the button down.
    const anchor = !this.grasp && !cancelled && !this.touch && this.pose.grip && this.path.last
    this.reach = !cancelled && !this.touch && this.pose.grip ?
      e ? {x:e.clientX,y:e.clientY} : this.origin : null
    this.touch = this.pose.grip = this.pose.hover = false
    this.grasp = this.origin = this.stroke = this.tap = null
    this.hoverAt = anchor && anchor.r <= 1.2 ? anchor : null
    if (this.hoverAt) this.path.begin(this.hoverAt)
    else this.path.clear()
    this.scroll = new ScrollTurn()
    this.motion = new Motion()
    wake()
  }
  tune(hz,play=true){
    this.synth?.retune(hz)
    values[this.i]=hz;this.index=nearest(hz)
    const note=ladder[this.index]
    const name=(Math.abs(note.hz-hz)>.006?'≈ ':'')+note.name
    const label='<span>'+name+'</span><small>'+hzText(hz)+' Гц</small>'
    this.label.innerHTML=label
    this.tuning.innerHTML=label+'<svg><use href="#arrow"/></svg>'
    this.btn.ariaLabel='Чаша '+(this.i+1)+', '+name+', '+hzText(hz)+' Гц'
    this.tuning.title='Настроить частоту · '+name+' · '+hzText(hz)+' Гц'
    this.tuning.ariaLabel='Настроить частоту, '+this.btn.ariaLabel
    if(play)this.hit(.55)
    if(this.locked)this.sing(.8,.51,performance.now(),true)
  }
  voice(){
    return this.synth??=new Bronze(room,values[this.i],this.i,soundProfile())
  }
  hit(r,strength=1,auto=false,angle){
    const t=performance.now()
    const fixed = angle != null || auto || !this.pose.grip && t - this.pose.seen > 420
    this.point(fixed ? angle ?? -.4 + this.i * .63 : this.pose.target, t)
    this.knock(r,strength,auto,false)
  }
  knock(r,strength,auto,touch){
    const t=performance.now()
    if(touch&&!reduce)navigator.vibrate?.(7)
    this.pose.strike(strength)
    studio?.event(this,0,r,strength,auto)
    unlock();this.voice().hit(Math.min(1,r),strength,this.pose.target)
    this.energy=Math.min(1,Math.hypot(this.level(t),strength*(.8+.2*r)))
    this.last=t
    this.ripples.push({t,a:this.pose.target,v:strength})
    if(this.ripples.length>3)this.ripples.shift()
    wake()
  }
  level(t){return this.energy*Math.exp(-Math.max(0,t-this.last)/(3150-terrace.fill*620))}
  sing(v,s,t,auto=false,angle){
    if(angle!=null||auto||this.key){
      const elapsed = clip(t - this.pose.seen, 0, 110)
      this.point(angle ?? wrapAngle(this.pose.target + elapsed * .00165), t)
    }
    studio?.event(this,1,v,s,auto)
    this.sung=t;this.voice().rub(v,s,auto?this.pose.target:this.pose.angle)
    this.energy=Math.max(this.level(t),v);this.last=t;wake()
  }
  damp(){
    if(this.synth)studio?.event(this,2,0,0,true)
    this.up(true);this.key=0;this.locked=false;this.updateLock()
    this.synth?.stop();this.synth=null;this.energy=0;this.last=-Infinity;this.ripples=[]
    wake()
  }
}
// The pointer stays with the bowl it started on, even over another bowl.
function closestBowl(e){
  return units.reduce((a,b)=>a.locate(e).r<=b.locate(e).r?a:b)
}
const blocked=e=>e.target.closest('dialog,header,footer,.drawer,.tune')||document.querySelector('dialog[open]')||studio?.blocked()
let lookDrag
// A trackpad can reverse between animation frames. Preserve the peak of
// that backswing on browsers that group multiple samples in one event.
function moveMallet(u,e){
  const samples=e.getCoalescedEvents?.()
  if(samples?.length>1){
    for(const sample of samples)u.move(sample)
  }else u.move(e)
}
stage.addEventListener('pointerdown',e=>{
  if(e.button!==0||blocked(e)||lookDrag)return
  const u=units.find(u=>u.handleAt(e)>=0)||closestBowl(e)
  if(e.isTrusted)stage.setPointerCapture(e.pointerId)
  const p=u.locate(e)
  if((e.shiftKey&&!terrace.still)||(u.handleAt(e)<0&&p.r>1.37&&p.screen>1.13&&!e.target.closest('.metal'))){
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
  const u=e.buttons||blocked(e)?null:closestBowl(e)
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
    }
    contacts.delete(e.pointerId)
  })
}
// Keep a horizontal two-finger look gesture over the scenery even if
// the rim passes under the cursor. A vertical scroll still zooms.
let lastScrollHint=-Infinity, lastPan=-Infinity
stage.addEventListener('wheel',e=>{
  if(e.ctrlKey||e.metaKey||blocked(e)||contacts.size||lookDrag)return
  e.preventDefault()
  const u = closestBowl(e)
  const p = u.locate(e)
  const onBowl=p.screen<=1.20||u.handleAt(e)>=0||p.t-u.scroll.last<250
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
    if ((!room || room.ctx.state === 'suspended') && navigator.userActivation?.hasBeenActive) unlock()
    if (!room || room.ctx.state === 'suspended') {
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

function layout(){
  terrace.compose(performance.now())
  wake()
}
const chimes=[]
function cancelChimes(){
  for(const timer of chimes)clearTimeout(timer)
  chimes.length=0
}
stage.addEventListener('pointerdown',cancelChimes)
stage.addEventListener('click',cancelChimes)
function hush(){room?.endPour();studio?.quiet();cancelChimes();contacts.clear();lookDrag=null;preview?.stop();units.forEach(u=>u.damp())}
function count(n){
  if(units.length===n)return
  hush();stage.replaceChildren();stage.classList.toggle('many',n>1)
  units=Array.from({length:n},(_,i)=>new Unit(i))
  layout()
}
$('volume').oninput=volume
$('mute').onclick=()=>{$('volume').value=+$('volume').value?0:oldVolume;volume()}
$('hush').onclick=hush
$('help').onclick=()=>$('info').showModal()
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
if(!document.fullscreenEnabled)$('full').hidden=true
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
  if(studio?.blocked())return
  if(e.key==='Home'&&!e.target.matches('input,select,textarea')&&!contacts.size){
    e.preventDefault()
    lookDrag=null
    centerView()
    return
  }
  const u=units[+e.key-1]
  if(u&&!e.repeat){cancelChimes();u.hit(.8);if(!studio?.noRub())u.key=performance.now()}
}
document.onkeyup=e=>{const u=units[+e.key-1];if(u)u.key=0}
window.onblur=()=>{contacts.clear();lookDrag=null;units.forEach(u=>{u.up(true);u.key=0})}
document.onvisibilitychange=()=>{if(document.hidden&&!studio?.background())hush()}
count(1)
if(window.ResizeObserver)new ResizeObserver(layout).observe(stage)
else window.addEventListener('resize',layout)
