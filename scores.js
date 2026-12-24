// Frequency ratios refer to the centres of the lowest split modes.
const chords=[
  ['Горизонт',[144,216,288],'Когда хочется выдохнуть и почувствовать больше простора.'],
  ['Тёплый свет',[144,180,216],'Для минут, когда особенно хочется тепла и уюта.'],
  ['Сумерки',[144,172.8,216],'Дать себе немного погрустить в конце дня.'],
  ['Глубина',[108,162,216],'Ощутить опору под ногами и отпустить напряжение в плечах.'],
  ['Ступени',[128,192,288],'Собраться с мыслями перед делом, которое трудно начать.'],
  ['Воздух',[180,240,360],'Перевести дух после долгого разговора или встречи.'],
  ['Блики',[192,240,320],'Немного взбодриться, когда день стал однообразным.'],
  ['Квинта',[144,216],'Переключить внимание на одно дело, когда всё отвлекает.'],
  ['Отражение',[160,320],'Остаться наедине с собой и заметить, что сейчас чувствуете.'],
  ['Прилив',[180,181],'Замедлиться и прислушаться к ритму своего дыхания.'],
]
// Keep stable ids for the local history. No. 4 is a player-led exercise.
const pieces=[
  ['Выдох',180,0,'Сбавить темп и отпустить напряжение между делами.','Мне стало спокойнее'],
  ['Перед сном',900,3,'Отложить мысли о завтрашних делах и настроиться на сон.','Стало легче отложить дела до утра'],
  ['После работы',420,2,'Переключиться с рабочих задач на свободный вечер.','Получилось переключиться'],
  ['Утро',300,1,'Мягко проснуться и собраться перед началом дня.','Чувствую себя бодрее'],
  ['Присутствие',600,0,'Вернуться к тому, что происходит прямо сейчас.','Стало легче замечать происходящее вокруг'],
  ['Созерцание',1200,4,'Отдохнуть от потока мыслей и побыть наедине с собой.','Мысли стали тише'],
  ['Свободное течение',Infinity,5,'Погрузиться в свои мысли, забыв на время о часах.','Получилось расслабиться']
]
function shapeOf(p){return {rich:[.22,1,1.64][p[1]+1],pulse:[0,1,1.55][p[2]+1]}}
const shifted=(notes,p)=>notes.map(f=>f*2**(p[0]*5/12))
// The same seed always gives the same practice, so a pause or a hidden page
// cannot change what comes next.
const dice=seed=>()=>{
  seed=seed+0x6d2b79f5|0
  let t=Math.imul(seed^seed>>>15,seed|1)
  t^=t+Math.imul(t^t>>>7,t|61)
  return ((t^t>>>14)>>>0)/4294967296
}
// A whole practice as notes in time. An endless one is written in portions.
function* writePiece(id,p,duration,random){
  if(id===4)return
  const next=score(id,p,random)
  for(let at=0,note;(note=next(at,duration));at+=note.gap)yield {...note,at}
}
function score(id,p,random=Math.random){
  let n=0,last=0
  return (time,duration)=>{
    const sample=duration===30
    const x=time/(sample?24:duration)
    let i=0,gap=6,r=.38,level=.64,hz
    switch(id){
      case 0:
        i=[0,1,2,1,0,2,1][n%7];gap=2.4+11*x;level-=.32*x;break
      case 1:
        i=[0,2,1,0,1,2,0,1][n%8]
        if(x>.32&&i===2)i=1
        if(x>.65)i=0
        gap=6+12*x;r=.3-.2*x;level-=.4*x;break
      case 2:
        i=[0,1,2,0,2,1][n%6]
        gap=n%3===2?6+9*x:1.35+13*x*x
        r=.72-.48*x;level-=.3*x;break
      case 3:
        i=x<.18?0:x<.42?n%2:[0,1,2,1,0,2][n%6]
        gap=8-5*x;r=.18+.64*x;level=.41+.24*x;break
      case 5:{
        const third=[1.5,4/3,2,4/3,1.5][Math.min(4,Math.floor(x*5))]
        i=n%2;gap=i?17+5*Math.sin(n*.62):4.5
        hz=shifted([128*(i?third:1)],p)[0];break
      }
      case 6:
        i=last===0?(random()<.62?1:2):random()<.62?0:3-last
        if(!n)i=0
        gap=3+random()*6+2*Math.sin(time/37)
        r=.28+random()*.38;level=.48+.12*Math.cos(time/24);break
    }
    last=i;n++
    if(sample){
      // Miniatures keep the arc while allowing six seconds for the release.
      gap=[1.45+4.7*x,2.4+2.5*x,n%3===2?4.2:1.1+3*x,4-2.5*x,
           0,i?3.1:1.5,2+random()*2][id]
    }
    gap*=1+p[4]*.27
    // Leave the last decay clear of the end of the practice.
    const rest=sample?6:10
    if(duration-time<rest)return null
    if(duration-time<gap+rest){i=0;hz=null;level*=.65}
    const bow=p[3]>0?n%2===0:!p[3]&&n%5===0
    return {i,gap,r,hz,level:level*[1,.83,.71][i],hold:bow?Math.min(gap*.55,4):0}
  }
}
// One phrase of the player in another tempo and strength. Quiet notes stay
// quiet, loud ones sound confident, and singing is answered with singing.
function echoOf(line,stretch,gain,bowl){
  let at=0
  return line.map((step,j)=>{
    if(j)at+=Math.max(.18,Math.min(2,Math.abs(step.t-line[j-1].t)))*stretch
    const i=bowl(step,j),{r,level=.8,hold=0,angle}=step
    return {at,i,r:Math.min(1,r*.86),level:clip1((.08+.80*level)*gain*[1,.91,.83][i]),angle,
      hold:hold?Math.max(.9,Math.min(5,hold*stretch*.8)):0}
  })
}
const clip1=x=>Math.max(.05,Math.min(1,x))
// A reply follows the original contour first, then changes voices and resolves.
function reply(line,pass,p,count=3){
  if(pass>2)return develop([line],pass,p,count).notes
  const last=line.length-1
  const notes=echoOf(line,[1.28,1.76,2.32][pass]*(1+p[4]*.21),[1,.84,.68][pass],({i},j)=>
    pass===1?(i+1)%count:pass===2&&j===last?0:i)
  if(p[3]===1)notes[last].hold||=1.6
  return notes
}
// «Непрерывно». The bowls keep the last motifs of the player, the newest
// first, and play around them: another tempo, a part of the phrase, the way
// back, other bowls. Now and then comes a single deep note or a pause for a
// breath, never two such turns in a row. `rest` is the silence before the next
// turn, in seconds.
function develop(motifs,pass,p,count,{deep=0,calm=false}={}){
  const pace=1+p[4]*.21,mood=calm?1:Math.random()
  // Strength and tempo drift slowly, each in its own time.
  const gain=.74+.18*Math.sin(pass*.81),stretch=(1.3+.35*Math.sin(pass*.47)+.3*Math.random())*pace
  if(mood<.1)return {calm:true,notes:[],rest:(3+3*Math.random())*pace}
  let line=motifs[Math.floor(Math.random()**1.7*motifs.length)]
  if(mood<.27){
    const {level}=line.reduce((a,b)=>(b.level??.8)>(a.level??.8)?b:a)
    return {calm:true,notes:echoOf([{t:0,r:.5,level}],1,gain,()=>deep),rest:(4.5+3*Math.random())*pace}
  }
  if(line.length>2&&Math.random()<.4)line=Math.random()<.5?line.slice(1):line.slice(0,-1)
  if(Math.random()<.35)line=line.slice().reverse()
  const shift=Math.random()<.45?0:1+Math.floor(Math.random()*(count-1))
  const notes=echoOf(line,stretch,gain,({i},j)=>j===line.length-1&&pass%3===2?deep:(i+shift)%count)
  if(p[3]===1)notes.at(-1).hold||=1.6
  return {notes,rest:(2.6+2.2*Math.random())*pace}
}
