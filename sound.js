// Audio nodes for the voices planned in modes.js.

// The air of three places for the second voice, computed on the spot. `taps`
// are single early reflections: seconds, strength, side. `echoes` are soft
// returns from afar. The diffuse rest takes the share `diffuse` of the energy,
// fades by 60 dB in `tail` seconds and is as bright as `tone`, in Hz. `level`
// is the average gain of it all for a note, it never passes `wettest`.
const wettest=.1
const airs=[
  // The lake. Cedar boards, a railing and a wall behind, then open air.
  {level:.079,tone:2900,tail:.85,from:.024,diffuse:.34,echoes:[[.087,.19,.54]],
    taps:[[.0034,1,-.3],[.0061,.8,.4],[.0097,.62,-.7],[.0143,.5,.65],[.0211,.34,-.15],[.0313,.22,.35]]},
  // Annapurna. Less wood, more distance, thin returns from the slopes.
  {level:.094,tone:1890,tail:1.94,from:.05,diffuse:.56,echoes:[[.19,.5,-.8],[.33,.4,.75],[.52,.27,-.4],[.77,.17,.5]],
    taps:[[.0067,1,.35],[.0131,.72,-.6],[.0232,.5,.8],[.0389,.36,-.85]]},
  // Darkness. A small quiet room, close walls.
  {level:.048,tone:1080,tail:.28,from:.006,diffuse:.43,echoes:[],
    taps:[[.0021,1,-.2],[.0038,.8,.3],[.0056,.55,-.5],[.0083,.35,.5]]}
]
// Impulse response of a place, left and right.
function airOf(place,rate){
  const {level,tone,tail,from,diffuse,echoes,taps}=airs[place]
  const length=Math.ceil(rate*tail),width=Math.round(rate*.0004)
  const toEar=(side,pan)=>Math.sqrt(.5+.5*side*pan)
  const ears=[-1,1].map(()=>new Float32Array(length))
  // Both parts are weighed by their gain for low notes, before the highs are
  // lost. Otherwise a dull tail would come out loud where the bowls sing.
  let seed=place*977+31,power=0
  for(const [e,side] of [-1,1].entries())for(let i=0,dull=0,loud=0,step=0;i<length;i++){
    if(i%32===0){
      const t=i/rate
      loud=Math.max(0,Math.min(1,(t-from)/.02))*Math.exp(-6.9*t/tail)
      for(const [at,force,pan] of echoes)if(Math.abs(t-at)<.12)loud+=force*toEar(side,pan)*Math.exp(-(((t-at)/.035)**2))
      // Distance swallows the highs first.
      step=1-Math.exp(-2*Math.PI*tone/(1+2*t)/rate)
    }
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const v=(seed/2147483648-1)*loud
    power+=v*v/2
    ears[e][i]=dull+=(v-dull)*step
  }
  const total=Math.min(level,wettest),rest=total*Math.sqrt(diffuse/power)
  const early=total*Math.sqrt((1-diffuse)*2/taps.reduce((sum,[,force])=>sum+force*force,0))
  for(const [e,side] of [-1,1].entries()){
    for(let i=0;i<length;i++)ears[e][i]*=rest
    // Wood returns a short rounded click.
    for(const [at,force,pan] of taps)for(let i=0;i<=width;i++)
      ears[e][Math.round(at*rate)+i]+=early*force*toEar(side,pan)*Math.sin(Math.PI*i/width)**2*2/width
  }
  return ears
}

