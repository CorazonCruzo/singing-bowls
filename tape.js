// A tape contains musical gestures, never microphone input.
// [ms, bowl, strike/rub/damp/palm, Hz, radius/pressure, level/speed/seconds,
// (angle, water, mallet, scene)]. `model` names the voice. Without it this is
// an old tape for the first voice, which knows no palm.
const voiceOf=tape=>tape.model??1
// Why a tape cannot be played, in words for the player.
function unknownVoice(t){return t&&t.model!==undefined&&![1,2].includes(t.model)}
function tapeProblem(t){
  if(unknownVoice(t))return tr('newTape')
  return validEvents(t)?'':tr('badTape')
}
const validTape=t=>!unknownVoice(t)&&validEvents(t)
function validEvents(t){
  if(!t||!Array.isArray(t.notes)||![1,2,3].includes(t.notes.length)||
     !t.notes.every(f=>Number.isFinite(f)&&f>=60&&f<=1100)||
     ![.22,1,1.64].includes(t.shape?.rich)||![0,1,1.55].includes(t.shape?.pulse)||
     !Number.isInteger(t.ms)||t.ms<1||t.ms>1811000||
     !Array.isArray(t.events)||!t.events.length||t.events.length>36000)return false
  let prev=0,hits=0
  const rich=voiceOf(t)===2
  return t.events.every(e=>{
    if(!Array.isArray(e)||!(e.length===10||e.length===6&&!rich)||!e.every(Number.isFinite))return false
    const [ms,i,k,f,a,b,angle,water,tool,place]=e
    if(e.length===10&&(Math.abs(angle)>3.142||water<0||water>1||
      ![0,1,2].includes(tool)||![0,1,2].includes(place)))return false
    if(ms<prev||ms>t.ms||!Number.isInteger(i)||i<0||i>=t.notes.length||
       !(rich?[0,1,2,3]:[0,1,2]).includes(k)||f<60||f>1100||a<0||a>1||b<0||b>(k===3?palming.longest:1))return false
    prev=ms
    return k!==0||++hits<=2000
  })
}
// Leave room for the whole decay of every bowl still ringing at the end,
// or until the recording was stopped. The limit is that of a valid tape.
function tapeLength(events,stopped=0){
  const ends=[0,0,0]
  let end=stopped
  for(const [ms,i,kind,f,a,b] of events){
    if(kind===3){
      // The palm spends the rest of the decay faster.
      const lifted=ms+1000*b,natural=(ringTime(i,f)-.05)/6.5
      ends[i]=Math.max(lifted+200,ends[i]-1000*b*natural*palmRate(0,a))
      end=Math.max(end,lifted)
    }else{
      ends[i]=kind===2?ms+200:Math.max(ends[i],ms+(kind?115:0)+1000*ringTime(i,f))
      end=Math.max(end,ms)
    }
  }
  return Math.min(1811000,Math.ceil(Math.max(end,...ends)+300))
}
// The room and the bowls of a tape in any audio context.
function seat(ctx,tape,gain){
  const model=voiceOf(tape),hall=new Room(ctx,model)
  hall.volume(gain)
  const shape={...tape.shape,count:tape.events[0].length===10?tape.notes.length:0,model}
  return {hall,voices:tape.notes.map((f,i)=>new Bronze(hall,f,i,shape))}
}
function scheduleTape(ctx,tape,gain,lead=0){
  const {hall,voices}=seat(ctx,tape,gain)
  for(const line of tape.events)perform(hall,voices,line,lead+line[0]/1000)
  for(const v of voices)v.stop(lead+tape.ms/1000-.28)
}
// Seconds and Hz of an export. After a context starts, its compressor holds the
// sound down for about a fifth of a second, `lead` lets that pass in silence.
// A long tape is made in blocks. Each one starts `warm` earlier, enough for the
// longest echo and then for the compressor to follow, spends the first `lock`
// of it on bringing every wave to its place and shares `seam` with its
// neighbour. `block` and `warm` are whole numbers of 128 samples, the step of
// the audio engine, only then does the compressor count in the same steps.
const studioTime={rate:32000,lead:.25,warm:4,lock:.5,block:30,seam:.02}
// The whole tape in one buffer, the reference for the checks. For half an hour
// that is half a gigabyte, so an export is made in blocks.
async function renderTape(tape){
  const problem=tapeProblem(tape)
  if(problem)throw Error(problem)
  const {rate,lead}=studioTime,length=Math.ceil(tape.ms*rate/1000)
  const ctx=new OfflineAudioContext(2,length+lead*rate,rate)
  scheduleTape(ctx,tape,.72,lead)
  const audio=await ctx.startRendering()
  for(const ch of [0,1])audio.getChannelData(ch).copyWithin(0,lead*rate).fill(0,length)
  return audio
}

