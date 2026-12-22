'use strict'
const guide=document.querySelector('.guide'),originalGuide=guide.innerHTML
const panel=$('panel'),content=$('content'),body=document.body
const modesUI=['play','together','sessions']
const now=()=>performance.now()/1000
function clock(seconds){
  seconds=Math.max(0,Math.floor(seconds))
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
}
function el(tag,text,parent=content,cls=''){
  const item=document.createElement(tag)
  item.className=cls;item.textContent=text;parent.append(item);return item
}
function button(text,fn,parent=content,cls=''){
  const b=el('button',text,parent,cls);b.onclick=fn;return b
}
function row(parent=content){return el('div','',parent,'row')}
function choice(name,detail,note,fn,parent=content){
  const b=button('',fn,parent,'choice')
  el('strong',name,b);el('span',detail,b);el('small',note,b)
  return b
}
function pressed(b,value){b.setAttribute('aria-pressed',String(value))}
function show(title){
  $('panelTitle').textContent=title;content.replaceChildren()
  if(!panel.open)panel.showModal()
  panel.scrollTop=0
}
let noticeTimer
function notice(s){
  const n=$('notice');n.hidden=false;n.textContent=s
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{n.hidden=true;noticeTimer=null},3500)
}
function load(key,fallback){
  try{return JSON.parse(localStorage.getItem('bowls2.'+key))??fallback}catch{return fallback}
}
function save(key,data){
  try{localStorage.setItem('bowls2.'+key,JSON.stringify(data));return true}
  catch{return false}
}
const neutral=[0,0,0,0,0]
let prefs=load('ear',neutral),tracks=load('tracks',[]),ratings=load('ratings',{})
let mode='play',practice=null,manual=null,continuing=false
let recording=null,playing=null,testing=null
let phrase=[],answer=null,respondAt=Infinity,held=null,dimTimer
// «Вместе» needs at least two bowls. Remember a single one it replaced.
let solo=null
let lastRub=-Infinity
function cue(state,text){
  if(guide.dataset.state===state&&guide.textContent===text)return
  guide.dataset.state=state
  guide.textContent=text
}
function clearPartner(){
  phrase=[];answer=null;respondAt=Infinity;lastRub=-Infinity;held=null
  if(mode==='together')cue('ready',continuing?'Задайте ритм. Чаши продолжат его без остановки':'Сыграйте пару нот. В паузе чаши ответят')
}
function brighten(){
  body.classList.remove('dim');clearTimeout(dimTimer)
  if([1,4].includes(practice?.id)&&!practice.paused)dimTimer=setTimeout(()=>body.classList.add('dim'),3300)
}
for(const name of ['pointerdown','pointermove','keydown'])document.addEventListener(name,brighten)
function setNotes(notes){
  hush();count(notes.length)
  units.forEach((u,i)=>u.tune(notes[i],false))
}
const getNotes=()=>values.slice(0,units.length)
// While a practice or a tape plays by itself, the bowls let the pointer
// through to the stage. The player can look around but not strike.
function holdBowls(){
  const held=studio.blocked()
  for(const u of units)u.el.inert=held
}
function switchMode(next){
  if(recording)endTape(false)
  if(mode==='together'&&next!==mode){
    const back=solo
    solo=null
    if(back&&back.given.join()===getNotes().join())setNotes(back.notes)
  }
  if(mode==='sessions'&&manual){const notes=manual;manual=null;setNotes(notes)}
  if(next==='sessions')manual=getNotes()
  hush()
  mode=body.dataset.mode=next
  body.classList.remove('immersed')
  modesUI.forEach(id=>pressed($(id),next===id))
  guide.removeAttribute('data-state')
  $('endless').hidden=mode!=='together'
  if(mode!=='together'){continuing=false;pressed($('endless'),false)}
  $('tunings').lastChild.textContent=mode==='together'?'Созвучия':'Чаши'
  $('tunings').ariaLabel=$('tunings').lastChild.textContent
  $('transport').hidden=mode!=='sessions'
  $('savePiece').hidden=mode!=='sessions'
  $('record').hidden=mode==='sessions'
  if(mode==='together'){
    if(units.length===1){
      const notes=getNotes()
      setNotes(shifted(chords[0][1],prefs))
      solo={notes,given:getNotes()}
    }
    clearPartner()
  }else guide.innerHTML=originalGuide
  holdBowls()
  layout()
}
$('play').onclick=()=>switchMode('play')
$('together').onclick=()=>switchMode('together')
$('sessions').onclick=$('pickSession').onclick=choosePiece
$('endless').onclick=()=>{
  continuing=!continuing
  pressed($('endless'),continuing)
  if(!phrase.length)clearPartner()
  else notice(continuing?'Чаши будут играть до нажатия «Тишина»':'Чаши закончат ответ и остановятся')
}
const menu=$('menu')
$('menuButton').onclick=()=>{
  $('presence').hidden=mode!=='play'||!!recording||!!playing
  $('ear').hidden=!!recording
  $('library').hidden=!!recording
  menu.showModal()
}
menu.addEventListener('click',e=>{if(e.target.closest('button'))menu.close()},true)
for(const d of document.querySelectorAll('dialog')){
  d.addEventListener('click',e=>{
    if(e.target!==d)return
    const b=d.getBoundingClientRect()
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)d.close()
  })
}
function setLock(locked){
  $('tunings').hidden=locked
  $('stopRecord').hidden=!recording
  $('record').hidden=locked||mode==='sessions'
  body.classList.toggle('recording',!!recording)
}
function musicEvent(u,kind,r,b,auto){
  if(recording)capture(recording,now()-recording.start,u,kind,r,b)
  if(practice){
    const s=practice
    capture(s.tape,(s.paused||now())-s.base,u,kind,r,b)
  }
  if(auto||mode!=='together'||kind===2)return
  const t=now()
  if(answer){phrase=[];answer=null;held=null}
  if(!kind||t-lastRub>.7&&(!phrase.length||t-phrase.at(-1).t>.6)){
    phrase.push({i:u.i,t,r:kind?.43:r})
    if(phrase.length>6)phrase.shift()
    cue('listen','Чаши слушают…')
  }
  if(kind===1)lastRub=t
  respondAt=t+2;keepTime()
}
function beginAnswer(pass,t){
  answer={pass,start:t,notes:reply(phrase,pass,prefs,units.length),next:0}
  cue('answer','Чаши отвечают. Вступайте, когда захотите')
}
function playNote(note,t){
  const u=units[note.i]
  if(note.hz&&values[note.i]!==note.hz)u.tune(note.hz,false)
  if(note.hold)held={u,until:t+note.hold,start:t,level:note.level}
  else u.hit(note.r,note.level,true)
}
function partnerTick(t){
  if(!phrase.length)return
  if(!answer&&t>=respondAt)beginAnswer(0,t)
  if(!answer)return
  const a=answer,dt=t-a.start,note=a.notes[a.next]
  if(note&&dt>=note.at){playNote(note,t);a.next++}
  if(!note&&dt>a.notes.at(-1).at+2.8+Math.min(2,a.pass)){
    if(a.pass<2||continuing)beginAnswer(a.pass+1,t)
    else {clearPartner();cue('turn','Ваша очередь')}
  }
}
// The count is a filter until a tuning is chosen. Cancelling leaves the
// instrument, including sustained notes, untouched.
function showTunings(n){
  const list=$('chords'),dialog=$('bowls')
  const current=n===units.length
  Array.from($('counts').children).forEach((b,i)=>pressed(b,i+1===n))
  $('saveSetup').hidden=!current
  $('saveSetup').querySelector('span').textContent='Сохранить '+(n===1?'чашу':n+' чаши')
  list.replaceChildren()
  if(n===1){
    choice('Настроить чашу',hzText(values[0])+' Гц','Выберите ноту или укажите частоту.',()=>{
      dialog.close()
      openTuner(units[0])
    },list)
    el('p','Для созвучий выберите две или три чаши.',list,'sub')
  }else{
    el('h3','Выберите созвучие',list)
    const custom=button('Свои частоты',()=>{
      dialog.close();solo=null
      count(n)
    },list,'customNotes')
    el('span','Настроить на экране игры',custom)
    for(const [name,notes,info] of chords){
      if(notes.length!==n)continue
      const item=choice(name,notes.map(hzText).join(' · ')+' Гц',info,()=>{
        dialog.close();solo=null;unlock();setNotes(notes)
        units.forEach((u,i)=>chimes.push(setTimeout(()=>u.hit(.35,.7-i*.13,true),i*1800)))
      },list)
      if(current&&notes.every((f,i)=>f===values[i]))item.setAttribute('aria-current','true')
    }
  }
  dialog.scrollTop=0
}
function chooseTuning(){
  $('counts').children[0].hidden=mode==='together'
  $('bowlsTitle').textContent=mode==='together'?'Созвучия':'Чаши'
  showTunings(units.length)
  $('bowls').showModal()
}
$('counts').onclick=e=>{
  const n=[...$('counts').children].indexOf(e.target)+1
  if(!n)return
  if(n===1&&units.length!==1){
    count(1)
    $('bowls').close()
  }else showTunings(n)
}
$('tunings').onclick=chooseTuning
$('closeBowls').onclick=()=>$('bowls').close()
function saveSetup(){
  const notes=getNotes(),locked=units.map(u=>!!u.locked)
  const name=['','Одна чаша','Две чаши','Три чаши'][notes.length]
  return saveTrack({name,notes,locked,space:{...settings}})
}
$('saveSetup').onclick=()=>{
  const ok=saveSetup()
  $('bowls').close()
  notice(ok?'Чаши добавлены в «Сохранённое»':'Не удалось сохранить чаши на устройстве')
}
$('presence').onclick=()=>startPiece(4)
// Two boxes about a finished practice. The answers stay in this browser.
function askRating(id,parent,done){
  const answers=['Мне понравилось',pieces[id][4]].map(text=>{
    const label=el('label','',parent),box=el('input','',label)
    box.type='checkbox';el('span',text,label);return box
  })
  return button('Запомнить',()=>{
    const stats=ratings[id]??={liked:0}
    stats.attempts=(stats.attempts||0)+1
    stats.success=(stats.success||0)+Number(answers.at(-1).checked)
    stats.liked=(stats.liked||0)+Number(answers[0].checked)
    if(!save('ratings',ratings))notice('Оценка сохранена только до закрытия вкладки')
    done()
  },parent)
}
// «Перед сном» ends in the dark without a word. If the tab was closed
// before the player came back, ask here on the next visit.
function askLater(){
  const id=load('pendingRating',null)
  if(!pieces[id]||practice)return
  const card=el('div','',content,'track'),bar=row(card)
  const done=()=>{save('pendingRating',null);card.remove()}
  card.prepend(el('strong','В прошлый раз: «'+pieces[id][0]+'»',card))
  bar.append(askRating(id,card,done))
  button('Пропустить',done,bar)
  card.append(bar)
}
function choosePiece(){
  show('Как хочется себя чувствовать?')
  askLater()
  const options=el('div','',content,'timing')
  const short=el('label','',options)
  const box=el('input','',short);box.type='checkbox'
  el('span','Проба на 30 секунд',short)
  const timer=el('select','',options)
  timer.setAttribute('aria-label','Длительность практики')
  for(const min of [0,3,5,7,10,15,20,30]){
    const option=el('option',min?min+' мин':'Как в описании',timer)
    option.value=min*60
  }
  function refresh(){
    for(const b of content.querySelectorAll('.choice')){
      const d=+timer.value||pieces[b.dataset.id][1]
      b.querySelector('span').textContent=box.checked?'30 сек':d===Infinity?'∞':d/60+' мин'
    }
  }
  box.onchange=timer.onchange=refresh
  pieces.forEach(([name,duration,,note,goal],id)=>{
    if(id===4)return
    const stats=ratings[id]
    const history=stats?.attempts?' «'+goal+'» · '+stats.success+'/'+stats.attempts+'.':
      stats?.total?' Получилось расслабиться '+stats.relaxed+' из '+stats.total+' раз.':''
    choice(name,(duration===Infinity?'∞':duration/60+' мин'),note+history,()=>{
      panel.close();startPiece(id,box.checked,+timer.value)
    }).dataset.id=id
  })
}
function startPiece(id,short=false,custom=0){
  unlock();switchMode('sessions')
  const [name,seconds,index,info]=pieces[id],duration=short?30:custom||seconds
  const notes=id===4?manual:shifted(chords[index][1],prefs)
  setNotes(id===5?notes.slice(0,2):notes)
  practice={id,short,custom,duration,base:now(),next:0,generate:score(id,prefs),paused:false,tape:newTape()}
  if(id===4){
    pressed($('play'),true);pressed($('sessions'),false)
  }
  $('pickSession').disabled=id===4
  body.classList.toggle('presence',id===4)
  guide.textContent=id===4?'Ударьте по чаше. Дождитесь тишины перед следующим ударом.':info
  $('pickSession').textContent=name
  $('pause').textContent='Пауза'
  $('finish').textContent='Завершить'
  $('progress').hidden=duration===Infinity
  holdBowls();brighten();sessionTick(now());keepTime()
}
function sessionTick(t){
  const s=practice
  if(!s||s.paused||s.done)return
  const dt=Math.min(t-s.base,s.duration)
  // The time is up, but the last bowl is still ringing. Let it finish.
  if(dt===s.duration&&!units.some(u=>u.ringing(performance.now()))){finishPiece();return}
  $('elapsed').textContent=clock(dt)+' / '+(s.duration===Infinity?'∞':clock(s.duration))
  $('progress').value=dt/s.duration
  if(s.id===4||dt<s.next||dt===s.duration)return
  const note=s.generate(dt,s.duration)
  if(note){playNote(note,t);s.next=dt+note.gap}
  else s.next=Infinity
}
function pausePiece(){
  const s=practice
  if(!s||s.done)return
  if(s.paused){
    unlock();s.base+=now()-s.paused;s.paused=false
  }else{
    s.paused=now()||.001;held=null;units.forEach(u=>u.damp())
  }
  holdBowls()
  $('pause').textContent=s.paused?'Продолжить':'Пауза';brighten()
}
$('pause').onclick=pausePiece
$('finish').onclick=()=>endPiece()
function saveHeard(s){
  const t=s.tape
  if(!t.events.some(e=>e[2]!==2))return 'Сначала дайте чашам прозвучать'
  if(t.savedLength===t.events.length)return 'Уже сохранено. Откройте меню → «Сохранённое»'
  const track={name:pieces[s.id][0],notes:t.notes,shape:t.shape,events:t.events.slice(),ms:tapeLength(t.events)}
  if(!validTape(track))return 'Не удалось собрать запись'
  t.savedLength=t.events.length
  return saveTrack(track)?'Запись в меню → «Сохранённое»':'Память заполнена. Скачайте запись из меню до закрытия вкладки'
}
$('savePiece').onclick=()=>{if(practice)notice(saveHeard(practice))}
// The clock has run out by itself.
function finishPiece(){
  const s=practice
  if(s.id!==1||s.short||document.querySelector('dialog[open]')){endPiece();return}
  // Someone may be falling asleep. Leave the scene dark and quiet and keep
  // the question until the next deliberate touch or the next visit.
  s.done=true
  save('pendingRating',s.id)
  $('elapsed').textContent=clock(s.duration)+' / '+clock(s.duration)
}
function wakeUp(e){
  if(!practice?.done||['Shift','Control','Alt','Meta'].includes(e.key))return
  e.preventDefault();e.stopPropagation()
  endPiece()
}
// A click arrives after the whole touch, so it cannot close the new panel.
for(const name of ['click','keydown'])document.addEventListener(name,wakeUp,true)
function endPiece(){
  const s=practice
  if(!s)return
  if(s.done)save('pendingRating',null)
  switchMode('play')
  show(pieces[s.id][0])
  const buttons=row()
  button(s.short?'Слушать целиком':'Ещё раз',()=>{panel.close();startPiece(s.id,false,s.custom)},buttons,'primary')
  if(s.id!==4)button('Другая практика',choosePiece,buttons)
  if(s.tape.events.some(e=>e[2]!==2)&&s.tape.savedLength!==s.tape.events.length){
    const saveButton=button('Сохранить запись',()=>{
      const result=saveHeard(s)
      saveButton.remove()
      el('p',result,buttons,'sub')
    },buttons)
  }
  if(s.short){
    el('p','Это была короткая проба. Оценить ощущения можно после полной практики.')
    return
  }
  el('p','Что изменилось? Отметьте то, что вам подходит.')
  askRating(s.id,content,()=>panel.close())
}
function quiet(){
  clearPartner()
  if(practice){practice=null;body.classList.remove('presence');brighten()}
  if(playing)stopPlayback()
}
// The space bar and «Тишина». A practice is paused, not lost.
function silence(){
  if(mode==='sessions')pausePiece()
  else hush()
}
$('hush').onclick=silence
studio={quiet,silence,event:musicEvent,shape:()=>playing?.tape.shape??shapeOf(prefs),
  legacy:()=>playing?.tape.events[0].length===6,
  blocked:()=>!!playing||mode==='sessions'&&(practice?.id!==4||!!practice.paused),
  noRub:()=>!!playing||mode==='sessions',background:()=>!!practice||!!playing||mode==='together'&&continuing}
