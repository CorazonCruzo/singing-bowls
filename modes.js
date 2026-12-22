// A bowl as plain numbers, without a page or an audio device. A gesture is
// first planned here as a voice: which partials, when, how strong and for how
// long. sound.js builds its nodes from that voice and the water reads the same
// one, so the eye and the ear cannot drift apart.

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
// Seconds. A rub feeds the metal for `hold` and is repeated before it ends.
const timing={attack:.009,build:.16,hold:.115,fade:.028,cut:.2}
const hush60=.001 // -60 dB against a full strike

// Every partial of the bowl before a gesture gives it energy.
function partials(bowl,drift=0){
  const {id,f,rich,pulse,amount,count}=bowl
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
      list.push({j,side,base:pitch,hz:pitch*(j?1+.018*amount:1),
        level:weight*(side===1?.39:side===0?1.07:1),natural,life:.05+natural*6.5})
    }
  }
  return list
}
// Material and water colour everything above the fundamental.
const colorOf=(bowl,j)=>j&&bowl.count?[.94,1.53,.42][bowl.tool]*(1-.31*bowl.amount):1
const dampingOf=bowl=>1-.23*bowl.amount
// How long a strike can ring, in seconds. The fundamental outlives the rest.
function ringTime(id,f){
  return .05+colors[id][1][0]*Math.sqrt(Math.min(1,Math.pow(220/f,.37)))*6.5
}

// Every strike has a separate envelope and phase, including on the same note.
function planHit(bowl,at,{r,force,angle}){
  at=bowl.snap(at)
  const phase=bowl.count?bowl.phaseAt(at):0
  const parts=partials(bowl,.0012*Math.sin(bowl.index*2.4))
  for(const p of parts){
    const brightness=bowl.count&&p.j?.46+.74*force:1
    p.peak=force*p.level*brightness*colorOf(bowl,p.j)*(p.j?.18+.82*r*r:.81+.17*r)
    p.phase=p.j?0:phase
    p.attack=timing.attack
    p.tau=p.natural*dampingOf(bowl)
  }
  return {at,angle,force,phase,f:bowl.f,index:bowl.index,parts,end:at+parts[0].life}
}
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
  return {at,until:at+timing.hold,force,angle,damping:dampingOf(bowl),
    targets:song.parts.map(p=>{
      const color=p.j&&angle!=null?1+.18*Math.cos((p.j+2)*angle):1
      return p.level*force*[1,.34,.11,.035,.014][p.j]*color*colorOf(bowl,p.j)*(p.j?.55+speed*.85:1.19)
    })}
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
  if(voice.song){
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
// The sound pressure of a voice at one instant. Used to compare the model
// with the nodes in checks/audio.html.
function sampleVoice(voice,t){
  if(t<voice.at||t>voice.end)return 0
  const dim=damping(voice,t)
  return voice.parts.reduce((sum,p)=>sum+envelope(voice,p,t)*dim*
    Math.sin(2*Math.PI*p.hz*(t-voice.at)+p.phase),0)
}
// Four antinodes stand around the rim, so angles repeat every quarter turn.
const quarter=a=>Math.atan2(Math.sin(4*a),Math.cos(4*a))/4

class BowlState{
  constructor(id,f,{rich=1,pulse=1,amount=0,tool=0,count=0}={},rate=48000){
    Object.assign(this,{id,f,rich,pulse,amount,tool,count,rate})
    this.voices=[];this.song=null;this.index=0
  }
  // A partial starts at zero exactly on a sample, as its oscillator does.
  snap(t){return Math.round(t*this.rate)/this.rate}
  get strikes(){return this.voices.filter(v=>!v.song)}
  // Voices that nobody has damped before this moment.
  heard(t){return this.voices.filter(v=>v.at<=t&&v.end>t&&!(v.fade<=t))}
  add(voice){
    this.voices.push(voice)
    if(voice.song)this.song=voice
    else this.index=voice.index+1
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
        const level=p.peak*Math.exp(-dt/p.tau)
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
    for(const [i,p] of parts.entries()){
      const from=envelope(this.song,p,at),to=plan.targets[i]
      while(p.lines.at(-1)?.at>=at)p.lines.pop()
      const top=to+(from-to)*Math.exp((at-until)/timing.build)
      p.lines.push({at,from,to,tau:timing.build},{at:until,from:top,to:0,tau:p.natural*plan.damping})
    }
    while(touches.at(-1)?.at>=at)touches.pop()
    touches.push(plan)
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
    if(!voice.song)this.index=Math.min(this.index,voice.index)
  }
  // A hand on the metal. Voices planned for later never start.
  damp(t){
    for(const v of this.voices)if(v.at>t)this.cancel(v)
    for(const v of this.heard(t))this.release(v,t)
  }
  release(voice,t){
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
      const start=v.song?line?.at??v.at:v.at+p.attack
      const sum=v.parts.reduce((s,q)=>s+(v.song?q.lines.at(-1)?.from??0:q.peak),0)
      const tau=v.song?line?.tau??0:p.tau
      return Math.max(latest,Math.min(v.end,start+tau*Math.log(Math.max(1,sum/limit))))
    },-Infinity)
  }
  // The bowl at one moment of the audio clock.
  //   peak     all envelopes added up, without beats, 1 is a full strike
  //   level    the fundamental with its real beats, 1 is a full strike
  //   antinode bearing of a crest of the standing wave, within a quarter turn
  //   contrast 0 when the crest moves all around, 1 for a clear standing wave
  //   contact  how firmly the mallet feeds the metal right now
  //   quietAt  when the bowl falls silent if nobody touches it again
  read(t){
    let peak=0,x=0,y=0,contact=0,touch=null,song
    // Complex amplitudes of the two shapes cos 2θ and sin 2θ.
    const c=[0,0],s=[0,0]
    for(const v of this.voices){
      if(t<v.at||t>=v.end)continue
      const dim=damping(v,t)
      if(v.song){
        song=current(v.touches,t)
        if(t<song?.until&&dim===1){
          touch=song
          contact=Math.max(contact,touch.force)
        }
      }else if(t<v.at+.034)contact=Math.max(contact,v.force)
      const angle=v.song?song?.angle:v.angle
      for(const p of v.parts){
        const level=envelope(v,p,t)*dim
        peak+=level
        if(p.j)continue
        const phase=2*Math.PI*p.hz*(t-v.at)+p.phase
        const re=level*Math.cos(phase),im=level*Math.sin(phase)
        x+=re;y+=im
        // The unequal pair adds up to a crest under the mallet at contact.
        const axis=2*((angle??0)-(this.pulse?.5*Math.atan(.39):0))
        const k=p.side===1?-Math.sin(axis):Math.cos(axis)
        const n=p.side===1?Math.cos(axis):Math.sin(axis)
        c[0]+=k*re;c[1]+=k*im;s[0]+=n*re;s[1]+=n*im
      }
    }
    const a2=c[0]**2+c[1]**2,b2=s[0]**2+s[1]**2,cross=2*(c[0]*s[0]+c[1]*s[1])
    const {pair,all}=this.full,sum=a2+b2
    return {peak:peak/all,level:Math.hypot(x,y)/pair,contact,
      antinode:touch?quarter(touch.angle??0):sum?Math.atan2(cross,a2-b2)/4:0,
      contrast:touch?1:sum?Math.hypot(a2-b2,cross)/sum:0,quietAt:this.quietAt}
  }
}
