// A bowl as plain numbers, without a page or an audio device. A gesture is
// first planned here as a voice: which partials, when, how strong and for how
// long. sound.js builds its nodes from that voice and the water reads the same
// one, so the eye and the ear cannot drift apart.

// The voice of live playing and of new recordings, 1 or 2. A tape keeps the
// voice it was made with. Compare both blindly in checks/compare-v1-v2.html.
const defaultModel=2

// Inácio, Henrique & Antunes, Table I. Each pair is one split mode, Hz.
// Only the relative positions come from measurements. See MUSIC.md.
const spectra=[
  [[219.6,220.6],[609.1,609.9],[1135.9,1139.7],[1787.6,1787.9],[2555.2,2564.8]],
  [[310.2,312.1],[828.1,828.8],[1503.4,1506.7],[2328.1,2340.1],[3303.7,3312.7]],
  [[513,523.6],[1451.2,1452.2],[2659.9,2682.9],[4083,4091.7],[5665.6,5669.8]]
]
const colors=[
  [[.35,.068,.022,.009,.003], [3.95,2.2,1.25,.74,.36]],
  [[.33,.119,.043,.011,.004], [3.24,2.54,1.32,.68,.4]],
  [[.30,.101,.067,.029,.009], [2.95,2.3,1.86,.98,.49]]
]
// The second voice. Three more pairs continue the measured rows upwards, they
// are an extrapolation. The fundamental keeps its level and decay.
const richer=[
  [[.35,.135,.072,.032,.016,.01,.0065,.004], [3.95,1.9,1,.6,.34,.22,.15,.11]],
  [[.33,.15,.08,.034,.017,.0105,.007,.0045], [3.24,2.1,1.1,.6,.36,.23,.16,.11]],
  [[.3,.14,.09,.042,.02,.012,.008,.005], [2.95,2,1.3,.8,.42,.26,.18,.12]]
]
// Water loads the wide low shapes most. With the fundamental held in place
// the higher ones move up against it, each a little further.
const waterShift=[0,1,1.7,2.2,2.6,2.9,3.1,3.2]
// Suede, wood, felt. `attack` is the time of contact in seconds and `cut` the
// highest pitch in Hz it excites well, both for a blow of middle strength.
// `sing` shares a rub among the modes, `bloom` slows the entry of the high ones.
// `ring` tells how a blow inside the bowl differs from one on the rim, see ringOf.
const mallets=[
  {attack:.0085,cut:1300,upper:.95,sing:[1,.2,.07,.024,.01,.004,.002,.001],bloom:.12,ring:.2},
  {attack:.0028,cut:5200,upper:1.5,sing:[1,.42,.2,.095,.05,.024,.012,.006],bloom:.34,ring:.1},
  {attack:.016,cut:560,upper:.85,sing:[1,.09,.02,.005,.0015,.0005,.0002,.0001],bloom:.12,ring:.36}
]
// A palm in the middle: seconds in which it takes the fundamental down by 1/e,
// how much faster each higher mode goes, and the longest touch on a tape.
const palming={fade:.2,rise:1.1,longest:4}
// The shapes of the rim that the water shows, from four crests to twelve.
const shapes=5
// Seconds in which the crests of a singing rim follow the pad.
const lag=.05
// Seconds. A rub feeds the metal for `hold` and is repeated before it ends.
const timing={attack:.009,build:.16,hold:.115,fade:.028,cut:.2}
const hush60=.001 // -60 dB against a full strike
// Seconds. A moment meant for a sample can come out a rounding error short of
// it. Chromium then bends the envelope one sample late, -38 dB off at the end
// of a short attack. So every bend is planned a hair later. A wave is the other
// way round: started late it misses a sample, so it starts a hair early. The
// first voice is frozen as it was, only its exports are corrected in tape.js.
const hair=1e-9