class Room {
  constructor(context,model=1){
    this.ctx=context
    const c=context, bus=this.bus=c.createGain()
    const comp=this.comp=c.createDynamicsCompressor()
    comp.threshold.value=-10;comp.ratio.value=2.6;comp.knee.value=8
    comp.attack.value=.008;comp.release.value=.22
    const master=this.master=c.createGain()
    master.gain.value=0
    const limit=c.createWaveShaper()
    // WaveShaper clamps its input at ±1. Reserve space for overlapping
    // chords so even their peaks see the smooth end of the curve.
    this.headroom=4
    limit.curve=Float32Array.from({length:2048*this.headroom+1},(_,i)=>.96*Math.tanh(i/1024-this.headroom))
    bus.connect(comp).connect(master).connect(limit).connect(c.destination)
    this.airs=[]
    this.use(model)
    const noise=this.noise=c.createBuffer(1,c.sampleRate,c.sampleRate)
    const channel=noise.getChannelData(0)
    let seed=78
    for(let j=0;j<channel.length;j++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      channel[j]=seed/2147483648-1
    }
  }
  // A room that plays now, unlike an export. The compressor of Chromium takes
  // its own empty meter for a loud sound and starts ducked. A short release
  // lets it recover before the first strike. In Firefox this changes nothing.
  open(){
    this.live=true
    this.clock=new AudioClock(this.ctx)
    this.comp.release.value=.001
    this.comp.release.setValueAtTime(.22,.015)
    return this
  }
  // Every voice has its own acoustics. The live room changes them in silence,
  // when a tape begins or ends.
  use(model){
    if(model===this.model)return
    const c=this.ctx,t=c.currentTime
    if(this.model)for(const g of [this.wet,...this.airs])g?.gain.setTargetAtTime(0,t,.04)
    this.model=model;this.place=undefined
    if(model===2||this.wet)return
    // Short, unequal early reflections leave space for the long decay.
    this.wet=c.createGain();this.wet.gain.value=0
    this.bus.connect(this.wet)
    for(const [seconds,pan] of [[.027,-.59],[.043,.59],[.081,-.25]]){
      const delay=c.createDelay(),ear=c.createStereoPanner()
      ear.pan.value=pan;delay.delayTime.value=seconds
      this.wet.connect(delay).connect(ear).connect(this.comp)
    }
  }
  air(place){
    const c=this.ctx,g=c.createGain(),echo=c.createConvolver()
    const [left,right]=airOf(place,c.sampleRate),sound=c.createBuffer(2,left.length,c.sampleRate)
    sound.getChannelData(0).set(left);sound.getChannelData(1).set(right)
    g.gain.value=0;echo.normalize=false;echo.buffer=sound
    this.bus.connect(g).connect(echo).connect(this.comp)
    return g
  }
  // The earliest moment that still leaves the whole attack in the future,
  // ahead of the current hardware audio block so live strikes never step-click.
  get soon(){
    if(!this.live)return this.ctx.currentTime
    return this.ctx.currentTime+Math.max(.006,Math.min(.022,(this.ctx.baseLatency||0)+.006))
  }
  space(place,at=this.ctx.currentTime){
    if(place===this.place)return
    this.place=place
    if(this.model===2&&airs[place])this.airs[place]??=this.air(place)
    // A stopped tape may have planned another place for later.
    if(this.live)for(const g of [this.wet,...this.airs])g?.gain.cancelScheduledValues(at)
    if(this.model===2)for(const [i,g] of this.airs.entries())g?.gain.setTargetAtTime(i===place?1:0,at,.04)
    else this.wet.gain.setTargetAtTime([.049,.079,.009][place]??0,at,.04)
  }
  rustle(output,frequency,t,q=1.75,offset=t%1){
    const c=this.ctx,source=c.createBufferSource(),filter=c.createBiquadFilter(),v=c.createGain()
    source.buffer=this.noise;source.loop=true
    filter.type='bandpass';filter.Q.value=q;filter.frequency.value=frequency
    v.gain.value=0;source.connect(filter).connect(v).connect(output)
    source.start(t,offset)
    source.onended=()=>{source.disconnect();filter.disconnect();v.disconnect()}
    return {source,filter,g:v.gain}
  }
  // The stream sings in the air above the water. The less of it is left, the
  // higher the note, so the pitch follows the level seen on the screen.
  pour(from,to){
    const t=this.ctx.currentTime,pitch=level=>580+1270*level
    if(this.waterSound)this.endPour()
    const voice=this.waterSound=this.rustle(this.bus,pitch(from),t)
    const end=t+Math.max(0,to-from)*1.64+.03
    voice.filter.frequency.setValueAtTime(pitch(from),t)
    voice.filter.frequency.linearRampToValueAtTime(pitch(to),end)
    voice.g.setTargetAtTime(.052,t,.038);voice.g.setTargetAtTime(0,end,.036)
    voice.source.stop(end+.25)
    voice.source.addEventListener('ended',()=>{if(this.waterSound===voice)this.waterSound=null})
  }
  endPour(){
    const v=this.waterSound
    if(!v)return
    this.waterSound=null
    const t=this.ctx.currentTime
    v.g.cancelScheduledValues(t);v.g.setTargetAtTime(0,t,.012);v.source.stop(t+.07)
  }
  volume(v){
    const gain=this.master.gain,level=v*.82/this.headroom,t=this.ctx.currentTime
    // An export opens at full level, so a strike at zero keeps its attack.
    // Live changes glide.
    if(this.ctx.startRendering)gain.setValueAtTime(level,t)
    else gain.setTargetAtTime(level,t,.018)
  }
}

