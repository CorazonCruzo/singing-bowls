const wrapAngle=a=>Math.atan2(Math.sin(a),Math.cos(a))
// A mouse or a trackpad gives us no pen pressure. A short tap is light,
// holding at the rim draws the head back. Keep the centre free for damping.
function tapForce(p,t){
  if(p.pen)return .075+.925*clip(p.pen)
  const r=p.body?1:p.edge>0?1+p.edge:p.r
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
// Keep the unprojected lip for rubbing, the visible surface for aiming,
// and screen coordinates for the hand. They differ most at a low seat.
function handPoint(view,x,y){
  const p=view.locate(x,y)
  p.edge=0
  if(p.r>1+1e-7){
    const wall=view.wall(x,y)
    p.body=wall!=null
    if(p.body)p.bearing=wall
    else {
      Object.assign(p,view.edge(x,y))
      // Away from the surface a horizontal pull still means the side,
      // even when perspective puts the widest point below the centre.
      p.bearing+=wrapAngle(p.screenAngle-p.bearing)*ease(clip(p.edge/.38))
    }
    // At the silhouette a rounded pixel can just miss the lip and hit a
    // lower strip. Blend across the uncertainty of that single pixel.
    const band=Math.min(.04,p.tolerance||0)
    if (p.r-1<band) p.bearing=p.a+wrapAngle(p.bearing-p.a)*ease((p.r-1)/band)
    return p
  }
  p.bearing=p.a+wrapAngle(p.screenAngle-p.a)*.73*ease(clip((.96-p.r)/.75))
  return p
}
const strikeGap=force=>.045+.415*force
// Inverse for the wrist while a stroke is still being drawn. Collision
// speed and pen pressure give the actual strength on release.
const drawWeight=gap=>clip((gap-.045)/.415)
const drawSpan=(r,grasp)=>grasp ? grasp.force(r) : clip((r-1.06)/.44)
function swingForce(span,speed=span){
  // A quick push adds energy. Slowing for the last few pixels should
  // still deliver most of a long backswing.
  const release=.075+.76*span+.165*span*span
  return clip(release+(speed-span)*(speed>span ? .62 : .15))
}

// First intersection of the sampled stroke with the outside of the bowl.
// Work in the hand's chart, using the previous bearing as the local x-axis.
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

// A picked side defines the axis of the stroke. Measure the hand in the
// image, in bowl radii. A grip already supplies a circular local chart.
const handPolar = p => p.screenAngle == null ? p : {r:p.screen,a:p.screenAngle}
const nearMetal = p => p.edge == null ? p.r <= 1.2 : p.edge <= .10
class RimPath {
  constructor() {
    this.clear()
  }
  clear() {
    this.last = this.origin = this.stop = this.lead = null
    this.free = this.canRelease = this.crossing = false
    this.movedAt = this.drawAngle = this.axis = null
    this.span = this.charge = this.inward = 0
    this.contactRadius = 1.06
  }
  begin(p, free = false, held = false) {
    this.clear()
    this.last = p
    if (held && p.r >= .31) {
      this.origin = p
      this.low = p.r-(p.tolerance??0)
      this.high = p.r+(p.tolerance??0)
    }
    if (free) {
      const {r} = handPolar(p)
      const wall = p.grasp || p.edge == null ? 1 : r-p.edge
      this.open(p,Math.min(r-.01,wall+.06),held)
      this.span = drawSpan(r+1.06-this.contactRadius,p.grasp)
    }
  }
  open(start, radius, held) {
    this.free = true
    this.canRelease = held
    this.drawAngle = start.bearing
    this.axis = handPolar(start).a
    this.contactRadius = radius
  }
  release() {
    if (!this.free || !this.canRelease) return 0
    return Math.max(this.charge,swingForce(this.span))
  }
  contact(p) {
    if (!this.free || !this.last) return null
    const hit = rimContact(handPolar(this.last),handPolar(p),this.contactRadius)
    if (hit) return hit
    if (p.grasp || p.edge == null || this.last.edge == null) return null
    // At a low viewing angle the visible bowl is elliptical, so an off-axis
    // return can reach the metal or lip outside the circular contactRadius.
    const enteredEdge = this.last.edge > .02 && p.edge <= .015 && p.edge < this.last.edge - .005
    const enteredLip = this.last.r > 1.05 && p.r <= 1.03 && this.last.r - p.r > .02
    if (!enteredEdge && !enteredLip) return null
    const a = handPolar(this.last), b = handPolar(p)
    const travel = Math.hypot(b.r*Math.cos(b.a)-a.r*Math.cos(a.a), b.r*Math.sin(b.a)-a.r*Math.sin(a.a))
    const fraction = enteredEdge ? clip((this.last.edge-.015)/Math.max(1e-6,this.last.edge-p.edge))
      : clip((this.last.r-1)/Math.max(1e-6,this.last.r-p.r))
    return {angle:p.bearing??p.a, travel, fraction}
  }
  strike(angle, speed, p, fraction) {
    const impact = Math.max(this.charge,swingForce(this.span,clip(speed/5.5)))
    const {axis,contactRadius} = this
    this.begin(p)
    this.stop = {angle,axis,r:contactRadius,at:p.t,cross:null}
    return {angle,gap:0,impact,transfer:false,fraction}
  }
  follow(p, hover = false, lifting = !!p.grasp) {
    const prev = this.last
    const dt = prev ? Math.max(6,p.t-prev.t) : 0
    const here = handPolar(p), before = prev && handPolar(prev)
    const da = prev ? wrapAngle(here.a-before.a) : 0
    const radial = prev ? before.r-here.r : 0
    const travel = Math.abs(da)*here.r
    const turn = travel > Math.max(.008,Math.abs(radial)*1.25)
    const hit = this.contact(p)
    this.last = p

    // A sweep through the bowl stops on entry. Accept another draw from
    // that side, or reacquire on a fresh approach after the follow-through.
    if (this.stop) {
      const {angle,axis,r,at} = this.stop
      const same = Math.abs(wrapAngle(here.a-axis)) < 1.04
      if (hover && !same && p.r>=.65 && nearMetal(p)) this.stop.cross = p
      if (p.centre || (nearMetal(p) ? p.r < .52 : here.r < r*.52)) return null
      const turning = turn && travel>.012 && Math.abs(da)<.8
      const settled = p.t - at >= 140
      const fresh = hover && nearMetal(prev) && prev.r>.85 && Math.abs(da)<.8 && (dt>225 || turning)
      if (same && here.r > r+.045 && (radial < 0 || Math.abs(da)>1.04)) {
        this.open({a:axis,bearing:angle},r,!hover)
      } else if (hover && !same && settled && radial < 0 && (this.stop.cross || nearMetal(prev) && prev.r>=.65)) {
        const anchor = this.stop.cross ?? prev
        const from = handPolar(anchor)
        this.lead = anchor
        if (here.r-from.r>.055 && p.screen>anchor.screen+.04) {
          this.open(anchor,Math.min(from.r+.06,mix(from.r,here.r,2/3)),false)
        }
      } else if (hover && (p.t-at>=260 || !same && settled && nearMetal(p) && dt>110)) {
        // After the follow-through window, never keep the mallet stuck.
      } else if (!fresh && !(same && turning) && !(hover && radial>.025 && nearMetal(p))) return null
      this.stop = null
    }

    const start = this.origin
    if (start) {
      const from = handPolar(start)
      const out = here.r*Math.cos(here.a-from.a)-from.r
      const side = Math.abs(here.r*Math.sin(here.a-from.a))
      const away = p.screen-start.screen
      if (Math.hypot(out,side)>.02) this.movedAt ??= p.t
      const until = this.movedAt ?? p.t
      const hold = tapForce(start,until)*ease(clip((until-start.t-85)/140))
      // A diagonal can coincide with the projected lip for a few pixels.
      // Keep it undecided while all samples still fit the same circle,
      // allowing for the projected width of one screen pixel.
      const sweep = Math.abs(wrapAngle(p.a-start.a))
      this.low = Math.max(this.low,p.r-(p.tolerance??0))
      this.high = Math.min(this.high,p.r+(p.tolerance??0))
      const lip = !lifting && this.low<=this.high+.001 && sweep>.045
      const tracing = !lifting && (side>Math.min(.018,start.screen*.048) && side>1.32*Math.abs(out) ||
        lip && sweep>.38)
      if (tracing) {
        this.begin(p)
        return {angle:p.bearing??p.a,gap:0,impact:0,transfer:false}
      }
      if (lip && !this.free) return {angle:start.bearing??start.a,gap:0,impact:0,transfer:false}
      if (!this.free && out < -.065 && -out > .95*side && (away < -.024 || out < -.45)) {
        this.axis = from.a
        this.contactRadius = from.r+.04
        this.charge = hold
        return this.strike(start.bearing??start.a,-out*1000/Math.max(10,p.t-start.t),p)
      }
      if (!this.free && out>.045 && out>.73*side && away>.022) {
        // Leave clearance for tremor even at the first sample of a short draw.
        const contact = from.r + (from.r<1 ? .065 : .06)
        this.open(start,Math.min(contact,mix(from.r,here.r,2/3)),true)
      }
      if (this.free) this.charge = hold
      if (this.free || p.centre || side>(lifting?.35:.09)) this.origin = null
    }

    // No deadline on a draw. A pause is silent. On resumption use the
    // speed of the returning segment, even if the device coalesced it.
    if (hit) {
      const speed = Math.max(this.inward*Math.exp(-dt/110),hit.travel*1000/(dt>225?160:dt))
      if (!hover || this.span>=.09 && speed>=.68) {
        return this.strike(this.drawAngle??hit.angle,speed,p,hit.fraction)
      }
      this.begin(p)
    }
    if (p.centre) {
      this.crossing = true
      this.lead = null
      return null
    }
    const transfer = this.crossing || Math.abs(da)>1.32
    this.crossing = false
    if (!this.free && !start && prev && !transfer) {
      // Judge outward progress from the anchor rather than wiping it on a
      // single jittery or slightly diagonal sample.
      if (this.lead) {
        const from = handPolar(this.lead)
        const out = here.r*Math.cos(here.a-from.a)-from.r
        const side = Math.abs(here.r*Math.sin(here.a-from.a))
        if (out<-.02 || radial>.035 || side>Math.max(.08,1.25*Math.max(0,out))) this.lead = null
      }
      if (!this.lead && radial<=.005 && prev.r>=.65 && nearMetal(prev)) this.lead = prev
      if (this.lead) {
        const from = handPolar(this.lead)
        const out = here.r*Math.cos(here.a-from.a)-from.r
        const side = Math.abs(here.r*Math.sin(here.a-from.a))
        const tol = Math.max(.025,(p.tolerance??0)+(this.lead.tolerance??0))
        if (out>(hover?.055:.16) && p.screen>this.lead.screen+.04 &&
            out>(hover?.75:1)*side && p.r>Math.max(1.03,this.lead.r+tol)) {
          this.open(this.lead,Math.min(from.r+.06,mix(from.r,here.r,2/3)),false)
        }
      }
    }
    if (this.free) {
      const off = Math.abs(wrapAngle(here.a-this.axis))
      const proj = here.r*Math.cos(here.a-this.axis)
      // In freehand hover mode, circling away from the drawn side abandons
      // that backswing so the mallet never freezes while the cursor moves on.
      if (hover && !p.grasp && (off>.95 || proj<this.contactRadius-.08)) {
        this.clear()
        this.last = p
        if (nearMetal(p)) this.lead = p
        return {angle:p.bearing??p.a,gap:0,impact:0,transfer:false}
      }
      this.inward = Math.max(0,radial*1000/dt,this.inward*Math.exp(-dt/110))
      const reach = (hover && !p.grasp ? proj : here.r)-this.contactRadius
      const draw = drawSpan(reach+1.06,p.grasp)
      this.span = Math.max(this.span,draw)
      let gap = strikeGap(Math.max(draw,this.charge))
      if (p.grasp) gap = Math.max(0,reach)
      else if (this.canRelease) gap += .72*Math.tanh(Math.max(0,reach-.44)/.72)
      return {angle:this.drawAngle??p.a,gap,impact:0,transfer:false}
    }
    return {angle:p.bearing??p.a,gap:0,impact:0,transfer}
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
