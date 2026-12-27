// The head travels around the outside of the vessel. Lengths are in bowl
// radii, angles in radians. The pivot lies inside the padded part of the rod.
const pivot = .265
function restingMallet(x, z, dx, dz) {
  const length = Math.hypot(dx, dz)
  dx /= length
  dz /= length
  x += dx * pivot
  z += dz * pivot
  return { dx, dz, radius: Math.hypot(x, z), angle: Math.atan2(z, x) }
}
const wideRest = restingMallet(1.13, .66, .585, -.81)
const narrowRest = restingMallet(-.80, 1.25, 1, -.14)
const ensembleRest = restingMallet(1.34, .73, .32, -.95)
// Effective return of the hand, in radii/s and inverse seconds. The
// hard stick leaves sooner, felt absorbs more of the incident speed.
const rebounds = [{speed:5.6,rate:18},{speed:9.4,rate:22},{speed:3.04,rate:15.6}]

// Each voice retains its own stroke clock. Only one of these targets
// steers the wood. Preparations can overlap, so compare their deadlines.
let aimOrder=0
function leadingHand(units,t) {
  let live, next, last
  for (const u of units) {
    const p=u.pose
    if (p.grip || p.hover || p.carry || u.impact) {
      if (!live || p.order>live.pose.order) live=u
    } else if (p.due>=t) {
      if (!next || p.due<next.pose.due) next=u
    } else if (p.moving && t-p.seen<1450 && (!last || p.order>last.pose.order)) last=u
  }
  return live || next || last || units.at(-1)
}