// The page and the audio device keep separate clocks. Compare them on every
// frame to know which moment of the music is being heard at a moment of the
// page, and the other way round.
class AudioClock{
  constructor(ctx){
    this.ctx=ctx;this.marks=[];this.offset=null
    // The compressor looks ahead by this much. See checks/audio.html.
    this.delay=.006
  }
  reset(){this.marks.length=0;this.offset=null}
  sample(t=performance.now()){
    const c=this.ctx
    if(c.state!=='running'){this.reset();return}
    const behind=c.currentTime-t/1000
    let offset=behind-(c.outputLatency||c.baseLatency||0)
    // The timestamp already counts the way to the loudspeaker. Some devices
    // return zeros or another time base, then trust the latency instead.
    const {contextTime,performanceTime}=c.getOutputTimestamp?.()??{}
    if(contextTime>0&&performanceTime>0){
      const measured=contextTime-performanceTime/1000
      if(behind-measured>-.02&&behind-measured<1)offset=measured
    }
    if(this.offset!=null&&Math.abs(offset-this.offset)>.05)this.reset()
    this.marks.push(offset)
    if(this.marks.length>16)this.marks.shift()
    this.offset=[...this.marks].sort((a,b)=>a-b)[this.marks.length>>1]
  }
  audioAt(t){
    if(this.ctx.state!=='running')return this.ctx.currentTime
    if(this.offset==null)this.sample()
    return t/1000+this.offset-this.delay
  }
  perfAt(at){
    if(this.offset==null)this.sample()
    return 1000*(at+this.delay-(this.offset??0))
  }
}