// A voice cannot simply begin in the middle of a tape: singing keeps its phase
// from the first touch, and a strike listens to what already sounds. So the
// tape is played on paper from the start, by the very code of sound.js. A sheet
// looks like an audio context but only writes down what its nodes are asked to
// do. Any stretch of it can then be built from real nodes, with every voice at
// its place in the wave and in the envelope.

// Turns of a wave in a second. Chromium goes through its table of 4096 samples
// in steps of single precision. The error is tiny, but without it a minute of
// singing would be .001 of a turn away from the same minute in one piece.
const turning=f=>Math.fround(Math.fround(f)*Math.fround(4096/studioTime.rate))*studioTime.rate/4096
// An AudioParam on paper: its value at the moment `at`, where it is heading and
// what is planned next.
class Curve{
  constructor(value){Object.assign(this,{value,at:-Infinity,to:value,tau:0,plans:[]})}
  plan(step){
    let i=this.plans.length
    while(i&&this.plans[i-1].at>step.at)i--
    this.plans.splice(i,0,step)
  }
  setValueAtTime(to,at){this.plan({at,to})}
  linearRampToValueAtTime(to,at){this.plan({at,to,ramp:true})}
  setTargetAtTime(to,at,tau){this.plan({at,to,tau})}
  cancelScheduledValues(at){this.plans=this.plans.filter(p=>p.at<at)}
  // Move on to a later moment. Returns the turns a wave of this frequency makes
  // on the way, sample by sample.
  pass(t){
    let turns=0
    while(t>this.at){
      const [next]=this.plans,due=next?.at<=t,end=due?next.at:t,dt=end-this.at,from=this.value
      if(next?.ramp){
        this.value+=(next.to-from)*dt/(next.at-this.at)
        turns+=(from+this.value)/2*dt
      }else if(this.tau){
        const {to,tau}=this,left=(from-to)*Math.exp(-dt/tau),step=1/studioTime.rate
        this.value=to+left
        turns+=turning(to)*dt+(from-to-left)*step/(1-Math.exp(-step/tau))
      }else turns+=turning(from)*dt
      this.at=end
      if(!due)break
      this.plans.shift()
      this.to=next.to;this.tau=next.tau??0
      if(!next.tau)this.value=next.to
    }
    return turns
  }
  draw(param,local){
    param.value=this.value
    if(!this.tau&&!this.plans.length)return
    param.setValueAtTime(this.value,0)
    if(this.tau)param.setTargetAtTime(this.to,0,this.tau)
    for(const {at,to,tau,ramp} of this.plans){
      if(ramp)param.linearRampToValueAtTime(to,local(at))
      else if(tau)param.setTargetAtTime(to,local(at),tau)
      else param.setValueAtTime(to,local(at))
    }
  }
}
class Sheet{
  constructor(at){
    Object.assign(this,{sampleRate:studioTime.rate,currentTime:at,startRendering:true,destination:{},sources:new Set()})
    const kinds={Gain:['gain'],DynamicsCompressor:['threshold','knee','ratio','attack','release'],WaveShaper:[],Convolver:[],
      Delay:['delayTime'],StereoPanner:['pan'],BiquadFilter:['frequency','Q'],BufferSource:[],Oscillator:['frequency']}
    for(const [kind,params] of Object.entries(kinds))this['create'+kind]=()=>this.node(kind,params)
  }
  node(kind,params){
    const node={kind,links:[],turns:0,until:Infinity,
      connect(to){node.links.push(to);return to},
      disconnect(){node.links=[]},
      start:(at,from)=>{
        Object.assign(node,{at,from})
        if(node.frequency)node.frequency.at=at
        this.sources.add(node)
      },
      stop(at){node.until=at},
      setPeriodicWave(wave){node.wave=wave}}
    for(const name of params)node[name]=new Curve(name==='gain'?1:0)
    return node
  }
  createBuffer(numberOfChannels,length,sampleRate){return new AudioBuffer({numberOfChannels,length,sampleRate})}
  createPeriodicWave(...wave){return wave}
  // Let go of everything that is silent from this moment on.
  forget(t){
    for(const source of this.sources)if(source.until<=Math.max(t,source.at)){
      this.sources.delete(source);source.onended?.()
    }
  }
  // Real sound of `length` samples from the moment `from`.
  async render(from,length){
    this.forget(from)
    const {rate,lock}=studioTime,ctx=new OfflineAudioContext(2,length,rate),made=new Map([[this.destination,ctx.destination]])
    const local=(t,shift=hair)=>Math.max(0,t-from+shift)
    const build=node=>{
      if(made.has(node))return made.get(node)
      const real=ctx['create'+node.kind]()
      made.set(node,real)
      for(const key of ['type','loop','normalize','curve','buffer'])if(key in node)real[key]=node[key]
      for(const [name,curve] of Object.entries(node))if(curve instanceof Curve){curve.pass(from);curve.draw(real[name],local)}
      if(node.wave)real.setPeriodicWave(ctx.createPeriodicWave(...node.wave,{disableNormalization:true}))
      for(const next of node.links)real.connect(build(next))
      return real
    }
    for(const source of this.sources){
      const {kind,at,until,frequency}=source
      if(at<from){
        // A knock is over before anything of this stretch is kept.
        if(kind!=='Oscillator')continue
        source.turns=(source.turns+frequency.pass(from))%1
      }
      const real=build(source)
      if(at<from&&source.turns){
        // Catch up with the wave, before anything of this stretch is kept.
        const push=ctx.createConstantSource()
        push.offset.value=(source.turns-Math.round(source.turns))/lock
        push.connect(real.frequency);push.start(0);push.stop(lock)
      }
      if(source.from===undefined)real.start(local(at,-hair))
      else real.start(local(at,-hair),source.from)
      if(until<Infinity)real.stop(local(until))
    }
    return ctx.startRendering()
  }
}
// A tape that is played on paper up to a moment, in seconds from its start.
class Rehearsal{
  constructor(tape){
    this.tape=tape;this.next=0
    this.sheet=new Sheet(-studioTime.warm)
    Object.assign(this,seat(this.sheet,tape,.72))
  }
  play(until){
    const {tape:{events,ms},sheet,hall,voices}=this,{lead}=studioTime,ending=ms/1000-.28
    if(this.next>events.length)return
    // The end damps also what the last lines have begun.
    if(until>=ending)until=Infinity
    for(;events[this.next]?.[0]/1000<=until;this.next++)perform(hall,voices,events[this.next],lead+events[this.next][0]/1000)
    if(until===Infinity){
      for(const v of voices)v.stop(lead+ending)
      this.next++
    }
  }
}
// The music piece by piece: {at,count,sound:[left,right]} in samples. `sound`
// goes on for a moment after `count`, for a player that has to interpolate.
async function*renderBlocks(tape){
  const problem=tapeProblem(tape)
  if(problem)throw Error(problem)
  const {rate,lead,warm,block,seam}=studioTime,size=block*rate,blend=seam*rate,before=(warm+lead)*rate
  const total=Math.ceil(tape.ms*rate/1000),rehearsal=new Rehearsal(tape)
  let tail
  for(let at=0;at<total;at+=size){
    const count=Math.min(size,total-at),length=Math.min(size+blend,total-at)
    rehearsal.play((at+length)/rate)
    const audio=await rehearsal.sheet.render(at/rate-warm,before+length)
    const sound=[0,1].map(ch=>audio.getChannelData(ch).subarray(before))
    // Both neighbours agree here. In Firefox a wave drifts a little in half a
    // minute, the seam hides that.
    tail?.forEach((last,ch)=>last.forEach((v,i)=>{sound[ch][i]=v+(sound[ch][i]-v)*i/last.length}))
    tail=sound.map(ear=>ear.slice(count))
    yield {at,count,sound}
  }
}
function wavHead(length,rate){
  const size=length*4,data=new DataView(new ArrayBuffer(44))
  const ascii=(offset,s)=>[...s].forEach((c,j)=>data.setUint8(offset+j,c.charCodeAt(0)))
  const u32=(offset,n)=>data.setUint32(offset,n,true)
  ascii(0,'RIFF');u32(4,36+size);ascii(8,'WAVEfmt ');u32(16,16);u32(20,0x20001)
  u32(24,rate);u32(28,rate*4);u32(32,0x100004);ascii(36,'data');u32(40,size)
  return data.buffer
}
// Left and right in turn. A loud sample is clamped, it must not wrap around.
function pcm([left,right],count=left.length){
  const data=new Int16Array(2*count)
  for(const [ch,samples] of [left,right].entries())for(let i=0;i<count;i++)
    data[2*i+ch]=Math.round(Math.max(-1,Math.min(1,samples[i]))*32767)
  return data
}
// Every block becomes a small blob at once. The browser keeps blobs outside the
// memory of the page, so half an hour needs no more of it than half a minute.
async function wavFile(tape,tell){
  const {rate}=studioTime,total=Math.ceil(tape.ms*rate/1000),parts=[wavHead(total,rate)]
  for await(const {at,count,sound} of renderBlocks(tape)){
    parts.push(new Blob([pcm(sound,count)]))
    tell?.((at+count)/total)
  }
  return new Blob(parts,{type:'audio/wav'})
}
function download(blob,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}

