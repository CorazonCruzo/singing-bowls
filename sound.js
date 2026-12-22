// Audio nodes for the voices planned in modes.js.
class Room {
  constructor(context){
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
    // Short, unequal early reflections leave space for the long decay.
    this.wet=c.createGain();this.wet.gain.value=0
    bus.connect(this.wet)
    for(const [seconds,pan] of [[.027,-.59],[.043,.59],[.081,-.25]]){
      const delay=c.createDelay(),ear=c.createStereoPanner()
      ear.pan.value=pan;delay.delayTime.value=seconds
      this.wet.connect(delay).connect(ear).connect(comp)
    }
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
  // The earliest moment that still leaves the whole attack in the future.
  get soon(){return this.ctx.currentTime+(this.live?.006:0)}
  space(place,at=this.ctx.currentTime){
    if(place===this.place)return
    this.place=place
    // A stopped tape may have planned another place for later.
    if(this.live)this.wet.gain.cancelScheduledValues(at)
    this.wet.gain.setTargetAtTime([.049,.079,.009][place]??0,at,.04)
  }
  rustle(output,frequency,t){
    const c=this.ctx,source=c.createBufferSource(),filter=c.createBiquadFilter(),v=c.createGain()
    source.buffer=this.noise;source.loop=true
    filter.type='bandpass';filter.Q.value=1.75;filter.frequency.value=frequency
    v.gain.value=0;source.connect(filter).connect(v).connect(output)
    source.start(t,t%1)
    source.onended=()=>{source.disconnect();filter.disconnect();v.disconnect()}
    return {source,filter,g:v.gain}
  }
  pour(amount){
    const t=this.ctx.currentTime
    if(this.waterSound)this.endPour()
    const voice=this.waterSound=this.rustle(this.bus,960,t)
    const end=t+Math.min(1.66,Math.max(0,amount)*1.65+.05)
    voice.filter.frequency.linearRampToValueAtTime(1800,end)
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
        if(p.j)p.osc.frequency.setTargetAtTime(p.base*(1+.018*amount),t,.12)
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
      osc.connect(gain).connect(voice.song&&p.j&&pad?pad:out);osc.start(t)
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
  hit(r,strength=1,angle,at=this.room.soon){
    const s=this.state
    s.forget(this.room.live?Math.min(at,this.c.currentTime-1):at)
    const ringing=s.heard(at).filter(v=>!v.song)
    if(ringing.length>=12)this.fade(ringing[0],at)
    const voice=s.add(planHit(s,at,{r,force:strength,angle})),t=voice.at
    this.build(voice)
    if(s.count){
      this.position(voice,angle,t)
      const knock=this.room.rustle(voice.pad,[870,1730,510][s.tool],t)
      const end=t+[.034,.024,.042][s.tool]
      knock.g.setValueAtTime(0,t)
      knock.g.linearRampToValueAtTime(strength*[.076,.15,.036][s.tool],t+.001)
      knock.g.setTargetAtTime(0,t+.001,(end-t)/6)
      knock.source.stop(end)
    }
    for(const p of voice.parts){
      p.g.setValueAtTime(0,t)
      p.g.linearRampToValueAtTime(p.peak,t+p.attack)
      p.g.setTargetAtTime(0,t+p.attack,p.tau)
      p.osc.stop(t+p.life)
    }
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
      this.hold(p,t)
      // At time zero cancellation can also remove the initial gain in
      // Firefox. Start every partial from silence, including on export.
      if(t===song.at)p.g.setValueAtTime(0,t)
      p.g.setTargetAtTime(plan.targets[i],t,timing.build)
      p.g.setTargetAtTime(0,plan.until,p.natural*plan.damping)
    }
    return plan
  }
  // Clear the plans of a singing partial from this moment. A tape clears them
  // before anything sounds. Live, the current level has to be held as well.
  // Without cancelAndHoldAtTime (Firefox) it comes from the model.
  hold(p,t){
    if(!this.room.live)p.g.cancelScheduledValues(t)
    else if(p.g.cancelAndHoldAtTime)p.g.cancelAndHoldAtTime(t)
    else{
      p.g.cancelScheduledValues(t)
      p.g.setValueAtTime(envelope(this.state.song,p,t),t)
    }
  }
  // Take back the singing planned after this moment without a click.
  cut(t=this.c.currentTime){
    const s=this.state,song=s.song
    if(song?.at>t){this.cancel(song,t);return}
    if(!(song?.touches.at(-1).at>t))return
    s.cut(t)
    const {until,damping,targets}=song.touches.at(-1)
    song.pad?.pan.cancelScheduledValues(t)
    for(const [i,p] of song.parts.entries()){
      this.hold(p,t)
      if(t<until)p.g.setTargetAtTime(targets[i],t,timing.build)
      p.g.setTargetAtTime(0,Math.max(t,until),p.natural*damping)
    }
  }
  // A planned strike disappears without a sound, a started one fades.
  cancel(voice,t=this.c.currentTime){
    if(voice.at<=t){this.fade(voice,t);return}
    this.state.cancel(voice)
    for(const p of voice.parts)p.osc.stop(t)
    this.dismantle(voice)
  }
  fade(voice,t=this.c.currentTime){
    this.state.release(voice,t)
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
// bowls: [ms, bowl, strike/rub/damp, Hz, radius/pressure, level/speed,
// (angle, water, mallet, scene)]. Without Hz the bowl keeps its note.
function perform(hall,voices,[,i,kind,f,a,b,angle,amount,tool,place],at){
  if(amount!==undefined){
    hall.space(place,at)
    for(const voice of voices)voice.material(amount,tool,at)
  }
  const v=voices[i]
  if(f&&v.f!==f)v.retune(f,at)
  if(kind===0)return v.hit(a,b,angle,at)
  if(kind===1)return v.rub(a,b,angle,at)
  v.stop(at)
  v.state.index=0
}