// Builds the voices of one bowl and keeps them in step with its state.
class Bronze {
  constructor(room,f,id=0,shape={}){
    this.c=room.ctx;this.room=room
    this.state=new BowlState(id,f,shape,room.ctx.sampleRate)
  }
  get f(){return this.state.f}
  material(amount,tool,t=this.c.currentTime){
    const s=this.state
    if(amount===s.amount&&tool===s.tool)return
    s.amount=amount;s.tool=tool
    for(const voice of [...s.strikes,s.song]){
      if(!voice||voice.fade<=t||voice.end<=t)continue
      for(const p of voice.parts){
        if(p.j)p.osc.frequency.setTargetAtTime(p.base*tuned(s,p.j),t,.12)
      }
    }
  }
  build(voice){
    const c=this.c,{id,count}=this.state,t=voice.at
    const gate=voice.gate=c.createGain(),out=voice.out=c.createStereoPanner()
    out.pan.value=count>1?(id/(count-1)-.5)*.46:0
    out.connect(gate).connect(this.room.bus)
    // The body stays in place. Only the knock or the higher singing
    // modes follow the contact around the bowl.
    const pad=voice.pad=count?c.createStereoPanner():null
    if(pad){
      pad.pan.value=out.pan.value
      pad.connect(gate)
    }
    for(const p of voice.parts){
      const osc=p.osc=c.createOscillator(),gain=c.createGain()
      if(p.phase){
        // Share the two single-harmonic waves across all bowls.
        const waves=this.room.waves??={}
        waves[p.phase]??=c.createPeriodicWave(Float32Array.of(0,Math.sign(p.phase)),new Float32Array(2),{disableNormalization:true})
        osc.setPeriodicWave(waves[p.phase])
      }
      osc.frequency.value=p.hz
      gain.gain.value=0
      osc.connect(gain).connect(voice.song&&p.j&&pad?pad:out);osc.start(this.state.model===2?Math.max(0,t-2*hair):t)
      p.g=gain.gain
    }
    voice.parts[0].osc.onended=()=>this.dismantle(voice)
    return voice
  }
  dismantle(voice){
    voice.pad?.disconnect();voice.out.disconnect();voice.gate.disconnect()
  }
  position(voice,angle,t){
    if(!voice.pad||angle==null)return
    const pan=voice.out.pan.value+Math.cos(angle)*(this.state.count>1?.12:.24)
    voice.pad.pan.setTargetAtTime(pan,t,voice.song ? .045 : .001)
  }
  hit(r,strength=1,angle,at=this.room.soon,group){
    const s=this.state
    s.forget(this.room.live?Math.min(at,this.c.currentTime-1):at)
    const ringing=s.heard(at).filter(v=>!v.song&&!v.passive)
    if(ringing.length>=12)this.fade(ringing[0],at)
    const voice=s.add(planHit(s,at,{r,force:strength,angle})),t=voice.at
    this.build(voice)
    if(s.count&&s.model===2){
      this.position(voice,angle,t)
      // A short yielding thud, then a brief covering grain drawn from
      // balanced noise slices so strikes keep their knock without random hiss.
      const tool=s.tool,span=voice.parts[0].attack
      const grains=[.72,.07,.395,.5025,.9275,.28,.0025,.2075]
      voice.taps=[]
      for(const skin of [false,true]){
        const center=skin?[1800,3100,1020][tool]:[537,1010,329][tool]
        const start=s.snap(t+(skin?.29*span:0)),rise=s.snap(span*(skin?.42:.23))
        const tau=span*(skin?.45:.62)
        const offset=grains[(voice.index+(skin?4:0))&7]
        const tap=this.room.rustle(voice.pad,center*(.74+.37*strength+.08*r),start,skin?2.8:2.3,offset)
        const amp=skin?[.022,.036,.007][tool]:[.097,.158,.054][tool]
        tap.g.setValueAtTime(0,start)
        tap.g.linearRampToValueAtTime(amp*strength*(skin?.37+.79*r:1),start+rise)
        tap.g.setTargetAtTime(0,start+rise,tau)
        tap.source.stop(start+rise+tau*7)
        voice.taps.push(tap.source)
      }
    }else if(s.count){
      this.position(voice,angle,t)
      const knock=this.room.rustle(voice.pad,[870,1730,510][s.tool],t)
      const end=t+[.034,.024,.042][s.tool]
      knock.g.setValueAtTime(0,t)
      knock.g.linearRampToValueAtTime(strength*[.076,.15,.036][s.tool],t+.001)
      knock.g.setTargetAtTime(0,t+.001,(end-t)/6)
      knock.source.stop(end)
    }
    this.ring(voice)
    if(group&&s.model===2)for(const other of group){
      if(other===this)continue
      const state=other.state,v=sympathy(state,voice)
      if(!v)continue
      state.forget(this.room.live?Math.min(t,this.c.currentTime-1):t)
      const old=state.heard(t).filter(q=>q.passive)
      if(old.length>=4)other.fade(old[0],t)
      other.ring(other.build(state.add(v)))
      ;(voice.responses??=[]).push([other,v])
    }
    return voice
  }
  ring(voice){
    const s=this.state,t=voice.at
    for(const p of voice.parts){
      p.g.setValueAtTime(0,t)
      p.g.linearRampToValueAtTime(p.peak,t+p.attack)
      p.g.setTargetAtTime(0,t+p.attack,p.tau)
      p.osc.stop(t+p.life)
    }
    // Someone may be holding a palm on the bowl.
    if(s.palm&&s.palm.at<=t&&t<s.palm.until)this.bend(s.muffle(voice))
    return voice
  }
  rub(force,speed,angle,at=this.room.soon){
    const s=this.state
    s.forget(this.room.live?Math.min(at,this.c.currentTime-1):at)
    if(at<s.song?.at)this.cancel(s.song)
    const song=s.song??this.build(s.add(planSong(s,at)))
    const plan=planRub(s,song,at,{force,speed,angle}),t=plan.at
    this.position(song,angle,t)
    s.rub(plan)
    for(const [i,p] of song.parts.entries()){
      this.hold(song,p,t)
      // At time zero cancellation can also remove the initial gain in
      // Firefox. Start every partial from silence, including on export.
      if(t===song.at)p.g.setValueAtTime(0,t)
      p.g.setTargetAtTime(plan.targets[i],t,plan.builds?.[i]??timing.build)
      p.g.setTargetAtTime(0,plan.until,p.natural*plan.damping)
    }
    return plan
  }
  // A palm on the metal and off it again.
  press(force,t=this.c.currentTime){
    if(this.state.song?.at>t)this.cancel(this.state.song,t)
    this.bend(this.state.press(t,force))
  }
  release(t=this.c.currentTime){this.bend(this.state.release(t))}
  bend(changes){
    for(const {voice,p,at,tau} of changes){
      this.hold(voice,p,at)
      p.g.setTargetAtTime(0,at,tau)
    }
  }
  // Clear the plans of a partial from this moment. A tape clears them
  // before anything sounds. Live, the current level has to be held as well.
  // Without cancelAndHoldAtTime (Firefox) it comes from the model.
  hold(voice,p,t){
    if(!this.room.live)p.g.cancelScheduledValues(t)
    else if(p.g.cancelAndHoldAtTime)p.g.cancelAndHoldAtTime(t)
    else{
      p.g.cancelScheduledValues(t)
      p.g.setValueAtTime(envelope(voice,p,t),t)
    }
  }
  // Take back the singing planned after this moment without a click.
  cut(t=this.c.currentTime){
    const s=this.state,song=s.song
    if(song?.at>t){this.cancel(song,t);return}
    if(!(song?.touches.at(-1).at>t))return
    s.cut(t)
    const {until,damping,targets,builds}=song.touches.at(-1)
    song.pad?.pan.cancelScheduledValues(t)
    for(const [i,p] of song.parts.entries()){
      this.hold(song,p,t)
      if(t<until)p.g.setTargetAtTime(targets[i],t,builds?.[i]??timing.build)
      p.g.setTargetAtTime(0,Math.max(t,until),p.natural*damping)
    }
  }
  // A planned strike disappears without a sound, a started one fades.
  cancel(voice,t=this.c.currentTime){
    if(voice.at<=t){this.fade(voice,t);return}
    for(const [other,v] of voice.responses??[])if(other.state.voices.includes(v))other.cancel(v,t)
    this.state.cancel(voice)
    for(const p of voice.parts)p.osc.stop(t)
    for(const tap of voice.taps??[])tap.stop(t)
    this.dismantle(voice)
  }
  fade(voice,t=this.c.currentTime){
    this.state.fade(voice,t)
    voice.gate.gain.setTargetAtTime(0,t,timing.fade)
    for(const p of voice.parts)p.osc.stop(t+timing.cut)
  }
  retune(hz,t){
    if(this.state.song)this.fade(this.state.song,t)
    this.state.f=hz
  }
  stop(t=this.c.currentTime){
    for(const v of this.state.voices)if(v.at>t)this.cancel(v,t)
    for(const v of this.state.heard(t))if(!v.song)this.fade(v,t)
    this.rest(t)
  }
  // Release the singing bank. Strikes stop by themselves.
  rest(t){
    if(this.state.song)this.fade(this.state.song,t)
  }
}
// One line of a tape on the audio clock, for an export and for the live
// bowls: [ms, bowl, strike/rub/damp/palm, Hz, radius/pressure, level/speed/
// seconds, (angle, water, mallet, scene)]. Without Hz the bowl keeps its note.
function perform(hall,voices,[,i,kind,f,a,b,angle,amount,tool,place],at){
  if(amount!==undefined){
    hall.space(place,at)
    for(const voice of voices)voice.material(amount,tool,at)
  }
  const v=voices[i]
  if(f&&v.f!==f)v.retune(f,at)
  if(kind===0)return v.hit(a,b,angle,at,voices)
  if(kind===1)return v.rub(a,b,angle,at)
  if(kind===3){
    v.press(a,at);v.release(at+b)
    return
  }
  v.stop(at)
  v.state.index=0
}
