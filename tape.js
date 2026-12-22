// A tape contains musical gestures, never microphone input.
// [ms, bowl, strike/rub/damp/palm, Hz, radius/pressure, level/speed/seconds,
// (angle, water, mallet, scene)]. `model` names the voice. Without it this is
// an old tape for the first voice, which knows no palm.
const voiceOf=tape=>tape.model??1
// Why a tape cannot be played, in words for the player.
function tapeProblem(t){
  if(t&&t.model!==undefined&&![1,2].includes(t.model))
    return 'Запись сделана в более новой версии. Обновите «Поющие чаши», чтобы её услышать'
  return validEvents(t)?'':'Запись повреждена'
}
const validTape=t=>!tapeProblem(t)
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
function scheduleTape(ctx,tape,gain,lead=0){
  const model=voiceOf(tape),hall=new Room(ctx,model)
  hall.volume(gain)
  const shape={...tape.shape,count:tape.events[0].length===10?tape.notes.length:0,model}
  const voices=tape.notes.map((f,i)=>new Bronze(hall,f,i,shape))
  for(const line of tape.events)perform(hall,voices,line,lead+line[0]/1000)
  for(const v of voices)v.stop(lead+tape.ms/1000-.28)
}
// After a context starts, its compressor holds the sound down for about a
// fifth of a second. Let that pass in silence, then move the music back to
// zero in place: half an hour of sound is too large for a second copy.
async function renderTape(tape){
  const problem=tapeProblem(tape)
  if(problem)throw Error(problem)
  const rate=32000,lead=.25,length=Math.ceil(tape.ms*rate/1000)
  const ctx=new OfflineAudioContext(2,length+lead*rate,rate)
  scheduleTape(ctx,tape,.72,lead)
  const audio=await ctx.startRendering()
  for(const ch of [0,1])audio.getChannelData(ch).copyWithin(0,lead*rate).fill(0,length)
  return audio
}
function wavFile(audio){
  const size=audio.length*4,data=new DataView(new ArrayBuffer(44+size))
  const ascii=(offset,s)=>[...s].forEach((c,j)=>data.setUint8(offset+j,c.charCodeAt(0)))
  const u32=(offset,n)=>data.setUint32(offset,n,true)
  ascii(0,'RIFF');u32(4,36+size);ascii(8,'WAVEfmt ');u32(16,16);u32(20,0x20001)
  u32(24,audio.sampleRate);u32(28,audio.sampleRate*4);u32(32,0x100004);ascii(36,'data');u32(40,size)
  for(let ch=0;ch<2;ch++){
    const samples=audio.getChannelData(ch)
    for(let i=0;i<samples.length;i++)data.setInt16(44+i*4+ch*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true)
  }
  return new Blob([data.buffer],{type:'audio/wav'})
}
function download(blob,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function postcard(tape){
  const problem=tapeProblem(tape)
  if(problem)throw Error(problem)
  const title=String(tape.name).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const data=JSON.stringify(tape).replaceAll('<','\\u003c')
  const js='const '+Object.entries({spectra,colors,richer,waterShift,mallets,palming,usualAngle,timing,hush60,wettest,airs}).map(([name,v])=>name+'='+JSON.stringify(v)).join()+';\n'+
    [doublet,ladderOf,richPartials,partials,ringTime,strikeOf,planHit,planBlow,planSong,planRub,planStroke,
      current,envelope,damping,BowlState,airOf,Room,Bronze,perform,tapeProblem,validEvents,scheduleTape,renderTape].join('\n')+
    '\nconst '+Object.entries({tuned,colorOf,dampingOf,axisOf,palmRate,quarter,voiceOf}).map(([name,f])=>name+'='+f).join()
  return new Blob([`<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{background:radial-gradient(ellipse at 50% 30%,#274565,#081326 75%);color:#ffdfaa;min-height:100vh;margin:0;display:grid;place-content:center;text-align:center;font:17px Georgia}h1{font-weight:400;overflow-wrap:anywhere;max-width:85vw}button{width:160px;height:160px;margin:2rem auto;border-radius:50%;background:radial-gradient(#69401c,#d49946 62%,#72451c 66%,#ffe28c 69%,transparent 70%);box-shadow:0 0 0 12px #ffde9a15,0 0 0 13px #ffde9a77;border:0;color:white;font:18px Georgia;cursor:pointer}input{margin:auto;accent-color:#ffdfaa}</style>
Поющие чаши<h1>${title}</h1><button id="btn">Слушать</button><input type="range" aria-label="Громкость" min="0" max="100" value="60">
<script>${js}
const btn=document.querySelector('button'),slider=document.querySelector('input')
let ctx,buff,src,gain
btn.onclick=async()=>{
  if(src){src.stop();return}
  btn.disabled=true;btn.textContent='Готовлю…'
  try{
    ctx??=new AudioContext();await ctx.resume()
    buff??=await renderTape(${data})
    gain=ctx.createGain();gain.gain.value=+slider.value/100
    slider.oninput=()=>gain.gain.setTargetAtTime(+slider.value/100,ctx.currentTime,.02)
    src=ctx.createBufferSource();src.buffer=buff;src.connect(gain).connect(ctx.destination)
    src.onended=()=>{gain.disconnect();src=null;btn.textContent='Ещё раз'}
    src.start();btn.textContent='Тишина'
  }catch{btn.textContent='Повторить'}
  btn.disabled=false
}
<\/script></html>`],{type:'text/html;charset=utf-8'})
}
