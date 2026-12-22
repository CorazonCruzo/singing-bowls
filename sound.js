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
class Room {
  constructor(context){
    this.ctx=context
    const c=context, bus=this.bus=c.createGain()
    const comp=c.createDynamicsCompressor()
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
  space(place){
    if(place===this.place)return
    this.place=place
    this.wet.gain.setTargetAtTime([.049,.079,.009][place]??0,this.time??this.ctx.currentTime,.04)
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

// Every strike has a separate envelope and phase, including on the same note.
// The continuous voice has its own bank so a strike never resets the singing.
class Bronze {
  constructor(room,f,id=0,shape={}){
    this.id=id;this.shape=shape
    this.c=room.ctx;this.room=room;this.f=f
    this.amount=shape.amount??0;this.tool=shape.tool??0;this.count=shape.count??0
    this.strikes=new Set();this.sustain=null;this.index=0
  }
  get now(){return this.room.time??this.c.currentTime}
  // How long a strike rings, in seconds. The fundamental outlives the rest.
  static ring(id,f){
    return .05+colors[id][1][0]*Math.sqrt(Math.min(1,Math.pow(220/f,.37)))*6.5
  }
  // Seconds until the last of the current voices falls silent.
  get tail(){
    let end=this.sustain?.until??0
    for(const v of this.strikes)end=Math.max(end,v.until)
    return Math.max(0,end-this.now)
  }
  material(amount,tool){
    if(amount===this.amount&&tool===this.tool)return
    this.amount=amount;this.tool=tool
    for(const voice of [...this.strikes,this.sustain]){
      if(!voice)continue
      for(const p of voice.parts){
        if(p.ratio!==1)p.osc.frequency.setTargetAtTime(p.base*(1+.018*amount),this.now,.12)
      }
    }
  }
  tone(p){
    return p.ratio===1?1:[.94,1.53,.42][this.tool]*(1-.31*this.amount)
  }
  // Estimate the fundamental still ringing at the instant of contact.
  // If the next impulse would nearly cancel it, start that pair in
  // quadrature. Never change the phase or envelope of an earlier hit.
  strikePhase(t){
    let x=0,y=0
    for(const v of this.strikes){
      if(v.f!==this.f)continue
      const dt=t-v.start
      for(const p of v.parts){
        if(p.ratio!==1)break
        const a=2*Math.PI*p.base*dt+v.phase
        const level=p.peak*Math.exp(-dt/v.decay)
        x+=level*Math.cos(a)
        y+=level*Math.sin(a)
      }
    }
    if(x>=-.35*Math.hypot(x,y))return 0
    return y<0?-Math.PI/2:Math.PI/2
  }
  bank(singing,t){
    const c=this.c,gate=c.createGain(),out=c.createStereoPanner()
    out.pan.value=this.count>1?(this.id/(this.count-1)-.5)*.46:0
    out.connect(gate).connect(this.room.bus)
    // The body stays in place. Only the knock or the higher singing
    // modes follow the contact around the bowl.
    const pad=this.count?c.createStereoPanner():null
    if(pad){
      pad.pan.value=out.pan.value
      pad.connect(gate)
    }
    const phase=singing||!this.count?0:this.strikePhase(t)
    const parts=[],f=this.f
    const drift=singing?0:.0012*Math.sin(this.index++*2.4)
    const response=Math.min(1,Math.pow(220/f,.37))
    const row=spectra[this.id], [amps,decay]=colors[this.id]
    const {rich=1,pulse=1}=this.shape
    for(const [j,[lo,hi]] of row.entries()){
      const ratio=(lo+hi)/(row[0][0]+row[0][1])
      const amp=amps[j]*(j?rich:1),tau=decay[j],bow=[1,.34,.11,.035,.014][j]
      const split=Math.min(.8+j*.8,(hi-lo)*2*f/(row[0][0]+row[0][1]))*.72*pulse
      const base=f*ratio*(1+(j||!this.count ? drift : 0))
      // Keep even the highest notes soft and avoid folding modes past Nyquist.
      if(base>Math.min(8500,c.sampleRate*.46))continue
      for(const side of pulse?[-1,1]:[0]){
        const osc=c.createOscillator(),gain=c.createGain()
        if(!j&&phase){
          // Share the two single-harmonic waves across all bowls.
          const waves=this.room.waves??={}
          waves[phase]??=c.createPeriodicWave(Float32Array.of(0,Math.sign(phase)),new Float32Array(2),{disableNormalization:true})
          osc.setPeriodicWave(waves[phase])
        }
        const pitch=base+side*split*.5
        osc.frequency.value=pitch*(j?1+.018*this.amount:1)
        gain.gain.value=0
        osc.connect(gain).connect(singing&&j&&pad?pad:out);osc.start(t)
        const weight=ratio===1?response:response/(1+(base/2700)**2)
        parts.push({osc,base:pitch,g:gain.gain,level:amp*weight*(side===1?.39:side===0?1.07:1),tau:tau*Math.sqrt(response),bow,ratio,j})
      }
    }
    const voice={parts,gate,out,pad,f,start:t,phase,until:Infinity}
    parts[0].osc.onended=()=>{
      this.strikes.delete(voice)
      pad?.disconnect();out.disconnect();gate.disconnect()
    }
    return voice
  }
  position(voice,angle,t){
    if(!voice.pad||angle==null)return
    const pan=voice.out.pan.value+Math.cos(angle)*(this.count>1?.12:.24)
    voice.pad.pan.setTargetAtTime(pan,t,voice===this.sustain ? .045 : .001)
  }
  hit(r,strength=1,angle){
    const t=this.now
    for(const v of this.strikes)if(v.until<=t)this.strikes.delete(v)
    if(this.strikes.size>=12)this.fade(this.strikes.values().next().value)
    const voice=this.bank(false,t)
    if(this.count){
      this.position(voice,angle,t)
      const knock=this.room.rustle(voice.pad,[870,1730,510][this.tool],t)
      const end=t+[.034,.024,.042][this.tool]
      knock.g.setValueAtTime(0,t)
      knock.g.linearRampToValueAtTime(strength*[.076,.15,.036][this.tool],t+.001)
      knock.g.setTargetAtTime(0,t+.001,(end-t)/6)
      knock.source.stop(end)
    }
    voice.decay=voice.parts[0].tau*(1-.23*this.amount)
    voice.until=t+Bronze.ring(this.id,this.f)
    this.strikes.add(voice)
    for(const p of voice.parts){
      const brightness=this.count&&p.j ? .46+.74*strength : 1
      p.peak=strength*p.level*brightness*(this.count?this.tone(p):1)*(p.ratio===1?.81+.17*r:.18+.82*r*r)
      p.g.setValueAtTime(0,t)
      p.g.linearRampToValueAtTime(p.peak,t+.009)
      p.g.setTargetAtTime(0,t+.009,p.tau*(1-.23*this.amount))
      p.osc.stop(t+.05+p.tau*6.5)
    }
  }
  rub(v,speed,angle){
    const t=this.now
    this.sustain??=this.bank(true,t)
    this.position(this.sustain,angle,t)
    this.sustain.until=t+.115+Bronze.ring(this.id,this.f)
    for(const p of this.sustain.parts){
      // Excite resonances alone. The moving point of contact changes
      // the mix of partials smoothly, without a broadband friction loop.
      const color=p.j&&angle!=null?1+.18*Math.cos((p.j+2)*angle):1
      const target=p.level*v*p.bow*color*(this.count?this.tone(p):1)*(p.ratio===1?1.19:.55+speed*.85)
      p.g.cancelScheduledValues(t)
      // At time zero cancellation can also remove the initial gain in
      // Firefox. Start every partial from silence, including on export.
      if(t===this.sustain.start)p.g.setValueAtTime(0,t)
      p.g.setTargetAtTime(target,t,.16)
      p.g.setTargetAtTime(0,t+.115,p.tau*(1-.23*this.amount))
    }
  }
  fade(voice){
    this.strikes.delete(voice)
    const t=this.now
    voice.gate.gain.setTargetAtTime(0,t,.028)
    for(const p of voice.parts)p.osc.stop(t+.2)
  }
  retune(hz){
    if(this.sustain)this.fade(this.sustain)
    this.sustain=null
    this.f=hz
  }
  stop(){
    for(const voice of this.strikes)this.fade(voice)
    this.rest()
  }
  // Release the singing bank. Strikes stop by themselves.
  rest(){
    if(this.sustain)this.fade(this.sustain)
    this.sustain=null
  }
}
