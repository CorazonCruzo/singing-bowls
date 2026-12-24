const wrapAngle=a=>Math.atan2(Math.sin(a),Math.cos(a))
// A mouse or a trackpad gives us no pen pressure. A short tap is light,
// holding at the rim draws the head back. Keep the centre free for damping.
function tapForce(p,t){
  if(p.pen)return .075+.925*clip(p.pen)
  const r=p.body?1:p.r
  const light=.14+.20*clip(r)**2
  if(r<.31)return light
  const start=Math.max(light,clip((r-1)/.5))
  return start+(1-start)*clip((t-p.t-42)/495)
}
// The audio context may take longer to unlock than an entire tap. Use the
// interval between input samples even if both handlers run much later.
function releaseForce(p,down,up,now){
  const duration=up-down
  return tapForce(p,Number.isFinite(duration)&&duration>=0 ? p.t+duration : now)
}
// At a seated angle a small circle on the trackpad can extend far beyond
// the projected ellipse. Keep exact rays for collisions. Soften the bearing
// only on the inside, where a few vertical pixels can turn the wrist sharply.
function handPoint(view,x,y){
  const p=view.locate(x,y)
  p.screen=Math.hypot(x,y)
  p.screenAngle=Math.atan2(y,x)
  p.body=y>0 && p.r>1 && x*x+y*y<1.13
  p.bearing=p.a+wrapAngle(p.screenAngle-p.a)*.73*ease(clip((.96-p.r)/.75))
  return p
}
const strikeGap=force=>.045+.415*force
const drawSpan=(r,grasp)=>grasp ? grasp.force(r) : clip((r-1.06)/.44)
function swingForce(span,speed=span){
  // A quick push adds energy. Slowing for the last few pixels should
  // still deliver most of a long backswing.
  const release=.075+.76*span+.165*span*span
  return clip(release+(speed-span)*(speed>span ? .62 : .15))
}

// First intersection of the sampled stroke with the outside of the bowl.
// Work in the rim plane, using the previous bearing as the local x-axis.
// Both endpoints can be outside, even on opposite sides of the instrument.
function rimContact(from,to,radius){
  const da=to.a-from.a
  const inward=from.r-to.r*Math.cos(da), across=to.r*Math.sin(da)
  if(inward<=0 || from.r<radius)return null
  const length2=inward*inward+across*across
  const disc=radius*radius*length2-(from.r*across)**2
  if(disc<=0)return null
  const normal=Math.sqrt(disc)
  const fraction=(from.r*from.r-radius*radius)/(from.r*inward+normal)
  if(fraction>1+1e-6)return null
  return {angle:wrapAngle(from.a+Math.atan2(across*fraction,from.r-inward*fraction)),
    travel:normal/radius, fraction}
}

// Dragging the handle and tracing the lip use the same swept collisions.
// For the handle the starting bearing belongs to the pad. Measure travel
// in screen radii from the fingers, independent of the height of the grip.
class HandleDrag {
  constructor(p, handle, angle, table, gap, tilt) {
    this.handle = handle
    this.angle = angle
    this.table = table
    this.radius = 1 + (table ? .30 : gap)
    this.baseX = this.baseY = 0
    const normal = Math.atan2(Math.sin(angle)*Math.sin(tilt),Math.cos(angle))
    // On the mat draw directly away from the bowl. Once raised, favour
    // the contact normal if the grip projects across the opening.
    this.axis = table ? p.screenAngle : normal +
      clip(wrapAngle(p.screenAngle-normal),-.55,.55)*.65*clip(p.screen)
  }
  sample(p, dx, dy) {
    const c = Math.cos(this.axis), s = Math.sin(this.axis)
    const out = this.radius + dx*c + dy*s, side = dy*c - dx*s
    const r = Math.hypot(out,side)
    const a = wrapAngle(this.angle + Math.atan2(side,out))
    return {...p,r,a,bearing:a,screen:r,screenAngle:a,centre:r<.08,grasp:this,dx,dy}
  }
  // After lifting from the mat or circling the rim the hand is in a new
  // stance. Measure the next draw from contact, ignoring any overshoot.
  rebase(angle) {
    this.table = false
    this.anchor = null
    const a = this.axis + wrapAngle(angle-this.angle)
    this.baseX = Math.cos(a)-this.radius*Math.cos(this.axis)
    this.baseY = Math.sin(a)-this.radius*Math.sin(this.axis)
  }
  force(r) {
    // Reserve enough travel for a long, deliberate throw. Lifting from
    // the mat alone doesn't count as a full backswing.
    const reach = Math.max(0,r - (this.table ? this.radius : 1.04))
    return clip((this.table ? .17 : 0) + 1.28*reach/(1+.4*reach))
  }
}