$('closePanel').onclick=()=>panel.close()
panel.onclose=()=>{endTest();brighten()}
// Randomize left and right independently, keep the musical material fixed.
const dimensions=[
  ['Ниже','Обычная высота','Выше'],
  ['Мягкие обертоны','Средняя яркость','Больше обертонов'],
  ['Ровный звук','Лёгкая пульсация','Выраженная пульсация'],
  ['Только удары','Иногда пение','Больше пения'],
  ['Короче паузы','Обычные паузы','Длиннее паузы']
]
function endTest(){
  if(!testing)return
  clearInterval(testing.timer)
  testing.voices.forEach(v=>v.stop());testing=null
}
function audition(j,sign,btn){
  endTest();unlock()
  const p=neutral.slice();p[j]=sign
  const voices=shifted([144,216,288],p).map((f,i)=>new Bronze(room,f,i,shapeOf(p)))
  const start=now(),times=j===4?[0,2+sign*.65,4+sign*1.3]:[0]
  let k=0
  for(const b of btn.parentNode.children)pressed(b,b===btn)
  const tick=()=>{
    const dt=now()-start
    if(j===3&&sign===1){
      if(dt<2.5)voices[0].rub(.57,.47)
    }else if(dt>=times[k]){voices[k].hit(.76,.72);k++}
    if(dt>9){endTest();pressed(btn,false)}
  }
  testing={voices,timer:setInterval(tick,42)}
  tick()
}
function openEar(){
  if(recording){notice('Сначала завершите запись');return}
  if(mode==='sessions')switchMode('play')
  hush();show('Подбор на слух')
  el('p','Послушайте пять пар. В каждой меняется одна деталь. Выбирайте, с каким звуком хочется остаться. Можно пропустить любую пару.')
  el('p','Высота и паузы меняют практики. Тембр и пульсация слышны и при ручной игре. Любимый звук сохранится в этом браузере.',content,'sub')
  el('p',dimensions.map((d,i)=>d[prefs[i]+1]).join(' · '))
  const bar=row()
  button('Начать',()=>testStep(0,neutral.slice()),bar,'primary')
  button('Сбросить',()=>applyEar(neutral),bar)
}
function applyEar(p){
  endTest();prefs=p;hush()
  show('Ваше звучание')
  el('p',dimensions.map((d,i)=>d[p[i]+1]).join(' · '))
  if(!save('ear',prefs))el('p','Настройки действуют только до закрытия вкладки.')
  const bar=row()
  button('К чашам',()=>panel.close(),bar)
  button('Слушать «Выдох»',()=>{panel.close();startPiece(0)},bar,'primary')
}
function testStep(j,p){
  endTest()
  if(j===dimensions.length){applyEar(p);return}
  const sign=Math.random()<.5?1:-1,heard=new Set()
  show('Пара '+(j+1)+' из 5')
  el('p','Какой звук хочется услышать снова? Каждый вариант можно повторить.')
  const pair=el('div','',content,'pair')
  const next=v=>{p[j]=v;testStep(j+1,p)}
  const actions=row(),answers=[]
  for(const [i,label] of ['А','Б'].entries()){
    const direction=i?-sign:sign
    const play=button('▷  '+label,()=>{
      heard.add(i);audition(j,direction,play)
      if(heard.size===2)answers.forEach(b=>b.disabled=false)
    },pair)
    const b=button('Ближе '+label,()=>next(direction))
    b.disabled=true;answers.push(b)
  }
  const middle=button('Между ними',()=>next(0))
  middle.disabled=true;answers.splice(1,0,middle)
  actions.append(...answers)
  button('Пропустить',()=>next(0),actions)
}
$('ear').onclick=openEar