// Two shapes of one split mode stand a quarter of a wave apart around the rim.
// A mallet between their crests excites both and they beat, on a crest it
// excites one and the sound is even. Their sum, the attack, stays the same.
const usualAngle=-.4
function doublet(n,angle,pulse){
  const c=Math.abs(Math.cos(n*(angle??usualAngle))),s=Math.abs(Math.sin(n*(angle??usualAngle)))
  const weak=Math.min(.8,.62*pulse*Math.min(c,s)/Math.max(c,s))
  const pair=[1.39/(1+weak),1.39*weak/(1+weak)]
  return c<s?pair.reverse():pair
}
// Ratios to the fundamental and splits in Hz, as measured and continued.
function ladderOf(id){
  const row=spectra[id],middle=j=>(row[j][0]+row[j][1])/(row[0][0]+row[0][1])
  const list=row.map(([lo,hi],j)=>({ratio:middle(j),split:(hi-lo)*2/(row[0][0]+row[0][1])}))
  // The steps between neighbours grow evenly, as in any thin ring.
  const [a,b,c]=[2,3,4].map(middle),bend=c-2*b+a
  for(let step=c-b+bend,ratio=c+step;list.length<richer[id][0].length;step+=bend,ratio+=step)
    list.push({ratio,split:.0025*ratio})
  return list
}
// The partials of the second voice. `weight` is a mode without its share of
// the pair, `level` includes the share for a contact at this angle.
function richPartials(bowl,drift,angle){
  const {id,f,rich,pulse,rate}=bowl
  const response=Math.min(1,Math.pow(220/f,.37)),[amps,decay]=richer[id],list=[]
  for(const [j,{ratio,split}] of ladderOf(id).entries()){
    const base=f*ratio*(1+(j?drift:0)),gap=Math.min(.8+j*.8,split*f)*.72*pulse
    if(base>Math.min(8500,rate*.46))continue
    const weight=amps[j]*response*(j?rich/(1+(base/4200)**2):1)
    const natural=decay[j]*Math.sqrt(response),share=doublet(j+2,angle,pulse)
    for(const side of pulse?[-1,1]:[0]){
      const pitch=base+side*gap*.5
      list.push({j,side,base:pitch,hz:pitch*tuned(bowl,j),weight,
        level:weight*(pulse?share[side>0?1:0]:1.39),natural,life:.05+natural*6.5})
    }
  }
  return list
}
// Every partial of the bowl before a gesture gives it energy.
function partials(bowl,drift=0,angle){
  if(bowl.model===2)return richPartials(bowl,drift,angle)
  const {id,f,rich,pulse,count}=bowl
  const response=Math.min(1,Math.pow(220/f,.37))
  const row=spectra[id],[amps,decay]=colors[id],list=[]
  for(const [j,[lo,hi]] of row.entries()){
    const ratio=(lo+hi)/(row[0][0]+row[0][1])
    const split=Math.min(.8+j*.8,(hi-lo)*2*f/(row[0][0]+row[0][1]))*.72*pulse
    const base=f*ratio*(1+(j||!count?drift:0))
    // Keep even the highest notes soft and avoid folding modes past Nyquist.
    if(base>Math.min(8500,bowl.rate*.46))continue
    const weight=amps[j]*(j?rich:1)*(j?response/(1+(base/2700)**2):response)
    const natural=decay[j]*Math.sqrt(response)
    for(const side of pulse?[-1,1]:[0]){
      const pitch=base+side*split*.5
      list.push({j,side,base:pitch,hz:pitch*tuned(bowl,j),
        level:weight*(side===1?.39:side===0?1.07:1),natural,life:.05+natural*6.5})
    }
  }
  return list
}
// Water raises everything above the fundamental.
const tuned=(bowl,j)=>j?1+.018*bowl.amount*(bowl.model===2?waterShift[j]:1):1
// Material and water colour everything above the fundamental.
const colorOf=(bowl,j)=>j&&bowl.count?[.94,1.53,.42][bowl.tool]*(1-.31*bowl.amount):1
const dampingOf=bowl=>1-.23*bowl.amount
// How long a strike can ring, in seconds. The fundamental outlives the rest.
function ringTime(id,f){
  return .05+colors[id][1][0]*Math.sqrt(Math.min(1,Math.pow(220/f,.37)))*6.5
}

