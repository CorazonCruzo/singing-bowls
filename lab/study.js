const say=text=>$('hint').textContent=text
const welcome='Коснись двух или трёх чаш в своём ритме. Затем дай им ответить.'
const fixed=Math.random()<.5?'a':'b'
const label=id=>id==='a'?'А':'Б'
let timers=[],phrase=[],mode='echo'
function cancel(){timers.forEach(clearTimeout);timers=[]}
function after(ms,fn){timers.push(setTimeout(fn,ms))}
function choose(id){
  mode=id
  for(const b of document.querySelectorAll('.modes button'))b.setAttribute('aria-pressed',String(b.id===id))
}
function hush(){
  cancel();phrase=[];units.forEach(u=>u.damp());choose('echo');say(welcome)
}
function play(id){
  hush();unlock();choose(id)
  const times=id===fixed?[0,2.4,4.8,7.2,9.6,12,14.4,16.8,19.2]:[0,1.2,2.6,4.2,6.2,8.6,11.5,15,19.2]
  const melody=[0,1,2,1,0,2,1,0,0]
  const levels=[.7,.51,.37,.5,.66,.36,.46,.54,.32]
  say('Сейчас звучит '+label(id)+' · 30 секунд')
  times.forEach((t,i)=>after(1000*t,()=>units[melody[i]].hit(.23,levels[i])))
  after(30000,()=>{choose('echo');say('Хочется повторить или попробовать другое звучание?')})
}
function respond(){
  const line=phrase;phrase=[];cancel()
  say('Чаши подхватывают твой ритм…')
  const last=line.at(-1).at
  let cursor=0
  for(let pass=0;pass<3;pass++){
    const stretch=[1.3,1.85,2.5][pass]
    for(const [i,step] of line.entries()){
      // The last note settles on the deepest bowl. Other intervals retain the player's order.
      const bowl=pass===2&&i===line.length-1?0:step.bowl
      after(cursor+step.at*stretch,()=>units[bowl].hit(.23,step.level*[.75,.52,.31][pass]))
    }
    cursor+=last*stretch+2700+pass*1100
  }
  after(cursor+1800,()=>say(welcome))
}
function tap(u){
  cancel();choose('echo')
  const now=performance.now(),level=[.73,.59,.46][u.i]
  if(!phrase.length)phrase.push({time:now,at:0,bowl:u.i,level})
  else{
    const prev=phrase.at(-1)
    phrase.push({time:now,at:prev.at+Math.max(160,now-prev.time),bowl:u.i,level})
    if(phrase.length>6){phrase.shift();const offset=phrase[0].at;phrase.forEach(p=>p.at-=offset)}
  }
  u.hit(.28,level)
  say('Играй дальше или сделай паузу…')
  after(2000,respond)
}
$('a').onclick=()=>play('a')
$('b').onclick=()=>play('b')
$('echo').onclick=hush
$('reveal').onclick=()=>{
  cancel();phrase=[];choose('echo')
  say(label(fixed)+' — ровные паузы. '+label(fixed==='a'?'b':'a')+' — паузы растут. Ноты и сила ударов одинаковые.')
}
document.onkeydown=e=>{
  if($('info').open||e.repeat||e.metaKey||e.ctrlKey||e.altKey)return
  if(e.code==='Space'){e.preventDefault();hush()}
  else if(units[+e.key-1])tap(units[+e.key-1])
}
document.onvisibilitychange=()=>{if(document.hidden)hush()}
values.splice(0,3,144,216,288)
units=values.map((hz,i)=>new Unit(i))
units.forEach(u=>{
  u.btn.onpointerdown=e=>{if(e.button===0)tap(u)}
  u.btn.onclick=e=>{if(e.detail===0&&!e.pointerType)tap(u)}
})
$('volume').value=38;volume()
say(welcome);layout();new ResizeObserver(layout).observe(stage)
terrace.init()