class Mallet {
  constructor() {
    this.order = 0
    this.seen = -Infinity
    this.grip = false
    this.hover = false
    this.moving = false
    this.direct = false
    this.flight = null
    this.swing = null
    this.carry = null
    this.pickup = 1
    this.target = this.angle = this.speed = 0
    this.lift = this.rise = this.wrist = this.turn = 0
    this.pull = this.gap = this.outward = 0
    this.recoil = this.kick = 0
    this.weight = .32
    this.rubbing = this.arc = 0
    this.rubAt = this.struckAt = -Infinity
    this.rebound = rebounds[0]
    this.due = -Infinity
    this.awaited = false
  }
  aim(angle, t, pull = 0, direct = false) {
    if (!this.moving) {
      this.time = t
      this.previousTarget = angle
    } else if (!direct && t - this.time > 250) this.time = t
    this.due = -Infinity
    this.moving = true
    this.direct = direct
    this.order = ++aimOrder
    this.seen = t
    this.target = angle
    this.pull = pull
  }
  guide(angle, t, pull = 0, transfer = false, rod = null) {
    // A jump between two quick samples needs a short transfer. A similar
    // arc over a long frame is just normal travel along the lip.
    const arc = Math.abs(wrapAngle(angle - this.angle))
    const jump = Math.abs(wrapAngle(angle-this.target)) > clip(.26+(t-this.seen)*.015,.54,1.4)
    // On a new press the local angle may already name the destination
    // of a hover flight. Depart from the actual wood on the last frame.
    const redirect = rod && (this.flight || this.carry)
    if (redirect || !this.flight && (this.lift < .92 || transfer || jump || arc > 1.55)) {
      const from = rod && this.moving ? {position:rod.position.clone(), q:rod.q.clone(),
        angle:Math.atan2(rod.position.z,rod.position.x),lift:this.lift,rest:this.rest} :
        {rest:this.rest, lift:this.lift, angle:this.angle, wrist:this.wrist,
        gap:this.gap, recoil:this.recoil, weight:this.weight, rubbing:this.rubbing, arc:this.arc}
      const span = Math.abs(wrapAngle(angle-from.angle))
      const duration = 68 + 54 * (1 - this.lift) + 56 * Math.min(1, span / 2)
      this.carry = null
      this.flight = {from, start:t, duration, progress:0, crossing:ease(clip((span-.72)/.9))}
      this.angle = this.previousTarget = angle
      this.speed = this.rise = this.kick = this.recoil = this.outward = 0
      this.lift = 1
      this.gap = pull
    }
    this.aim(angle, t, pull, true)
  }
  press(force, speed, t=this.time) {
    this.rubAt=t
    this.feed=force
    this.sliding=.45+.55*speed
  }
  windUp(t, moving = false, force=drawWeight(this.gap), arrival=t) {
    if (this.carry) {
      // Start the stroke at the actual held pose, including a pickup from
      // the mat. Reaching the lip and sounding the note share one clock.
      const {dx,dy} = this.carry
      const pickup = this.lift < .72
      const duration = (pickup ? 105 : moving ? 22 : 44) +
        Math.min(moving ? 27 : 74,Math.hypot(dx,dy)*81)
      this.flight = null
      this.lift = this.pickup = 1
      this.angle = this.previousTarget = this.target
      this.rise = this.speed = this.turn = this.kick = this.recoil = this.pull = 0
      this.swing = {gap:0,duration,end:t+duration,from:this.weight,force}
      this.drop(t,duration)
      return
    }
    // Close the gap on a short accelerating stroke. A longer pickup and the
    // downswing overlap, so the audio can start on the first contact frame.
    const gap = Math.max(.018, this.gap + this.recoil)
    this.pull = 0
    this.kick = this.recoil = 0
    this.turn = this.speed = 0
    // An incoming stroke has already covered the backswing. Only the
    // last bit of pad travel remains once it reaches the wall.
    const duration = moving ? 16 + gap * 33 : 37 + Math.min(62, gap * 152)
    if (this.flight) arrival = Math.max(arrival,this.flight.start+this.flight.duration)
    this.swing = {gap, duration, end:Math.max(t + duration, arrival),from:this.weight,force}
  }
  // A strike announced ahead of time. Pick the mallet up, draw it back and
  // reach the rim exactly at `end`, however many frames there are until then.
  prepare(angle, pull, t, end) {
    const gap = Math.max(.018, this.gap + this.recoil)
    const duration = this.swing?.duration ?? 37 + Math.min(62, gap * 152)
    this.aim(angle, t, pull)
    this.awaited = true
    if (end - t > duration) this.swing = null
    else this.swing = {gap:this.swing?.gap ?? gap, duration, end,
      from:this.swing?.from??this.weight,force:drawWeight(pull)}
  }
  // The announced strike will not come. Put the mallet down in silence.
  lower(t) {
    if (this.grip || this.hover || !this.awaited) return
    this.awaited = false
    this.due = -Infinity
    this.swing = null
    this.pull = 0
    this.seen = Math.min(this.seen, t - 1450)
  }
  drop(t,duration=115) {
    if (this.carry) {
      this.carry.start = t
      this.carry.duration = duration
    }
  }
  land(t=this.time) {
    this.time=t
    if(this.swing)this.weight=this.swing.force
    this.swing = this.flight = this.carry = null
    this.arc=0
    this.awaited = false
    this.due = -Infinity
    this.angle = this.previousTarget = this.target
    this.lift = 1
    this.gap = this.outward = this.kick = this.recoil = 0
  }
  strike(strength,tool=0) {
    // A knock flicks the wrist back. A direct tap still plays immediately
    // if the player has not picked up the mallet yet.
    if (this.lift > .78 && Math.abs(wrapAngle(this.target - this.angle)) < .38) {
      this.rebound=rebounds[tool]??rebounds[0]
      this.kick = this.rebound.speed*(.06+.94*strength)
      this.struckAt=this.time
      this.weight=strength
      this.rubAt=-Infinity
    }
  }
  get touching() {
    return !this.carry && !this.flight && !this.swing && this.lift > .93 && this.gap + this.recoil < .034 &&
      Math.abs(wrapAngle(this.target - this.angle)) < .6
  }
  get needsFrame() {
    // A stationary hand can keep the mallet in place without redrawing it.
    return this.moving && (!!this.swing || !!this.flight || !!this.carry || !(this.grip || this.hover) || this.time - this.seen < 1200)
  }
  advance(t, rest) {
    if (this.rest !== rest) {
      this.rest = rest
      if (!this.lift) this.angle = rest.angle
      // A guide event can precede the first painted pose of a new bowl.
      const from=this.flight?.from
      if(from&&!from.rest){from.rest=rest;from.angle=rest.angle}
    }
    if (!this.moving) return
    // Integrate the same springs at high and low refresh rates. Never catch
    // up an entire background tab suspension in one visible frame.
    const elapsed = clip(t - this.time, 0, 100) / 1000
    this.time = Math.max(t, this.time)
    const steps = Math.ceil(elapsed * 240)
    const held = this.grip || this.hover || !!this.swing || t - this.seen < 1450
    const travel = wrapAngle(this.target - this.previousTarget)
    const velocity = steps ? travel/elapsed : 0
    for (let i = 0; i < steps; i++) {
      const target = this.previousTarget + travel * (i + 1) / steps
      this.step(elapsed / steps, held, target, velocity, t-(steps-i-1)*elapsed*1000/steps)
    }
    if (steps) this.previousTarget = this.target
    if(held && this.direct && elapsed>=.1)this.angle+=wrapAngle(this.target-this.angle)
    if (this.flight) {
      this.flight.progress = clip((t - this.flight.start) / this.flight.duration)
      if (this.flight.progress === 1) this.flight = null
    }
    const grip = this.carry
    if (grip) {
      const follow = 1-Math.exp(-elapsed/.052)
      grip.draw = mix(grip.draw??0,this.gap,follow)
      grip.trailX += (grip.dx-grip.trailX)*follow
      grip.trailY += (grip.dy-grip.trailY)*follow
      if (grip.start != null) {
        const phase = clip((t-grip.start)/grip.duration)
        grip.blend = this.swing ? phase*phase*(1.32-.32*phase) : ease(phase)
        if (phase === 1) this.carry = null
      }
    }
    const sliding=t-this.rubAt<130
    this.rubbing+=((sliding?this.sliding:0)-this.rubbing)*(1-Math.exp(-elapsed/.081))
    if (this.swing) {
      const phase = clip(1 - (this.swing.end - t) / this.swing.duration)
      // A loaded wrist describes a bow. Travel starts with zero speed,
      // carries momentum into the wall and ends at the booked sample.
      const {gap,from,force}=this.swing
      this.weight=mix(from,force,ease(phase))
      this.arc=Math.sin(Math.PI*phase)**2*clip(2.4*gap)
      this.gap = gap * (1 - phase*phase*(.78+.22*phase))
      this.outward = 0
      if (phase === 1) {
        // A stalled frame may outlast the idle timeout. Complete contact
        // before allowing the hand to put the mallet back down.
        this.land()
        this.seen=Math.max(this.seen,t)
      }
    }else{
      this.arc=0
      const goal=sliding?this.feed:this.pull>.045?drawWeight(this.pull):.32
      if(t-this.struckAt>64||sliding)this.weight+=(goal-this.weight)*(1-Math.exp(-elapsed/.096))
    }
    if (!held && !this.carry && this.lift < .001 && Math.abs(wrapAngle(this.angle - rest.angle)) < .001) {
      this.angle = rest.angle
      this.lift = this.rise = this.speed = this.wrist = this.turn = 0
      this.gap = this.outward = this.recoil = this.kick = 0
      this.moving = false
    }
  }
  step(dt, held, target, velocity, t) {
    const rest = this.rest
    let error = wrapAngle((held ? target : rest.angle) - this.angle)
    // Keep momentum when the pointer passes the diametrically opposite point.
    if (!this.direct && !this.grip && !this.swing && Math.abs(error) > 2.5 && error * this.speed < -1) {
      error -= Math.sign(error) * 2 * Math.PI
    }
    // Lift the handle first. On the way back, clear the bowl before lowering.
    const height = held ? this.pickup : Math.min(this.lift, Math.abs(error) * 1.45 + Math.abs(this.speed) * .115)
    const riseRate = held ? 14 : 12
    this.rise += dt * riseRate * (riseRate * (height - this.lift) - 2 * this.rise)
    this.lift = clip(this.lift + dt * this.rise)

    let wanted
    if (held && this.direct) {
      // Filter small trackpad steps in angle space, never the raw stroke
      // used for collision and velocity. Predict only while moving in the
      // same direction and bound the angular error on a fast turn.
      wanted = clip(velocity, -11, 11)
      this.speed += (wanted - this.speed) * (1 - Math.exp(-dt / .032))
      const delta = wrapAngle(target - this.angle)
      const lead = this.speed*delta>0 && wanted*delta>0 ? this.speed*.013 : 0
      const tau = .029 - .013*ease(clip(Math.abs(this.speed)/4))
      const advance = (delta+lead)*(1-Math.exp(-dt/tau))
      this.angle += Math.sign(delta)*clip(Math.abs(advance),Math.max(0,Math.abs(delta)-.088),Math.abs(delta))
    } else {
      const speedLimit = held ? 9.5 * clip((this.lift - .12) / .74) : 5.5
      const rate = held ? 30 : 14
      wanted = clip(error * rate / 1.84, -speedLimit, speedLimit)
      this.speed += dt * clip(1.84 * rate * (wanted - this.speed), -115, 115)
      this.angle += dt * this.speed
    }

    // The hand leads the turn, the padded end resists. On braking the grip
    // rocks slightly past neutral and settles while the head stays in place.
    const lead = held && !this.swing ? Math.tanh(this.speed * .31) : 0
    this.turn += dt * (310 * (lead - this.wrist) - 29 * this.turn)
    this.wrist += dt * this.turn
    const free=!this.grip&&!this.hover&&!this.awaited&&this.seen<=this.struckAt
    const withdraw=free ? .087*ease(clip((t-this.struckAt-120)/260)) : 0
    const separation = held ? this.pull + withdraw + .12 * clip((Math.abs(error) - .4) * 2.4) : .14
    const rate = held && this.direct ? 36 : 23
    this.outward += dt * rate * (rate * (separation - this.gap) - 2 * this.outward)
    this.gap = Math.max(0, this.gap + dt * this.outward)
    if(this.kick||this.recoil){
      const rate=this.rebound.rate,tail=Math.exp(-rate*dt)
      const b=this.kick+rate*this.recoil
      this.recoil=(this.recoil+b*dt)*tail
      this.kick=(this.kick-rate*b*dt)*tail
    }
  }
}