// A blow lasts as long as the pad needs to spring back: longer on felt, shorter
// for a hard blow. A long contact cannot excite a fast vibration.
function strikeOf(bowl,force){
  const {attack,cut,upper}=mallets[bowl.tool],edge=cut*(.55+.75*force)
  const pass=f=>1/(1+(f/edge)**2)
  // Whole samples again, the browsers round the bends of an envelope.
  return {attack:bowl.snap(attack*(1.3-.6*force)),gain:p=>p.j?upper*pass(p.base)/pass(bowl.f)*(1-.31*bowl.amount):1}
}
// Every strike has a separate envelope and phase, including on the same note.
function planHit(bowl,at,{r,force,angle}){
  at=bowl.snap(at)
  if(bowl.model===2)return planBlow(bowl,at,{r,force,angle})
  const phase=bowl.count?bowl.phaseAt(at):0
  const parts=partials(bowl,.0012*Math.sin(bowl.index*2.4))
  for(const p of parts){
    const brightness=bowl.count&&p.j?.46+.74*force:1
    p.peak=force*p.level*brightness*colorOf(bowl,p.j)*(p.j?.18+.82*r*r:.81+.17*r)
    p.phase=p.j?0:phase
    p.attack=timing.attack
    p.tau=p.natural*dampingOf(bowl)
  }
  return {at,angle,ring:ringOf(bowl,r),force,phase,
    f:bowl.f,index:bowl.index,parts,end:at+parts[0].life}
}
function planBlow(bowl,at,{r,force,angle}){
  const phase=bowl.phaseAt(at),{attack,gain}=strikeOf(bowl,force)
  const parts=partials(bowl,.0012*Math.sin(bowl.index*2.4),angle)
  for(const p of parts){
    p.peak=force*p.level*gain(p)*(p.j?.18+.82*r*r:.81+.17*r)
    p.phase=p.j?0:phase
    // The hard core of the pad leads its yielding outer layer. Short
    // bright partials arrive first and shed their energy more readily.
    p.attack=bowl.snap(attack/(1+[.32,.15,.24][bowl.tool]*p.j))
    const loss=1+[.074,.038,.142][bowl.tool]*p.j
    p.tau=p.natural*dampingOf(bowl)*(p.j===1?1.17:1)/loss
    p.lines=[{at:at+p.attack,from:p.peak,to:0,tau:p.tau}]
  }
  return {at,angle,ring:ringOf(bowl,r),force,phase,
    f:bowl.f,index:bowl.index,parts,end:at+parts[0].life}
}
// A sympathetic response is a free vibration of the receiving doublet.
// Approximate the spectrum of the brief contact by adding a weak octave
// to the actual partials. It drives the neighbour, never the dry signal.
function sympathy(bowl,source){
  const {f,palm}=bowl,at=bowl.snap(source.at)
  if(bowl.model!==2||palm&&palm.at<=at&&at<palm.until)return
  const overlap=hz=>1/(1+((hz-f)/(.8+.0035*f))**2)
  let drive=0
  for(const p of source.parts)drive+=p.peak*(overlap(p.hz)+(p.j?0:.43*overlap(2*p.hz)))
  if(drive<.005)return
  const angle=Math.PI/8,force=Math.min(.072,drive*.156)
  const parts=partials(bowl,0,angle).filter(p=>!p.j)
  const attack=bowl.snap(.075),tau=1.42*dampingOf(bowl),life=attack+6.5*tau
  for(const p of parts){
    const peak=p.level*force
    Object.assign(p,{phase:0,peak,attack,tau,life,lines:[{at:at+attack,from:peak,to:0,tau}]})
  }
  return {at,f,angle,force,phase:0,passive:true,parts,end:at+life}
}
// A blow inside the bowl also pushes its floor, and the water answers with a round
// swell from the middle. The number is above that of the pad for a blow off the rim.
const ringOf=(bowl,r)=>mallets[bowl.tool].ring*(1+2.4*Math.max(0,1-r*r))
// The continuous voice has its own bank so a strike never resets the singing.
function planSong(bowl,at){
  const parts=partials(bowl)
  for(const p of parts)Object.assign(p,{phase:0,lines:[]})
  return {at:bowl.snap(at),phase:0,f:bowl.f,parts,song:true,touches:[],end:Infinity}
}
// Excite resonances alone. The moving point of contact changes the mix of
// partials smoothly, without a broadband friction loop.
function planRub(bowl,song,at,{force,speed,angle}){
  at=bowl.snap(at)
  if(bowl.model===2)return planStroke(bowl,song,at,{force,speed,angle})
  const targets=song.parts.map(p=>{
    const color=p.j&&angle!=null?1+.18*Math.cos((p.j+2)*angle):1
    return p.level*force*[1,.34,.11,.035,.014][p.j]*color*colorOf(bowl,p.j)*(p.j?.55+speed*.85:1.19)
  })
  return {at,until:at+timing.hold,force,angle,damping:dampingOf(bowl),targets}
}

