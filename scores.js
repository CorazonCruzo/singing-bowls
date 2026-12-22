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
// A reply follows the original contour first, then changes voices and resolves.
function reply(line,pass,p,count=3){
  const order=pass>2&&pass%2?line.slice().reverse():line
  let at=0
  const stretch=[1.28,1.76,2.32][Math.min(2,pass)]*(1+p[4]*.21)
  return order.map((step,j)=>{
    if(j)at+=Math.max(.18,Math.min(2,Math.abs(step.t-order[j-1].t)))*stretch
    let i=step.i
    if(pass%3===1)i=(i+1)%count
    if(pass%3===2&&j===order.length-1)i=0
    if(pass>=3&&Math.random()<.35)i=(i+count-1)%count
    const gain=pass<3?[.72,.5,.32][pass]:.44+.11*Math.sin(pass*.81)
    return {at,i,level:gain*[1,.86,.76][i],r:step.r*.62,hold:p[3]===1&&j===order.length-1?1.6:0}
  })
}