// The projected rim is an ellipse, but the hand often draws a small circle.
// Use bearing to steer and screen distance to recognise a deliberate pull
// away. A circular stroke must not leave the metal at the far side.
class RimPath {
  constructor() {
    this.clear()
  }
  clear() {
    this.last = null
    this.free = false
    this.inward = 0
    this.outward = 0
    this.crossing = false
    this.origin = this.stop = null
    this.movedAt = null
    this.drawAngle = null
    this.span = this.charge = 0
    this.contactRadius = 1.06
    this.canRelease = false
    this.drawnAt = -Infinity
  }
  begin(p, free = false, held = false) {
    this.clear()
    this.free = free
    if (held && p.r >= .31) this.origin = p
    this.canRelease = free && held
    if (free) {
      this.span = drawSpan(p.r,p.grasp)
      this.drawAngle = p.a
      this.drawnAt = p.t
    }
    this.last = p
  }
  release() {
    // Letting go after a circular stroke must not add an unwanted knock.
    if (!this.free || !this.canRelease) return 0
    return Math.max(this.charge,swingForce(this.span))
  }
  strike(angle, speed) {
    const impact = Math.max(this.charge,swingForce(this.span,clip(speed/5.5)))
    this.clear()
    this.stop = angle
    return {angle,gap:0,impact,transfer:false}
  }
  follow(p, hover = false, lifting = !!p.grasp) {
    let prev = this.last
    this.last = p
    // After a collision the pointer may continue right through the bowl.
    // Keep the head on the entry side until a new draw or a tangential turn.
    if (this.stop != null) {
      const turn = Math.abs(wrapAngle(p.a - this.stop))
      if (p.centre || p.r < .56 || turn > 1.04) return null
      if (p.r > 1.11 && (!prev || p.r > prev.r || Math.abs(wrapAngle(prev.a-this.stop))>1.04)) {
        this.free = true
        this.canRelease = !hover
        this.drawnAt = p.t
      } else if (!prev || turn < .055 ||
                 Math.abs(wrapAngle(p.a-prev.a))*p.r <= Math.abs(p.r-prev.r)) return null
      this.stop = null
      prev = p
    }
    const dt = prev ? Math.max(6, p.t - prev.t) : 0
    const da = prev ? wrapAngle(p.a - prev.a) : 0
    const radial = prev ? prev.r - p.r : 0
    const speed = dt ? Math.max(0,radial * 1000 / dt) : 0
    this.inward = Math.max(speed,this.inward*Math.exp(-dt/110))
    const away = prev ? p.screen - prev.screen : 0
    // A short outward flick can lift the head even on the foreshortened
    // part of the rim. Changing perspective during a lap cannot.
    this.outward = Math.max(0, this.outward + away - Math.abs(da) * p.screen)

    const start = this.origin
    if (start) {
      // Decide the initial intent before testing the return segment.
      // Shrinking unprojected radius alone is normal on the far arc.
      const sideways=p.screenAngle==null?0:start.screen*Math.abs(Math.sin(p.screenAngle-start.screenAngle))
      // At a low viewing angle even a small screen circle can start
      // outside the far rim. Use angular travel for these short arcs.
      const threshold=Math.min(.018,start.screen*.048)
      const outward=p.r>start.r+.035&&p.screen>start.screen+.018
      if(!start.grasp && !outward && start.screen<=1.16 && sideways>threshold && sideways>1.55*Math.abs(p.screen-start.screen)){
        this.begin(p)
        return {angle:p.bearing,gap:0,impact:0,transfer:false}
      }
      // Pressing, drawing out and pushing in can be parts of one gesture.
      // A sideways start hands control to the circular stroke instead.
      const forward = start.r - p.r*Math.cos(p.a-start.a)
      const side = Math.abs(p.r*Math.sin(p.a-start.a))
      // Only stationary time charges a held stroke. An outward movement
      // that takes several slow frames must not count as a long press.
      if (Math.hypot(forward,side)>.02) this.movedAt ??= p.t
      const until = this.movedAt ?? p.t
      const hold = start.grasp ? 0 : tapForce(start,until)*ease(clip((until-start.t-85)/140))
      if (!this.free && forward > .065 && forward > .95*side &&
          (p.screen < start.screen-.024 || forward > .45)) {
        this.charge = hold
        return this.strike(start.a,Math.max(this.inward,forward*1000/Math.max(10,p.t-start.t)))
      }
      // A short sideways lead is common when taking hold on a trackpad.
      // Keep the handle attached until a clear arc or an outward stroke.
      const draw = start.grasp ? p.r-start.r > .055 && forward < .05 :
        forward < -.055 && -forward > .58*side && p.screen > start.screen+.020
      if (!this.free && draw) {
        this.contactRadius = Math.min(1.06,start.r+(start.grasp ? .038 : .065),p.r-1e-4)
        this.canRelease = this.free = true
      }
      if (this.free) this.charge = hold
      if (this.free || side > (start.grasp ? .35 : (forward < -.02 ? .18 : .095)) || p.centre) this.origin = null
    }

    // Test the whole segment before centre and side-transfer handling.
    if (this.free && prev && dt) {
      const hit = rimContact(prev,p,this.contactRadius)
      if (hit) {
        const velocity = Math.max(this.inward,hit.travel*1000/dt)
        if (!hover || (this.span >= .20 && velocity >= 1.1 && p.t-this.drawnAt < 850)) {
          return {...this.strike(hit.angle,velocity),fraction:hit.fraction}
        }
      }
    }
    if (p.centre) {
      this.crossing = true
      this.free = false
      this.span = this.outward = 0
      return null
    }
    const transfer = this.crossing || Math.abs(da) > 1.32
    this.crossing = false
    if (p.screen > 1.29 || (p.r > 1.23 && this.outward > .16) ||
        (hover && p.r > 1.10 && this.outward > .07)) this.free = true
    if (this.free && this.outward > .07 && away > 0 && !transfer) this.drawnAt = p.t
    const alongRim = p.screen < 1.16 && Math.abs(da) > Math.max(.008, Math.abs(radial)*1.25)
    if (p.grasp && this.free && p.r > p.grasp.radius+.055) this.canRelease = true
    const turn = this.drawAngle != null && Math.abs(wrapAngle(p.a-this.drawAngle)) > .23
    const drawing = this.canRelease || (this.span >= .2 && p.t-this.drawnAt < 850)
    if (this.free && (p.r <= this.contactRadius || (alongRim && !lifting && (!drawing || turn)))) {
      this.free = false
      this.canRelease = false
      this.drawAngle = null
      this.contactRadius = 1.06
      this.span = this.charge = this.outward = this.inward = 0
      this.drawnAt = -Infinity
    }
    if (this.free) {
      this.drawAngle ??= p.a
      const draw = drawSpan(p.r+1.06-this.contactRadius,p.grasp)
      this.span = Math.max(this.span,draw)
      let gap = strikeGap(Math.max(draw,this.charge))
      if (p.grasp) gap = p.r-this.contactRadius
      else if (!hover && this.canRelease) {
        // A draw starting on the rim can move beyond full volume. Soften
        // the extra reach in screen space instead of hitting a hard stop.
        const extra = Math.max(0,p.r-this.contactRadius-.44)*Math.min(1,p.screen/p.r)
        gap += .72*Math.tanh(extra/.72)
      }
      return {angle:p.a,gap,impact:0,transfer}
    }
    return {angle:p.bearing??p.a, gap:0, impact:0, transfer}
  }
}