// The pair turns behind the mallet. Its two halves change places four times in
// a round, and a listener in one spot hears four crests pass by. The metal
// needs time to follow, so a fast hand blurs them. Pressure and speed open the
// higher modes gradually, on wood most of all.
function planStroke(bowl,song,at,{force,speed,angle}){
  const {sing,bloom}=mallets[bowl.tool],turn=angle??usualAngle,drive=force*(.55+.45*speed)
  // Uneven grip at two scales around the hammered wall. Only the upper
  // modes carry this texture. It stops changing when the hand stops.
  const tooth=.65*Math.sin(13*turn)+.35*Math.sin(31*turn+.6)
  const shares=sing.map((_,j)=>doublet(j+2,angle,bowl.pulse))
  const targets=song.parts.map(p=>{
    const share=p.side?shares[p.j][p.side>0?1:0]:1.39
    const grain=p.j?1+tooth*[.22,.31,.1][bowl.tool]*speed:1
    const pass=grain*(1+(p.j?.18:.25)*Math.cos(2*(p.j+2)*turn))
    return p.weight*share*force*sing[p.j]*pass*(p.j?(.4+1.2*drive*drive)*(1-.31*bowl.amount):1.05)
  })
  return {at,until:at+timing.hold,force,angle,damping:dampingOf(bowl),targets,
    builds:song.parts.map(p=>timing.build*(1+bloom*p.j)*(p.j?1.68-.81*drive:1))}
}

// The latest entry of a list in time that has already begun.
function current(list,t){
  let from=0,to=list.length
  while(from<to){
    const i=(from+to)>>1
    if(list[i].at<=t)from=i+1
    else to=i
  }
  return list[from-1]
}
// Envelope of one partial, before a hand on the metal damps the voice.
function envelope(voice,p,t){
  if(p.lines){
    if(!voice.song){
      if(t<voice.at||t-voice.at>p.life)return 0
      if(t-voice.at<p.attack)return p.peak*(t-voice.at)/p.attack
    }
    const line=current(p.lines,t)
    if(!line)return 0
    const {at,from,to,tau}=line
    return to+(from-to)*Math.exp((at-t)/tau)
  }
  const dt=t-voice.at
  if(dt<0||dt>p.life)return 0
  return dt<p.attack?p.peak*dt/p.attack:p.peak*Math.exp((p.attack-dt)/p.tau)
}
function damping(voice,t){
  if(voice.fade==null||t<=voice.fade)return 1
  return t<voice.fade+timing.cut?Math.exp((voice.fade-t)/timing.fade):0
}
// How fast a palm drains a mode, per second.
const palmRate=(j,force)=>(1+palming.rise*j)*(.4+.6*force)/palming.fade
// The sound pressure of a voice at one instant. Used to compare the model
// with the nodes in checks/audio.html.
function sampleVoice(voice,t){
  if(t<voice.at||t>voice.end)return 0
  const dim=damping(voice,t)
  return voice.parts.reduce((sum,p)=>sum+envelope(voice,p,t)*dim*
    Math.sin(2*Math.PI*p.hz*(t-voice.at)+p.phase),0)
}
// Where the crests of a singing rim stand, as cos 2nθ and sin 2nθ for every shape.
// Under a pad that drags the wall along there is no motion inwards, the crests are
// a quarter of a wave away (Inácio 2006). They follow the hand with a small lag.
// Left alone, the two halves of a pair drift apart in time and the crests breathe
// between two places.
function leanAt(song,touch,t){
  const held=Math.min(t,touch.until),fade=Math.exp((touch.at-held)/lag),turn=2*(touch.angle??usualAngle)
  return Array.from({length:shapes},(_,j)=>{
    const x=-Math.cos(turn*(j+2)),y=-Math.sin(turn*(j+2)),[u,v]=touch.lean?.[j]??[x,y]
    const [one,two]=song.parts.filter(p=>p.j===j),beat=two&&t>held?Math.cos(2*Math.PI*(two.hz-one.hz)*(t-held)):1
    return [x+(u-x)*fade,(y+(v-y)*fade)*beat]
  })
}