function newTape(){
  return {notes:getNotes(),shape:shapeOf(prefs),start:now(),events:[],last:[],hits:0}
}
function capture(tape,elapsed,u,kind,a,b){
  const ms=Math.max(0,Math.round(elapsed*1000))
  const manualTape=tape===recording
  if(ms>(manualTape?180000:1800000)||tape.events.length>=(manualTape?10999:35999)||
     (!kind&&tape.hits>=(manualTape?600:2000))){
    if(manualTape)endTape(false)
    else if(!tape.full){
      tape.full=true
      notice('Запись заполнена. Можно сохранить начало, музыка продолжится')
    }
    return
  }
  if(tape.full)return
  if(kind===1&&ms-tape.last[u.i]<64)return
  if(kind===1)tape.last[u.i]=ms
  if(kind===0)tape.hits++
  tape.events.push([ms,u.i,kind,+values[u.i].toFixed(4),+a.toFixed(3),+b.toFixed(3),
    +wrapAngle(kind===0||!u.pose.direct?u.pose.target:u.pose.angle).toFixed(4),settings.amount,settings.tool,settings.place])
}
function saveTrack(t){
  tracks.unshift(t)
  return save('tracks',tracks)
}
function endTape(open){
  const t=recording
  if(!t)return
  recording=null;setLock(false)
  $('stopRecord').querySelector('span').textContent='Стоп'
  if(!t.events.some(e=>e[2]!==2)){notice('Запись пуста. Попробуйте ударить по чаше');return}
  const tape={name:'Импровизация '+new Date().toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'}),
    events:t.events,shape:t.shape,notes:t.notes,
    ms:tapeLength(t.events,(now()-t.start)*1000)}
  const ok=saveTrack(tape)
  if(open){hush();openLibrary()}
  if(ok&&!open)notice('Запись завершена и добавлена в «Сохранённое»')
  if(!ok){
    if(open)el('p','Память браузера недоступна или заполнена. Скачайте запись перед закрытием.',content,'sub')
    else notice('Не хватило памяти. Скачайте запись из «Сохранённое» до закрытия вкладки')
  }
}
$('stopRecord').onclick=()=>endTape(true)
$('record').onclick=()=>{
  if(recording){endTape(true);return}
  unlock()
  recording=newTape();keepTime()
  for(const u of units)if(u.locked)u.sing(.8,.51,performance.now(),true)
  setLock(true)
  notice('Идёт запись · до 3 минут')
}
function stopPlayback(){
  const before=playing?.before
  playing=null;setLock(false);holdBowls()
  guide.setAttribute('aria-live','polite')
  if(before)recallSpace(before)
  $('record').hidden=false
  body.classList.remove('playing')
  if(mode==='play')guide.innerHTML=originalGuide
}
function startPlayback(tape,loop=false){
  if(!validTape(tape))return
  panel.close();unlock();switchMode('play');setNotes(tape.notes)
  playing={tape,loop,at:now(),next:0,before:{...settings}}
  const [, , , , , , ,amount,tool,place]=tape.events[0]
  if(amount!==undefined)recallSpace({amount,tool,place})
  else room.space(-1)
  body.classList.add('playing')
  setLock(true);holdBowls();$('record').hidden=true
  // The guide becomes a running clock. Do not read it out every second.
  guide.setAttribute('aria-live','off')
  replayTick(now());keepTime()
}
function replayTick(t){
  const player=playing,{tape}=player,dt=(t-player.at)*1000
  if(dt>=tape.ms){
    if(player.loop)startPlayback(tape,true)
    else hush()
    return
  }
  const line=(player.loop?'∞  ':'')+tape.name+' · '+clock(dt/1000)+' / '+clock(tape.ms/1000)
  if(guide.textContent!==line)guide.textContent=line
  while(player.next<tape.events.length&&tape.events[player.next][0]<=dt){
    const [ms,i,k,f,a,b,angle,amount,tool,place]=tape.events[player.next++],u=units[i]
    if(dt-ms>900)continue
    if(amount!==undefined){
      if(settings.place!==place)space(place)
      if(settings.tool!==tool)chooseTool(tool)
      if(settings.amount!==amount)setLevel(amount)
    }
    if(values[i]!==f)u.tune(f,false)
    if(k===0)u.hit(a,b,true,angle)
    if(k===1)u.sing(a,b,performance.now(),true,angle)
    if(k===2)u.damp()
  }
}
function openLibrary(){
  if(recording){endTape(true);return}
  if(mode==='sessions')switchMode('play')
  if(playing)hush()
  show('Сохранённое')
  const notes=getNotes()
  button('Сохранить чаши · '+notes.map(hzText).join(' · ')+' Гц',()=>{
    const ok=saveSetup();openLibrary()
    if(!ok)el('p','Не удалось сохранить строй на устройстве')
  },content,'primary')
  if(!tracks.length)el('p','Здесь появятся ваши сочетания чаш и музыка. Нажмите ◉ рядом с громкостью, чтобы записать игру.')
  for(const track of tracks){
    const card=el('div','',content,'track')
    el('strong',track.name,card)
    el('div',(track.events?clock(track.ms/1000)+' · ':'')+track.notes.map(hzText).join(' · ')+' Гц',card,'sub')
    const bar=row(card)
    if(track.events){
      button('Слушать',()=>startPlayback(track),bar,'primary')
      button('По кругу',()=>startPlayback(track,true),bar)
      button('Поделиться',()=>share(track),bar)
    }else button(track.locked?.some(Boolean)?'Включить':'Выбрать',()=>{
      panel.close();switchMode('play');setNotes(track.notes);recallSpace(track.space)
      units.forEach((u,i)=>{if(track.locked?.[i])u.lock.click()})
    },bar)
    button('Изменить',()=>{
      show('Название')
      const field=el('input','');field.type='text';field.maxLength=52;field.value=track.name
      const edit=row()
      button('Сохранить',()=>{
        track.name=field.value.trim()||track.name
        const ok=save('tracks',tracks);openLibrary()
        if(!ok)el('p','Изменения действуют только в этой вкладке')
      },edit,'primary')
      button('Назад',openLibrary,edit)
      const remove=button('Удалить',()=>{
        remove.textContent='Удалить навсегда?'
        remove.onclick=()=>{tracks=tracks.filter(t=>t!==track);save('tracks',tracks);openLibrary()}
      },edit)
    },bar)
  }
  el('p','Хранится только в этом браузере. Для надёжности скачайте любимую запись.',content,'sub')
}
$('library').onclick=openLibrary
function share(track){
  show('Поделиться музыкой')
  el('p','Открытка открывается в браузере без интернета. В ней только эта пьеса и маленький проигрыватель. WAV можно отправить как обычный звук.')
  const bar=row()
  button('Скачать открытку',()=>download(postcard(track),'bowls.html'),bar,'primary')
  const wav=button('Скачать WAV',async()=>{
    wav.disabled=true;wav.textContent='Готовлю звук…'
    try{download(wavFile(await renderTape(track)),'bowls.wav')}
    catch{el('p','Браузеру не удалось собрать WAV. Попробуйте скачать открытку.',bar)}
    finally{wav.textContent='Скачать WAV';wav.disabled=false}
  },bar)
  if(/^https?:$/.test(location.protocol)){
    const url=location.href.split('#')[0]+'#music='+encodeURIComponent(JSON.stringify(track))
    if(url.length<=8000)button('Скопировать ссылку',async()=>{
      try{await navigator.clipboard.writeText(url);el('p','Ссылка скопирована',bar)}
      catch{const field=el('input','',bar);field.type='text';field.value=url;field.select()}
    },bar)
  }
  button('К записям',openLibrary)
}
// A link can also be opened in a tab where the instrument already runs.
function openLink(){
  if(!location.hash.startsWith('#music=')||location.hash.length>8000)return
  try{
    const t=JSON.parse(decodeURIComponent(location.hash.slice(7)))
    if(!validTape(t))throw Error('Неверная запись')
    t.name=String(t.name||'Музыкальная открытка').slice(0,52)
    endTest();show(t.name)
    button('Слушать',()=>startPlayback(t),content,'primary')
  }catch{notice('Ссылка повреждена')}
}
openLink()
window.addEventListener('hashchange',openLink)
// Stop the scheduler while the instrument is idle.
let clockTimer
function keepTime(){
  if(!clockTimer)clockTimer=setTimeout(tick,40)
}
function tick(){
  clockTimer=0
  const t=now()
  if(recording){
    const dt=t-recording.start
    $('stopRecord').querySelector('span').textContent='Стоп '+clock(dt)
    if(dt>=180)endTape(false)
  }
  if(playing)replayTick(t)
  else if(mode==='together')partnerTick(t)
  else if(practice)sessionTick(t)
  if(held){
    if(t>=held.until)held=null
    else held.u.sing(held.level*Math.min(1,.2+(t-held.start)*1.8),.42,performance.now(),true)
  }
  if(recording||playing||practice&&!practice.done||phrase.length||answer||held)keepTime()
}