// A trackpad scroll advances the current contact instead of changing zoom.
// Keep the axis for the whole swipe so diagonal jitter cannot reverse it.
class ScrollTurn {
  constructor() {
    this.last = -Infinity
    this.pending = 0
  }
  push(x, y, mode, t) {
    if (t - this.last > 165) this.horizontal = Math.abs(x) > Math.abs(y)
    const delta = this.horizontal ? x : y
    if (!delta) return
    this.last = t
    const pixels = delta * (mode === 1 ? 16 : mode === 2 ? 120 : 1)
    if (this.pending * pixels < 0) this.pending = 0
    this.pending = clip(this.pending + pixels * .014, -.48, .48)
    this.time ??= t - 8
  }
  take(t) {
    if (!this.pending) return 0
    const dt = clip(t - this.time, 0, 100)
    this.time = Math.max(this.time, t)
    const step = clip(this.pending * (1 - Math.exp(-dt / 22)), -.007 * dt, .007 * dt)
    this.pending -= step
    if (Math.abs(this.pending) < .001) {
      this.pending = 0
      this.time = null
    }
    return step
  }
}
// Positions have been unprojected onto the plane of the rim. Ignore radial
// jumps across the centre. Friction supplies energy over time, not per event.
class Motion{
  reset(p){
    this.prev=p;this.spin=0;this.travel=0;this.speed=0;this.drive=0
  }
  move(p,frameMs=0){
    const last=this.prev
    // A slow renderer can take longer than the pause threshold for a
    // single frame. Only bridge that frame when both ends are in contact.
    if(!last||p.t-last.t>Math.max(225,frameMs)){this.reset(p);return}
    const dt=(p.t-last.t)/1000
    if(dt<.003||Math.hypot(p.x-last.x,p.y-last.y)<.2)return
    this.prev=p
    let da=wrapAngle(p.a-last.a)
    if(Math.min(p.r,last.r)<.115||Math.abs(da)>1.46){this.reset(p);return}
    const rate=Math.max(-12,Math.min(12,da/dt))
    const smooth=1-Math.exp(-dt/.074)
    this.spin+=(rate-this.spin)*smooth
    this.travel=this.travel*Math.exp(-dt/.45)+da
    const speed=Math.abs(this.spin)
    this.speed=Math.min(1,speed/5.3)
    const contact=Math.min(1,Math.max(0,1.36-Math.abs(p.r-.94)*1.38))
    const pressure=contact*(p.pen?.46+.64*p.pen:p.active?1:.8)
    const slip=Math.max(.36,1-Math.max(0,speed-5.5)*.11)
    const traction=Math.min(1,Math.abs(this.travel)*3.1)*Math.min(1,speed/2.32)
    const target=slip*pressure*traction
    this.drive+=(target-this.drive)*(1-Math.exp(-dt/(target>this.drive?.56:.135)))
    return {force:this.drive>.009?Math.sqrt(this.drive)*.98:0,speed:this.speed}
  }
}
