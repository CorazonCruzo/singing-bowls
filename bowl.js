'use strict'
// The bowls themselves: sound on demand, animation frames and layout.
// Shared by the instrument and by the study in lab/. Input is in pointer.js,
// music without a hand in ahead.js.
const $=id=>document.getElementById(id),stage=$('stage')
function noteName(i){
  const notes=tr('notes').split(' '),step=i%12
  return notes[[0,0,1,1,2,3,3,4,4,5,5,6][step]]+([1,3,6,8,10].includes(step)?'♯':'')+'₂₃₄₅₆'[Math.floor(i/12)]
}
const snap=n=>Math.min(48,Math.max(0,n))
const ladder=Array.from({length:49},(_,i)=>({
  get name(){return noteName(i)},hz:440*2**((i-33)/12)
}))
const nearest=hz=>snap(Math.round(33+12*Math.log2(hz/440)))
const values=[14,21,26].map(i=>ladder[i].hz)
const hzText=n=>Number(n.toFixed(2)).toLocaleString(lang,{useGrouping:false})
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
settings.motion=!reduce
const terrace=new Terrace()
document.addEventListener('visibilitychange',()=>{
  clearTimeout(terrace.idle)
  terrace.tick=null
  if(!document.hidden){resumeSound();wake()}
})
let studio=null
let room,units=[],frame,oldVolume=55,editing,preview
const contacts=new Map()
// Strikes without a hand's own force: with Shift and without it. And how long
// a press in the middle of a ringing bowl waits before it becomes a palm, ms.
const softly=.32,plainly=.75,palmAfter=220
const uiOpen=()=>!!document.querySelector('dialog[open],.drawer:not([hidden])')
let lookDrag=null
// Keep the same scale for the native thumb, the filled part of the track
// and the accessible value, also after a preset or a keyboard shortcut.
function setRange(field,value){
  field.value=value
  const part=(field.value-field.min)/(field.max-field.min)
  field.style.setProperty('--fill',100*part+'%')
}
function volume(){
  const v=+$('volume').value
  setRange($('volume'),v)
  if(v) oldVolume=v
  $('mute').querySelector('use').setAttribute('href',v?'#sound':'#silent')
  $('mute').ariaLabel=tr(v?'mute':'unmute')
  room?.volume(v/100)
}
function unlock(){
  if(!room){
    room=new Room(new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'}),defaultModel).open()
    volume();room.space(settings.place)
    room.ctx.addEventListener('statechange',regainSound)
  }
  resumeSound()
}
// A call or another app can leave the context «interrupted», not only
// «suspended». Resuming may be refused until the next gesture.
function resumeSound(){
  const c=room?.ctx
  if(c&&c.state!=='running'&&c.state!=='closed'&&!c.startRendering)c.resume().catch(()=>{})
}
function regainSound(){
  room.clock.reset()
  if(document.hidden)return
  if(room.ctx.state==='running')wake()
  else resumeSound()
}
function soundProfile(){
  const model=studio?.model()??defaultModel
  if(studio?.legacy())return {...studio.shape(),model}
  return {...studio?.shape(),count:units.length,amount:settings.amount,tool:settings.tool,model}
}
function wake(){if(!frame)frame=requestAnimationFrame(draw)}
function draw(){
  frame=0
  // A rAF stamp belongs to the beginning of the refresh. The audio
  // clock has kept running while other callbacks were painting.
  const t=performance.now()
  conduct(t)
  for(const u of units){
    u.advance(t)
    if(u.locked||u.key||u.tap||u.impact||u.stirring(t)||u.pose.needsFrame)wake()
    else u.settle()
  }
  terrace.paint(t)
  if(units[0]?.pose.traveller?.arc)wake()
}
class Unit{
  constructor(i){
    this.i=i;this.pose=new Mallet();this.key=0;this.keyForce=.8;this.palm=null
    this.spraySeed=Math.floor(Math.random()*4294967296)
    this.motion=new Motion()
    this.path=new RimPath()
    this.scroll=new ScrollTurn()
    const el=this.el=document.createElement('div')
    el.className='unit'
    el.innerHTML='<button class="metal"></button><div class="toneLabel"></div><div class="tune"><button class="pitch" aria-haspopup="dialog"></button><button class="lock" aria-pressed="false"><svg><use href="#waves"/></svg></button></div>'
    stage.append(el)
    const btn=this.btn=el.firstElementChild,lock=this.lock=el.querySelector('.lock')
    this.updateLock=()=>{
      lock.title=tr(this.locked?'stopSong':'lockSong')
      lock.ariaLabel=lock.title+', '+tr('bowl',i+1)
      lock.setAttribute('aria-pressed',String(!!this.locked))
    }
    this.updateLock()
    lock.onclick=()=>{
      unlock();this.locked=!this.locked
      this.updateLock()
      keepTime();conduct(performance.now())
    }
    this.label=el.querySelector('.toneLabel')
    this.tuning=el.querySelector('.pitch')
    this.resonance=0
    this.tuning.onclick=()=>openTuner(this)
    this.tune(values[i],false)
    // Space can switch :focus-visible on after a pointer strike. Show
    // the note marker only when focus arrived through the keyboard.
    btn.onfocus=()=>btn.classList.toggle('keyFocus',btn.matches(':focus-visible'))
    btn.addEventListener('pointerdown',()=>btn.classList.remove('keyFocus'))
    btn.oncontextmenu=e=>e.preventDefault()
    btn.ondragstart=e=>e.preventDefault()
    btn.onclick=e=>{if(e.detail===0&&!e.pointerType&&!uiOpen())this.hit(.7,e.shiftKey?softly:plainly)}
  }
  // Show which note is sounding without a second animation clock.
  resonate(level){
    const pull=this.pose.grip&&!this.palm?clip(this.pose.gap*1.8):0
    const next=reduce?0:Math.round(24*Math.max(pull,Math.sqrt(level)))
    if(this.muffled!==!!this.palm){
      this.muffled=!!this.palm
      this.el.classList.toggle('muffled',this.muffled)
    }
    if(next===this.resonance)return
    this.resonance=next
    this.el.style.setProperty('--voice',next/24)
  }
  locate(e) {
    const {x, y, r, view} = this.geom
    const sx = e.clientX - x, sy = e.clientY - y
    const p = handPoint(view, sx / r, sy / r)
    p.clientX = e.clientX
    p.clientY = e.clientY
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
  steer(angle, t, gap = 0, transfer = false, press = false) {
    if (!this.pose.rest) this.pose.advance(t, this.rest)
    this.pose.guide(angle, t, gap, transfer, press ? this.geom.rod : null)
    const travel=units[0]?.pose?.traveller
    if (press && travel && (travel.index!==this.i || travel.arc)) transferMallet(units,this,t,travel)
    wake()
  }
  prepareHit(r, strength, t, moving = false) {
    if (this.impact) this.contact()
    const travel=units[0]?.pose?.traveller
    const arc=travel?.index===this.i && travel.arc
    this.pose.windUp(t, moving, strength, arc ? arc.start+arc.duration : t)
    // The sound is due when the pad arrives. Let the device have it now
    // instead of after the next frame.
    const at = this.pose.swing.end
    this.impact = {r, strength, touch:this.touch, at, voice:this.strike(r, strength, this.pose.target, at)}
    wake()
  }
  contact() {
    // A second press can arrive before the next animation frame. Finish
    // the previous downswing before moving the mallet to the new point.
    const {r, strength, touch, voice} = this.impact
    this.impact = null
    if (!this.pose.touching) this.pose.land()
    this.knock(r, strength, voice, touch)
  }
  roll(e) {
    if (this.pose.grip || this.impact || this.locked || this.key) return
    const p = this.locate(e)
    const angle = this.pose.moving ? this.pose.target : p.centre ? this.rest.angle : p.bearing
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
    if (this.tap) p.pull = strikeGap(tapForce(this.tap, t))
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
    const reach = e.pointerType === 'touch' ? Math.max(18, r * .135) :
      this.pose.lift >= .72 ? Math.max(8, r * .09) : Math.max(10, r * .135)
    return offset < reach ? k : -1
  }
  reachingHandle(e) {
    // After playing a note the cursor is usually on the lip. Let it
    // approach the wood without turning the head away on every sample,
    // without blocking a wider outward freehand wind-up or a return flick.
    const start = this.reach, {stick,r} = this.geom
    if (!start || !stick || this.pose.lift < .9 || this.pose.hover) return false
    const [[x,y],[ex,ey]] = stick
    const dx = mix(x,ex,.72)-start.x, dy = mix(y,ey,.72)-start.y
    const u = e.clientX-start.x, v = e.clientY-start.y
    const len = Math.hypot(dx,dy), along = (u*dx+v*dy)/(len||1)
    if (along >= 0 && along <= len+.08*r &&
        Math.abs(u*dy-v*dx) <= len*Math.min(.11*r,3+.22*along)) {
      if (along + 8 < (start.far ?? 0)) {
        this.reach = null
        return false
      }
      start.far = Math.max(start.far ?? 0, along)
      return true
    }
    this.reach = null
    return false
  }
  holdingDraw(e) {
    const p = this.path.last
    return this.pose.hover && this.path.free && p &&
      Math.hypot(e.clientX-p.clientX,e.clientY-p.clientY)<16
  }
  down(e) {
    if (this.impact) this.contact()
    const p = this.locate(e)
    const hand = this.pose
    const takeDraw = this.holdingDraw(e) && !nearMetal(p)
    this.touch = e.pointerType === 'touch'
    unlock()
    studio?.giveWay()
    this.origin = {x:e.clientX, y:e.clientY, stamp:e.timeStamp}
    this.reach = null
    this.reachPeak = null
    this.driftAt = null
    this.tap = null
    this.stroke = null
    this.motion.prev = null
    this.hoverAt = null
    this.scroll = new ScrollTurn()
    hand.grip = true
    hand.hover = false
    hand.awaited = false
    hand.rubAt = -Infinity
    hand.speed = 0
    hand.previousTarget = hand.angle
    const travel = units[0]?.pose?.traveller
    const handle = this.handleAt(e)
    // A projected stick can cover the intended lip, wall or palm. Only
    // take the wood itself away from these targets and out of flight.
    const wood = p.edge>.045 || p.r>=.31 && p.r<.99 && hand.lift>=.72
    if (!studio?.noRub() && !takeDraw && wood && !hand.flight && !travel?.arc &&
        handle >= 0 && (hand.lift < .72 || handle > .32)) {
      const table = hand.lift < .72
      const angle = p.r>=.93 && nearMetal(p) ? p.bearing : wrapAngle(hand.angle)
      const g = this.grasp = new HandleDrag(p,handle,angle,table,hand.gap,this.geom.view.seat)
      hand.carry = gripPoint(this.geom,g)
      if (table) hand.pickup = hand.lift
      this.tap = {...g.sample(p,0,0),body:true}
      this.path.begin(this.tap,table || hand.gap > .06,true)
      this.point(angle,p.t,hand.gap)
      return
    }
    if (takeDraw) {
      this.path.canRelease = true
      this.steer(this.path.drawAngle,p.t,hand.pull,false,true)
      return
    }
    const angle = p.centre ? hand.moving ? hand.angle : this.rest.angle : p.bearing
    const free = p.edge > .10
    this.path.begin(p, free, true)
    this.tap = p
    this.steer(angle, p.t, strikeGap(tapForce(p, p.t)),false,true)
    if (p.r < .31 && this.peak(p.t) > .02) {
      // The first voice has no palm on its tapes, only silence.
      const palm = this.synth.state.model === 2
      this.pending = setTimeout(() => {
        this.pending = 0
        if (palm) this.lay(p.pen ? .4 + .6 * p.pen : 1 - .8 * p.r)
        else this.damp()
      }, palm ? palmAfter : 420)
    }
  }
  leaveRim(drop = true) {
    this.hoverAt = null
    this.reach = null
    this.reachPeak = null
    if (!this.pose.hover) return
    this.stroke = null
    this.path.clear()
    this.scroll = new ScrollTurn()
    this.pose.hover = false
    this.pose.pull = 0
    if (drop) this.pose.seen = -Infinity
    wake()
  }
  moveHandle(p,step) {
    const hand = this.pose, g = this.grasp
    if (step.gap && this.geom.rod && (!hand.carry || hand.carry.start != null)) {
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
    if (this.impact || this.palm) return
    if (!hand.grip) {
      const fromBowl = room?.ctx.state === 'running' && (this.path.free || this.hoverAt && nearMetal(this.hoverAt))
      const handle = this.handleAt(e)
      if (handle >= 0 && !hand.moving && !nearMetal(p) && !fromBowl) return this.leaveRim()
      if (this.reach && Math.hypot(e.clientX-this.reach.x,e.clientY-this.reach.y)<14) return
      const reaching = this.reachingHandle(e)
      if ((handle > .32 && !hand.hover && !nearMetal(p) && (!fromBowl || reaching)) || reaching) {
        if (hand.lift > .96) hand.seen = p.t
        if (fromBowl) this.reachPeak = p
        return
      }
      if (this.reachPeak) {
        const peak = this.reachPeak
        this.reachPeak = null
        if (fromBowl && this.hoverAt && peak.screen > this.hoverAt.screen + .05 && p.screen < peak.screen - .02) {
          hand.hover = true
          const from = handPolar(this.hoverAt), at = handPolar(peak)
          this.path.open(this.hoverAt, Math.min(from.r + .06, mix(from.r, at.r, 2/3)), false)
          this.path.last = peak
          this.path.span = drawSpan(at.r - this.path.contactRadius + 1.06, false)
        }
      }
      // After unlocking sound, an outward and back flick also works
      // without a button. Entering from the background alone is silent.
      const outside = p.screen > (this.path.free ? 3 : fromBowl ? 2.1 : 1.48)
      const returning = outside && this.path.contact(p)
      if (this.locked || this.key || (outside && !returning)) {
        this.leaveRim(this.locked || this.key)
        return
      }
      if (p.t - this.scroll.last < 230) return
      if (!this.hoverAt || (!hand.hover && !nearMetal(this.hoverAt) && nearMetal(p))) {
        this.hoverAt = p
        this.path.begin(p)
        return
      }
      if (Number.isFinite(this.scroll.last)) {
        if (Math.hypot(p.x - this.hoverAt.x, p.y - this.hoverAt.y) < 9) return
        this.scroll = new ScrollTurn()
      }
      if (!hand.hover) {
        if (p.centre || (!room && (p.r < .65 || !nearMetal(p)))) {
          this.hoverAt = null
          return
        }
        if (nearMetal(p) && p.screen < this.hoverAt.screen && Math.abs(wrapAngle(p.bearing - this.hoverAt.bearing)) < .09) {
          this.hoverAt = p
          this.path.begin(p)
          return
        }
        const draw = fromBowl && p.screen > this.hoverAt.screen+.045
        if (!draw && Math.abs(wrapAngle(p.bearing - this.hoverAt.bearing)) < .045) return
        hand.hover = true
        this.reach = null
      }
      if (nearMetal(p)) this.hoverAt = p
    }
    if (this.grasp) {
      const dx = (e.clientX-this.origin.x)/this.geom.r
      const dy = (e.clientY-this.origin.y)/this.geom.r
      p = this.grasp.sample(p,dx,dy)
      if (this.tap && Math.hypot(dx,dy)<.04) {
        if (hand.carry) Object.assign(hand.carry,{dx,dy})
        wake()
        return
      }
    } else if (this.origin) {
      const travel = Math.hypot(e.clientX - this.origin.x, e.clientY - this.origin.y)
      // Measure the beginning of the draw below the tap's jitter threshold.
      // Tolerate natural mouse/finger tremor during a click or long-press so
      // a slight sideways slip never cancels the backswing or the strike.
      if (this.tap) {
        const pad = this.touch ? Math.min(14,.22*this.geom.r) : Math.min(12,.16*this.geom.r)
        if (travel >= (this.touch ? 7 : 5)) this.driftAt ??= p.t
        const delta = p.screen - this.tap.screen
        const radial = Math.abs(delta) * this.geom.r > .62 * travel
        const deliberate = radial && (delta > .06 || delta < -.085) || travel >= (this.touch ? 28 : 25)
        if (travel < pad || !deliberate) {
          this.tap.pen = Math.max(this.tap.pen, p.pen)
          return
        }
        if (this.driftAt != null && p.t-this.driftAt < 240) this.path.movedAt ??= this.driftAt
      }
      clearTimeout(this.pending)
      this.pending = 0
    }
    const step = this.path.follow(p, !hand.grip)
    if (!hand.grip && !this.path.free && !nearMetal(p) && p.screen > 1.48 && !step?.impact) {
      this.leaveRim(false)
      return
    }
    if (this.tap && this.path.origin && !this.path.free) {
      if (this.grasp && step) this.moveHandle(p,step)
      return
    }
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
    this.lift()
    const t = performance.now()
    if (!cancelled) {
      if (this.tap) this.prepareHit(Math.min(1, this.tap.r), releaseForce(this.tap,this.origin.stamp,sampledAt,t), t)
      else {
        const force = this.path.release()
        if (force) this.prepareHit(1, force, t)
      }
    }
    if (cancelled) {
      if (this.impact?.voice) this.synth?.cancel(this.impact.voice)
      this.impact = null
      this.pose.swing = null
      this.pose.pull = 0
    }
    if (this.grasp && !this.impact) {
      this.pose.pull = 0
      if (this.pose.carry?.start == null) this.pose.drop(t)
    }
    if (this.pose.grip) this.pose.seen = this.pose.pickup < .95 ? -Infinity : t
    this.pose.pickup = 1
    // A click can be the only sample on the rim before a large trackpad
    // flick. Retain that starting point, without keeping the button down.
    const anchor = this.tap && !this.grasp && !cancelled && !this.touch && this.pose.grip && this.path.last
    this.reach = !cancelled && !this.touch && this.pose.grip ?
      e ? {x:e.clientX,y:e.clientY} : this.origin : null
    this.reachPeak = null
    this.touch = this.pose.grip = this.pose.hover = false
    this.grasp = this.origin = this.stroke = this.tap = null
    this.hoverAt = anchor && nearMetal(anchor) ? anchor : null
    if (this.hoverAt) this.path.begin(this.hoverAt)
    else this.path.clear()
    this.scroll = new ScrollTurn()
    this.motion = new Motion()
    this.motion.prev = null
    wake()
  }
  // A palm in the middle of a ringing bowl. The high modes go first. The
  // longer it stays the less is left, and nothing after about 1.5 s.
  lay(force){
    if(this.touch&&!reduce)navigator.vibrate?.(4)
    this.up(true)
    this.key=0;this.locked=false;this.updateLock();this.drone=null
    withdraw(e=>e.line[1]===this.i)
    this.palm={at:room.ctx.currentTime,force}
    this.synth.press(force,this.palm.at)
    wake()
  }
  lift(){
    if(!this.palm)return
    const {at,force}=this.palm,now=room.ctx.currentTime
    this.palm=null
    this.synth?.release(now)
    studio?.event(this,3,force,Math.min(palming.longest,now-at),false,at)
    wake()
  }
  tune(hz,play=true){
    this.unhum()
    this.synth?.retune(hz)
    this.name(hz)
    if(play)this.hit(.55)
    if(this.locked)conduct(performance.now())
  }
  name(hz){
    values[this.i]=hz;this.index=nearest(hz)
    const note=ladder[this.index]
    const name=(Math.abs(note.hz-hz)>.006?'≈ ':'')+note.name
    const frequency=hzText(hz)+' '+tr('hz')
    const label='<span>'+name+'</span><small>'+frequency+'</small>'
    this.label.innerHTML=label
    this.tuning.innerHTML=label+'<svg><use href="#arrow"/></svg>'
    this.btn.ariaLabel=tr('bowl',this.i+1)+', '+name+', '+frequency
    this.tuning.title=tr('tune')+' · '+name+' · '+frequency
    this.tuning.ariaLabel=tr('tune')+', '+this.btn.ariaLabel
  }
  voice(){
    return this.synth??=new Bronze(room,values[this.i],this.i,soundProfile())
  }
  // Hand a strike to the audio device for the moment `t` of the page.
  strike(r,strength,angle,t){
    unlock()
    const group=units.length>1&&room.model===2?units.map(u=>u.voice()):undefined
    return this.voice().hit(Math.min(1,r),strength,angle,Math.max(room.soon,room.clock.audioAt(t)),group)
  }
  // An immediate strike from the keyboard. The mallet catches up.
  hit(r,strength=1){
    const t=performance.now()
    const fixed = !this.pose.grip && t - this.pose.seen > 420
    if(fixed)this.steer(this.bearing,t)
    else this.point(this.pose.target,t)
    this.knock(r,strength,this.strike(r,strength,this.pose.target,t))
  }
  get bearing(){return -.4 + this.i * .63}
  // The contact itself: what the eye sees and what the tape remembers.
  knock(r,strength,voice,touch=false,auto=false){
    const t=performance.now(),angle=voice?.angle??this.pose.target
    if(touch&&!reduce)navigator.vibrate?.(7)
    if(!auto||!uiOpen())this.pose.strike(strength,settings.tool)
    studio?.event(this,0,r,strength,auto,voice?.at,angle)
    wake()
  }
  // The water and the light follow the voices themselves, beats included.
  sound(t){return this.synth?.state.read(room.clock.audioAt(t))}
  level(t){return clip(this.sound(t)?.level??0)}
  // Everything that rings, without beats.
  peak(t){return this.sound(t)?.peak??0}
  ringing(t){
    return !!this.synth&&room.ctx.state==='running'&&room.clock.audioAt(t)<this.synth.state.quietAt
  }
  // Heavy water calms down a moment after the metal. A bowl whose clock has
  // stopped stands still together with it.
  stirring(t){
    return this.ringing(t)||!!this.pond?.moving&&(!this.synth||room.ctx.state==='running')
  }
  // The bowl fell silent by itself. That is not a gesture, so nothing goes
  // on the tape and the next strike continues with the same voice.
  settle(){
    if(!this.synth?.state.voices.length||room.ctx.state!=='running')return
    this.synth.rest()
    this.synth.state.forget(room.ctx.currentTime)
  }
  // The hand is leading the pad along the rim right now.
  sing(v,s){
    const t=performance.now(),{angle}=this.pose
    this.pose.press(v,s,t)
    this.sung=t
    studio?.event(this,1,v,s,false,room.soon,angle)
    this.voice().rub(v,s,angle)
    wake()
  }
  // Steady singing of a locked bowl or under a held key.
  hum(now,until){
    if(this.pose.grip||this.impact||!(this.locked||this.key&&performance.now()-this.key>280)){
      this.unhum()
      return
    }
    this.drone??={at:now,angle:this.pose.moving?this.pose.target:this.bearing}
    const d=this.drone
    for(d.at=Math.max(d.at,now);d.at<=until;d.at+=stride){
      announce({at:d.at,drone:true,auto:!!this.locked,line:[0,this.i,1,null,this.locked?.8:this.keyForce,.51,wrapAngle(d.angle)]})
      d.angle+=circling*stride
    }
  }
  unhum(){
    if(!this.drone)return
    this.drone=null
    withdraw(e=>e.drone&&e.line[1]===this.i)
  }
  // Follow the next planned contact with the mallet.
  expect(entry,t){
    const hand=this.pose
    if(!entry||hand.grip||this.impact)return
    const wait=room.clock.perfAt(entry.at)-t
    if(wait>rising)return
    if(hand.hover)this.leaveRim()
    const angle=this.bearingOf(entry)
    if(entry.line[2]===0)hand.prepare(angle,strikeGap(entry.line[5]),t,t+wait)
    else if(this.singingBefore(entry.at)){
      // Rubs follow each other several frames apart. Glide between them.
      const {at,angle:from}=this.rubbed
      hand.aim(wrapAngle(from+wrapAngle(angle-from)*clip(1-wait/1000/(entry.at-at))),t)
    }else{
      hand.aim(angle,t)
      hand.awaited=true
    }
    hand.due=t+wait
    wake()
  }
  // A planned rub is heard now.
  glide(v,s,entry){
    const angle=this.bearingOf(entry)
    if(!this.pose.grip&&!uiOpen())this.pose.press(v,s,performance.now())
    this.rubbed={at:entry.at,angle}
    this.pose.awaited=false
    this.pose.due=-Infinity
    studio?.event(this,1,v,s,entry.auto!==false,entry.at,angle)
    wake()
  }
  singingBefore(at){return !!this.rubbed&&at-this.rubbed.at<.3&&at>=this.rubbed.at}
  // The oldest tapes keep no angle. Let the mallet circle by itself.
  bearingOf({at,line:[,,kind,,,,angle]}){
    if(angle!=null)return angle
    return kind===1&&this.singingBefore(at)?wrapAngle(this.rubbed.angle+circling*(at-this.rubbed.at)):this.bearing
  }
  damp(){
    this.up(true);this.key=0;this.locked=false;this.updateLock();this.drone=null
    withdraw(e=>e.line[1]===this.i)
    if(this.synth)studio?.event(this,2,0,0,true)
    this.synth?.stop();this.synth=null
    wake()
  }
}

// Relabel the existing units without retuning or disturbing a ringing voice.
function translateBowls(){
  $('mute').ariaLabel=tr(+$('volume').value?'mute':'unmute')
  for(const u of units){u.name(values[u.i]);u.updateLock()}
}
function layout(){
  terrace.compose(performance.now())
  wake()
}
const cancelChimes=()=>withdraw(e=>e.chime)
stage.addEventListener('pointerdown',cancelChimes)
stage.addEventListener('click',cancelChimes)
function hush(){room?.endPour();studio?.quiet();withdraw();contacts.clear();lookDrag=null;preview?.stop();units.forEach(u=>u.damp())}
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
// The words of a practice change the height of the footer, and the caption
// of a single bowl stands right above it.
if(window.ResizeObserver){
  const sizes=new ResizeObserver(layout)
  sizes.observe(stage);sizes.observe(document.querySelector('footer'))
}
else window.addEventListener('resize',layout)