// A heavy thing that follows a goal: it starts gently, arrives in about three
// times `lag` seconds and never overshoots. The motion between two frames is
// exact for a goal that moves evenly, so the frame rate does not matter.
class Follower{
  constructor(size){
    this.at=Array(size).fill(0);this.speed=Array(size).fill(0);this.goal=Array(size).fill(0)
  }
  step(dt,goal,lag){
    if(!(dt>0))return
    for(let i=0;i<goal.length;i++){
      const w=1/(lag[i]??lag),drift=(goal[i]-this.goal[i])/dt,behind=-2*drift/w,fade=Math.exp(-w*dt)
      const a=this.at[i]-this.goal[i]-behind,b=this.speed[i]-drift+w*a
      this.at[i]=goal[i]+behind+(a+b*dt)*fade
      this.speed[i]=drift+(b-w*(a+b*dt))*fade
      this.goal[i]=goal[i]
    }
  }
  // Be there already, at rest.
  jump(goal){
    for(let i=0;i<goal.length;i++){this.at[i]=this.goal[i]=goal[i];this.speed[i]=0}
  }
}

class BowlState{
  constructor(id,f,{rich=1,pulse=1,amount=0,tool=0,count=0,model=1}={},rate=48000){
    Object.assign(this,{id,f,rich,pulse,amount,tool,count,model,rate})
    this.voices=[];this.song=null;this.index=0;this.palm=null
    this.ratios=ladderOf(id).slice(0,shapes).map(step=>step.ratio)
  }
  // A partial starts at zero exactly on a sample, as its oscillator does.
  snap(t){return Math.round(t*this.rate)/this.rate+(this.model===2?hair:0)}
  get strikes(){return this.voices.filter(v=>!v.song&&!v.passive)}
  // Voices that nobody has damped before this moment.
  heard(t){return this.voices.filter(v=>v.at<=t&&v.end>t&&!(v.fade<=t))}
  add(voice){
    if(voice.song)this.song=voice
    else if(!voice.passive)this.index=voice.index+1
    this.voices.push(voice)
    return voice
  }
  // Estimate the fundamental still ringing at the instant of contact.
  // If the next impulse would nearly cancel it, start that pair in
  // quadrature. Never change the phase or envelope of an earlier hit.
  phaseAt(t){
    let x=0,y=0
    for(const v of this.voices){
      if(v.song||v.f!==this.f||v.at>t||v.end<=t||v.fade<=t)continue
      const dt=t-v.at
      for(const p of v.parts){
        if(p.j)break
        const a=2*Math.PI*p.base*dt+v.phase
        const level=this.model===2?envelope(v,p,t):p.peak*Math.exp(-dt/p.tau)
        x+=level*Math.cos(a)
        y+=level*Math.sin(a)
      }
    }
    if(x>=-.35*Math.hypot(x,y))return 0
    return y<0?-Math.PI/2:Math.PI/2
  }
  // Write a rub into the singing voice. It replaces everything later.
  rub(plan){
    const {at,until}=plan,{parts,touches}=this.song
    while(touches.at(-1)?.at>=at)touches.pop()
    const before=touches.at(-1)
    // Metal at rest has no crests yet, they appear right where the hand asks.
    if(before&&envelope(this.song,parts[0],at)>.01*this.full.pair)plan.lean??=leanAt(this.song,before,at)
    for(const [i,p] of parts.entries()){
      const from=envelope(this.song,p,at),to=plan.targets[i]
      while(p.lines.at(-1)?.at>=at)p.lines.pop()
      const build=plan.builds?.[i]??timing.build,top=to+(from-to)*Math.exp((at-until)/build)
      p.tau=p.natural*plan.damping
      p.lines.push({at,from,to,tau:build},{at:until,from:top,to:0,tau:p.tau})
    }
    touches.push(plan)
  }
  // A partial decays differently from this moment on. Returns what its node
  // has to do. The end of the attack is left alone.
  bend(voice,p,t,tau){
    const at=voice.song?t:Math.max(t,this.snap(voice.at+p.attack+.001)),from=envelope(voice,p,at)
    while(p.lines.at(-1)?.at>=at)p.lines.pop()
    p.lines.push({at,from,to:0,tau})
    return {voice,p,at,tau}
  }
  // A palm takes the high modes away first. Lifted early, it leaves a softer
  // and darker sound that rings on with its own decay.
  press(t,force=1){
    this.palm={at:this.snap(t),until:Infinity,force}
    const song=this.song
    if(song?.at>t)this.cancel(song)
    else if(song){
      while(song.touches.at(-1)?.at>t)song.touches.pop()
      if(song.touches.length)song.touches.at(-1).until=Math.min(song.touches.at(-1).until,t)
    }
    return this.heard(this.palm.at).flatMap(v=>this.muffle(v))
  }
  release(t){
    const palm=this.palm
    if(!palm||palm.until<Infinity)return []
    palm.until=this.snap(t)
    return this.voices.filter(v=>v.end>t&&!(v.fade<=t)).flatMap(v=>v.parts.map(p=>this.bend(v,p,palm.until,p.tau)))
  }
  // What the palm that lies on the bowl does to one voice.
  muffle(voice){
    const {at,until,force}=this.palm
    return voice.parts.flatMap(p=>{
      const rate=palmRate(p.j,force),from=Math.max(at,voice.at)
      const list=[this.bend(voice,p,from,1/(1/p.tau+rate))]
      if(until<Infinity)list.push(this.bend(voice,p,until,p.tau))
      return list
    })
  }
  // Drop everything planned after this moment. What already sounds rings on.
  cancelAfter(t){
    for(const v of this.voices.filter(v=>v.at>t))this.cancel(v)
    this.cut(t)
  }
  // The same for singing alone. A rub in progress ends by itself as if no
  // other had been planned.
  cut(t){
    if(this.song?.at>t)this.cancel(this.song)
    const touches=this.song?.touches
    if(!(touches?.at(-1).at>t))return
    this.rub(current(touches,t))
  }
  cancel(voice){
    this.voices=this.voices.filter(v=>v!==voice)
    if(this.song===voice)this.song=null
    if(!voice.song&&!voice.passive)this.index=Math.min(this.index,voice.index)
  }
  // A hand on the metal. Voices planned for later never start.
  damp(t){
    for(const v of this.voices)if(v.at>t)this.cancel(v)
    for(const v of this.heard(t))this.fade(v,t)
  }
  fade(voice,t){
    voice.fade=Math.min(voice.fade??Infinity,t)
    voice.end=Math.min(voice.end,voice.fade+timing.cut)
    if(this.song===voice)this.song=null
  }
  // Release the memory of what can no longer be heard.
  forget(t){
    this.voices=this.voices.filter(v=>v.end>t)
    const song=this.song
    if(!song)return
    for(const p of song.parts)while(p.lines[1]?.at<=t)p.lines.shift()
    while(song.touches[1]?.at<=t)song.touches.shift()
  }
  // Loudness of a full strike on this note: of the pair and of everything.
  get full(){
    const key=[this.f,this.pulse,this.rich].join()
    if(this.fullKey!==key){
      this.fullKey=key
      const parts=partials(this),sum=list=>list.reduce((s,p)=>s+p.level,0)
      this.fullStrike={pair:.98*sum(parts.filter(p=>!p.j)),all:sum(parts)}
    }
    return this.fullStrike
  }
  // When the sum of the envelopes falls 60 dB below a full strike.
  get quietAt(){
    const limit=hush60*this.full.all
    return this.voices.reduce((latest,v)=>{
      const [p]=v.parts,line=p.lines?.at(-1)
      const start=p.lines?line?.at??v.at:v.at+p.attack
      const sum=v.parts.reduce((s,q)=>s+(q.lines?q.lines.at(-1)?.from??0:q.peak),0)
      const tau=p.lines?line?.tau??0:p.tau
      let at=Math.min(v.end,start+tau*Math.log(Math.max(1,sum/limit)))
      // The high modes are long gone by then. Correct the guess for that.
      for(let i=0;i<2&&at>start;i++){
        const left=v.parts.reduce((s,q)=>s+envelope(v,q,at),0)
        if(left)at=Math.min(v.end,Math.max(start,at+tau*Math.log(left/limit)))
      }
      return Math.max(latest,at)
    },-Infinity)
  }
  // The bowl at one moment of the audio clock.
  //   peak     all envelopes added up, without beats, 1 is a full strike
  //   level    the fundamental with its real beats, 1 is a full strike
  //   contact  how firmly the mallet feeds the metal right now
  //   exciter  bearing at the pad, to seed a standing wave once
  //   waves    the shapes of the rim with n=2…6. Each has its pitch `hz` and its
  //            swing along the rim: the mean square of the motion at the bearing
  //            θ is ½(a+b·cos 2nθ+c·sin 2nθ), `power` is [a,b,c] and a=1 is the
  //            fundamental of a full strike. The hum of a pair does not beat in
  //            it, only the place of the crests moves. Coupling converts this
  //            acoustic amplitude to an estimated wall displacement for water.
  //   blows    the strikes of the last second, for the slow swell of the water
  //   quietAt  when the bowl falls silent if nobody touches it again
  read(t){
    let peak=0,x=0,y=0,contact=0,exciter=null
    // The motion of a shape is the sum of cos nθ and sin nθ, both swing with a
    // phase of their own. Strikes add up with their phases, singing with its power.
    const strokes=Array(shapes).fill(0),loads=Array(shapes).fill(0)
    const swings=Array.from({length:shapes},()=>[0,0,0,0]),powers=swings.map(()=>[0,0,0]),blows=[]
    for(const v of this.voices){
      if(t<v.at||t>=v.end)continue
      const dim=damping(v,t),touch=v.song?dim===1&&current(v.touches,t):t<v.at+.034&&v,angle=v.angle??usualAngle
      if(!v.passive&&touch&&(!v.song||t<touch.until))contact=Math.max(contact,touch.force)
      const sizes=Array(shapes).fill(0),turns=[]
      for(const p of v.parts){
        const level=envelope(v,p,t)*dim,phase=2*Math.PI*p.hz*(t-v.at)+p.phase
        peak+=level
        if(!p.j){x+=level*Math.cos(phase);y+=level*Math.sin(phase)}
        if(p.j>=shapes)continue
        sizes[p.j]+=level
        const turn=turns[p.j]??=[phase,phase]
        turn[p.side>0?1:0]=phase
        if(!p.side)turn[1]=phase
      }
      // An acoustic amplitude is not a displacement gauge. Estimate the coupling
      // to water separately, weighting concurrent contacts by their modal energy.
      // The contact-time filter and the gesture scale are model choices (art.md).
      const span=v.parts[0].attack
      const impulse=v.song?1:v.force**.65*(.006/span)**.62
      for(let j=0;j<shapes;j++){
        const energy=sizes[j]**2
        strokes[j]+=energy
        loads[j]+=energy*impulse**2/(v.song?1:1+(.20*span*this.f*(this.ratios[j]-1))**2)
      }
      if(v.song){
        const last=current(v.touches,t),lean=last&&leanAt(v,last,t)
        if(last)exciter??=last.angle
        if(lean)sizes.forEach((size,j)=>{
          const e=size*size
          powers[j][0]+=e;powers[j][1]+=e*lean[j][0];powers[j][2]+=e*lean[j][1]
        })
        continue
      }
      sizes.forEach((size,j)=>{
        if(!size)return
        const c=size*Math.cos((j+2)*angle),s=size*Math.sin((j+2)*angle),[a,b]=turns[j],sum=swings[j]
        sum[0]+=c*Math.cos(a);sum[1]+=c*Math.sin(a);sum[2]+=s*Math.cos(b);sum[3]+=s*Math.sin(b)
      })
      const age=t-v.at
      if(!v.passive&&age<1&&dim===1)blows.push({at:v.at,age,force:v.force,angle,inside:(v.ring/mallets[this.tool].ring-1)/2.4,soft:v.parts[0].attack})
    }
    const {pair,all}=this.full
    const waves=swings.map(([a,b,c,d],j)=>{
      const one=a*a+b*b,two=c*c+d*d,[e,f,g]=powers[j]
      return {hz:this.f*this.ratios[j]*tuned(this,j),coupling:strokes[j]?Math.sqrt(loads[j]/strokes[j]):1,
        power:[one+two+e,one-two+f,2*(a*c+b*d)+g].map(v=>v/(pair*pair))}
    })
    return {peak:peak/all,level:Math.hypot(x,y)/pair,contact,exciter,waves,blows,quietAt:this.quietAt}
  }
}