// A tape in the address of a page. Its lines are written column by column, each
// number as the step from the last one of the same bowl, then compressed. The
// mark tells it from the older links, which are plain JSON and still work.
const linkMark='z1.'
const decimals=column=>[1,10,100,1e3,1e4,1e5,1e6].find(k=>column.every(v=>Math.round(v*k)/k===v))
function packTape(tape){
  const {events,...head}=tape,width=events[0].length,bytes=[]
  const scales=Array.from({length:width},(_,c)=>decimals(events.map(e=>e[c])))
  // Numbers that do not fit, or lines of different kinds, stay as they are.
  const plain=!scales.every(Boolean)||events.some(e=>e.length!==width)
  const text=new TextEncoder().encode(JSON.stringify(plain?tape:{...head,scales,count:events.length}))
  // Small numbers take one byte, the sign goes into the lowest bit.
  const write=n=>{
    for(n=n<0?-2*n-1:2*n;n>127;n=Math.floor(n/128))bytes.push(n%128+128)
    bytes.push(n)
  }
  write(text.length);bytes.push(...text)
  if(!plain)for(const [c,k] of scales.entries()){
    const last=[0,0,0]
    for(const e of events){
      const row=c<2?0:e[1],n=Math.round(e[c]*k)
      write(n-last[row]);last[row]=n
    }
  }
  return Uint8Array.from(bytes)
}
function unpackTape(bytes){
  let at=0
  const read=()=>{
    let n=0,k=1,byte
    do{
      if(at>=bytes.length)throw Error('The link is cut')
      byte=bytes[at++];n+=byte%128*k;k*=128
    }while(byte>127)
    return n%2?-(n+1)/2:n/2
  }
  const length=read(),{scales,count,...tape}=JSON.parse(new TextDecoder().decode(bytes.subarray(at,at+=length)))
  if(!scales)return tape
  if(!(count<=36000))throw Error('Too many lines')
  tape.events=Array.from({length:count},()=>[])
  for(const [c,k] of scales.entries()){
    const last=[0,0,0]
    for(const e of tape.events)e.push((last[c<2?0:e[1]]+=read())/k)
  }
  return tape
}
const throughStream=async(data,stream)=>new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer())
// What follows «#music=».
async function writeLink(tape){
  if(!globalThis.CompressionStream)return encodeURIComponent(JSON.stringify(tape))
  const bytes=await throughStream(packTape(tape),new CompressionStream('deflate-raw'))
  return linkMark+btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
}
async function readLink(text){
  const bytes=Uint8Array.from(atob(text.slice(linkMark.length).replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
  return unpackTape(await throughStream(bytes,new DecompressionStream('deflate-raw')))
}

// The bowls of a postcard from above, one picture. The bronze breathes with
// `level`. The rings on the water bend towards the four places where the rim swings
// most, `power` is that swing as BowlState.read gives it. `drift` moves the rings
// outwards. Without motion the water stays flat.
function drawBowls(g,width,height,bowls,drift){
  const cell=width/bowls.length,R=Math.min(cell,height)*.4
  g.clearRect(0,0,width,height)
  for(const [i,{level=0,power:[all=0,along=0,aside=0]=[]}] of bowls.entries()){
    const size=1/Math.max(.02,all**.5,all),e=Math.min(1,level),disc=(r,fill)=>{g.beginPath();g.arc(0,0,r,0,2*Math.PI);g.fillStyle=fill;g.fill()}
    const shade=(r0,r1,...stops)=>{
      const s=g.createRadialGradient(0,0,r0,0,0,r1)
      stops.forEach((c,k)=>s.addColorStop(k/(stops.length-1),c))
      return s
    }
    g.save();g.translate(cell*(i+.5),height/2)
    disc(1.24*R,shade(.9*R,1.24*R,`rgba(255,214,140,${.1+.4*e})`,'rgba(255,214,140,0)'))
    disc(R,shade(.8*R,R,'#5c3513','#d49946','#ffe6a4','#7a4a1e'))
    g.globalAlpha=.55*(1-e);disc(R,'#2a1608');g.globalAlpha=1
    disc(.86*R,shade(0,.86*R,'#2b5474','#12304c','#0a1a30'))
    g.lineWidth=Math.max(1,R*.011)
    for(let k=0;k<9;k++){
      const v=(k/9+drift)%1
      g.beginPath()
      for(let j=0;j<=90;j++){
        const a=j*Math.PI/45,bend=size*(along*Math.cos(4*a)+aside*Math.sin(4*a))
        const r=.84*R*v*(1+.09*bend*Math.cos(2*Math.PI*(1.4*v-6*drift)))
        g.lineTo(r*Math.cos(a),r*Math.sin(a))
      }
      g.strokeStyle=`rgba(255,234,199,${(.07+.6*e)*v*Math.min(1,8*(1-v))})`;g.stroke()
    }
    g.restore()
  }
}
// The player of a postcard. The music is made in blocks while it plays. A second
// tape on paper keeps step with what is heard and tells the picture what to do.
function playCard(tape){
  const [btn,slider,canvas,time]=['button','input','canvas','time'].map(name=>document.querySelector(name))
  const calm=matchMedia('(prefers-reduced-motion: reduce)'),g=canvas.getContext('2d'),{rate,seam,lead}=studioTime
  const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'),whole=clock(tape.ms/1000)
  // The water is heavy. It follows the sound and comes to rest after it.
  const water=tape.notes.map(()=>new Follower(4))
  let ctx,gain,frame,show=null,drift=0,last=0
  function draw(now=performance.now()){
    let bowls=tape.notes.map(()=>({}))
    if(show){
      const {base,paper}=show,t=base==null?-1:ctx.currentTime-base-(ctx.outputLatency||ctx.baseLatency||0)
      paper.play(t);paper.sheet.forget(lead+t)
      if(!calm.matches)bowls=paper.voices.map(v=>v.state.read(lead+t))
      time.textContent=clock(Math.min(Math.max(0,t),tape.ms/1000))+' / '+whole
    }
    for(const [i,{level=0,waves}] of bowls.entries())water[i].step(Math.min(.2,(now-last)/1000),[level,...waves?waves[0].power:[0,0,0]],.09)
    if(calm.matches)for(const w of water)w.jump([0,0,0,0])
    cancelAnimationFrame(frame)
    if(show||water.some(w=>w.at.some(v=>Math.abs(v)>.002)))frame=requestAnimationFrame(draw)
    // The rings run while the bowls sound and rest where they are in silence.
    const loud=Math.max(...bowls.map(b=>b.peak??0))
    drift=(drift+Math.min(100,now-last)*.00012*Math.min(1,8*loud))%1;last=now
    const size=canvas.getBoundingClientRect(),k=devicePixelRatio||1,w=Math.round(size.width*k),h=Math.round(size.height*k)
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    drawBowls(g,w,h,water.map(({at:[level,...power]})=>({level,power})),drift)
  }
  function stop(label){
    if(show){
      const {out,sources}=show
      out.gain.setTargetAtTime(0,ctx.currentTime,.02)
      for(const s of sources)s.stop(ctx.currentTime+.15)
      setTimeout(()=>out.disconnect(),300)
    }
    show=null;btn.textContent=label;time.textContent=whole;draw()
  }
  btn.onclick=async()=>{
    if(show){stop(tr('listen'));return}
    let mine
    btn.textContent=tr('preparing')
    try{
      ctx??=new AudioContext();ctx.resume()
      const out=ctx.createGain()
      out.connect(gain??=ctx.createGain()).connect(ctx.destination)
      gain.gain.value=slider.value/100
      mine=show={out,base:null,paper:new Rehearsal(tape),sources:[]}
      draw()
      let before
      for await(const {at,count,sound} of renderBlocks(tape)){
        if(show!==mine)return
        const source=ctx.createBufferSource(),fade=ctx.createGain(),length=sound[0].length
        source.buffer=ctx.createBuffer(2,length,rate)
        sound.forEach((ear,ch)=>source.buffer.copyToChannel(ear,ch))
        source.connect(fade).connect(out)
        // A device slower than the music makes a pause between two blocks.
        mine.base=Math.max(mine.base??0,ctx.currentTime+.08-at/rate)
        const start=mine.base+at/rate
        if(before){
          fade.gain.setValueAtTime(0,start);fade.gain.linearRampToValueAtTime(1,start+seam)
          before.gain.setValueAtTime(1,start);before.gain.linearRampToValueAtTime(0,start+seam)
        }
        before=fade
        source.start(start);mine.sources=[...mine.sources.slice(-1),source]
        if(at+count<tape.ms*rate/1000)source.onended=()=>fade.disconnect()
        else source.onended=()=>{if(show===mine)stop(tr('again'))}
        btn.textContent=tr('hush')
        while(show===mine&&start+count/rate-ctx.currentTime>22)await new Promise(r=>setTimeout(r,500))
      }
    }catch{if(show===mine||!mine)stop(tr('retry'))}
  }
  slider.oninput=()=>gain?.gain.setTargetAtTime(slider.value/100,ctx.currentTime,.02)
  time.textContent=whole
  window.addEventListener('resize',()=>{if(!show)draw()})
  calm.addEventListener?.('change',()=>{if(!show)draw()})
  draw()
}
function postcard(tape){
  const problem=tapeProblem(tape)
  if(problem)throw Error(problem)
  const title=String(tape.name).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const data=JSON.stringify(tape).replaceAll('<','\\u003c'),n=tape.notes.length
  const words=Object.fromEntries(['app','listen','preparing','hush','again','retry','volume','newTape','badTape']
    .map(key=>[key,tr(key)]))
  const js='const tr=key=>words[key],'+Object.entries({words,spectra,colors,richer,waterShift,mallets,palming,shapes,lag,usualAngle,timing,hush60,hair,wettest,airs,studioTime}).map(([name,v])=>name+'='+JSON.stringify(v)).join()+';\n'+
    [doublet,ladderOf,richPartials,partials,ringTime,strikeOf,planHit,planBlow,sympathy,planSong,planRub,planStroke,
      current,envelope,damping,leanAt,Follower,BowlState,airOf,Room,Bronze,perform,unknownVoice,tapeProblem,validEvents,
      seat,Curve,Sheet,Rehearsal,renderBlocks,drawBowls,playCard].join('\n').replace(/^[ \t]*\/\/[^\n]*\n/gm,'')+
    '\nconst '+Object.entries({tuned,colorOf,dampingOf,ringOf,palmRate,voiceOf,turning}).map(([name,f])=>name+'='+f).join()
  return new Blob([`<!doctype html><html lang="${lang}"><meta charset="utf-8">
<!-- Player code © 2026 Anastasia Chestnykh · https://polyformproject.org/licenses/noncommercial/1.0.0 -->
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{background:radial-gradient(ellipse at 50% 30%,#274565,#081326 75%) fixed;color:#ffdfaa;min-height:100vh;margin:0;display:grid;place-content:center;justify-items:center;text-align:center;font:17px Georgia,serif}h1{font-weight:400;overflow-wrap:anywhere;max-width:85vw;margin:.4em 0 0}canvas{display:block;width:min(${n>1?94:78}vw,${n*290}px,${n*56}vh);aspect-ratio:${n}}button{min-width:150px;min-height:48px;padding:0 26px;border-radius:24px;background:#ffde9a1c;border:1px solid #ffde9a88;color:#fff3da;font:18px Georgia,serif;cursor:pointer}button:focus-visible{outline:2px solid #ffdfaa;outline-offset:3px}input{margin:22px 0 8px;width:170px;accent-color:#ffdfaa}time{font-size:14px;font-variant-numeric:tabular-nums;color:#e8d3aecc}</style>
${words.app}<h1>${title}</h1><canvas aria-hidden="true"></canvas><button>${words.listen}</button><input type="range" aria-label="${words.volume}" min="0" max="100" value="60"><time></time>
<script>${js}
playCard(${data})
<\/script></html>`],{type:'text/html;charset=utf-8'})
}
