'use strict'
const guide=document.querySelector('.guide'),originalGuide=guide.innerHTML
const panel=$('panel'),content=$('content'),body=document.body
const modesUI=['play','together','sessions']
// The music is counted in seconds of the audio clock. `heardTime` is the
// moment that reaches the listener now, for everything that is shown.
const soundTime=()=>room?.ctx.currentTime??0
const heardTime=()=>room?room.clock.audioAt(performance.now()):0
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
let prefs=load('ear',neutral),tracks=[],ratings=load('ratings',{})
let mode='play',practice=null,manual=null,continuing=false
let recording=null,playing=null,testing=null
let phrase=[],answer=null,respondAt=Infinity,yielded=false,dimTimer
// The last phrases of the player, the newest first, and the bowls that are
// being rubbed right now.
let motifs=[],singing=[]
// «Вместе» needs at least two bowls. Remember a single one it replaced.
let solo=null
function cue(state,text){
  if(guide.dataset.state===state&&guide.textContent===text)return
  guide.dataset.state=state
  guide.textContent=text
}
function clearPartner(){
  phrase=[];answer=null;respondAt=Infinity;yielded=false;singing=[]
  if(mode==='together')cue('ready',continuing?'Задайте ритм. Чаши продолжат его без остановки':'Сыграйте пару нот. В паузе чаши ответят')
}
function brighten(){
  body.classList.remove('dim');clearTimeout(dimTimer)
  brightUntil=performance.now()+3300
  shade()
  if((practice?.id===1||practice?.id===4&&reduce)&&!practice.paused)dimTimer=setTimeout(()=>body.classList.add('dim'),3300)
}
// In «Присутствии» the light leaves with the sound. A strike brings it back,
// so does a movement of the hand, and it is dark when the bowls are silent.
// With reduced motion the screen dims once, as in «Перед сном».
const darkest=.84
let brightUntil=0,veil=0,shadedAt=0
function shade(t=performance.now()){
  const following=practice?.id===4&&!practice.paused&&!reduce
  let dark=0
  if(following&&t>brightUntil){
    // The ear hears in decibels: 0 is a full strike, -60 is silence.
    const peak=Math.max(hush60,...units.map(u=>u.peak(t)))
    dark=darkest*clip(Math.log10(peak)/Math.log10(hush60))
  }
  // Light returns in half a second and leaves no faster than in four.
  const dt=clip(t-shadedAt,0,250)/1000
  veil=following?clip(dark,veil-darkest*2*dt,veil+darkest*dt/4):0
  shadedAt=t
  body.style.setProperty('--veil',veil.toFixed(3))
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
// `at` is the moment of the contact on the audio clock.
function musicEvent(u,kind,r,b,auto,at=soundTime(),angle){
  if(recording&&at>=recording.start)capture(recording,at-recording.start,u,kind,r,b,angle)
  if(practice){
    const s=practice
    capture(s.tape,(s.paused||at)-s.base,u,kind,r,b,angle)
  }
  if(auto||mode!=='together'||kind===2)return
  giveWay()
  // A palm is not a note. It only makes the bowls wait a little longer.
  if(kind===3){if(phrase.length)respondAt=soundTime()+2;return}
  if(yielded){phrase=[];singing=[];yielded=false}
  listen(u.i,kind,r,b,at,angle)
  respondAt=at+2;keepTime()
}
// What the bowls remember of a gesture: when and where, how strong it was,
// and for singing how long it lasted.
function listen(i,kind,r,b,at,angle){
  const before=phrase.length
  if(!kind)phrase.push({i,t:at,r,level:b,hold:0,angle})
  else{
    const s=singing[i]?.last>at-.4?singing[i]:singing[i]={since:at,angle}
    s.last=at
    // The rub right after a strike belongs to it, unless it goes on.
    if(!s.note&&(at-s.since>.35||!phrase.some(n=>!n.hold&&n.i===i&&s.since-n.t<.6)))
      phrase.push(s.note={i,t:s.since,r:.43,level:r,hold:stride,angle:s.angle})
    if(s.note){
      s.note.hold=Math.max(stride,at-s.since)
      s.note.level+=(r-s.note.level)*.2
    }
  }
  if(phrase.length>6)phrase.shift()
  if(phrase.length>before)cue('listen','Чаши слушают…')
}
// The player reaches for a bowl. The rest of the reply is taken back and the
// raised mallets go down in silence. If no strike follows, the bowls answer
// again after the same pause.
function giveWay(){
  if(!answer)return
  withdraw(e=>e.note)
  answer=null;yielded=true
  respondAt=soundTime()+2
  cue('listen','Чаши слушают…')
}
function beginAnswer(pass,at){
  if(motifs[0]!==phrase)motifs=[phrase,...motifs].slice(0,3)
  const notes=getNotes(),deep=notes.indexOf(Math.min(...notes))
  answer={pass,start:at,next:0,...pass<3?
    {notes:reply(phrase.slice().sort((a,b)=>a.t-b.t),pass,prefs,units.length),rest:2.8+Math.min(2,pass)}:
    develop(motifs,pass,prefs,units.length,{deep,calm:!!answer?.calm})}
  yielded=false
  cue('answer','Чаши отвечают. Вступайте, когда захотите')
}
// One note of a practice or of a reply. A bowed one is a row of rubs.
function planNote(note,at){
  const {i,r,level,hold,hz=null}=note,angle=note.angle??units[i].bearing
  if(!hold){
    announce({at,note,begins:true,line:[0,i,0,hz,r,level,angle]})
    return
  }
  for(let dt=0;dt<hold;dt+=stride)announce({at:at+dt,note,begins:!dt,
    line:[0,i,1,hz,level*Math.min(1,.2+dt*1.8),.42,wrapAngle(angle+dt*circling)]})
}
// Called ahead of time: put everything due before `until` into the plan.
function feed(now,until){
  if(playing)feedTape(now,until)
  else if(mode==='together')feedReply(now,until)
  else if(practice)feedPractice(now,until)
}
// The page was frozen and everything still to come moves by this time.
function delay(late){
  for(const source of [playing,practice])if(source)source.base+=late
  if(answer)answer.start+=late
}
function feedReply(now,until){
  if(!phrase.length)return
  if(!answer){
    // Somebody is still holding the mallet, even if nothing sounds yet.
    if(contacts.size)respondAt=Math.max(respondAt,now+1)
    if(now<respondAt-rising/1000)return
    beginAnswer(0,Math.max(respondAt,now+.05))
  }
  for(;;){
    const {notes,pass}=answer
    while(answer.next<notes.length){
      const note=notes[answer.next],at=answer.start+note.at
      if(at>until)return
      planNote(note,at);answer.next++
    }
    const last=notes.at(-1),end=answer.start+(last?last.at+last.hold:0)+answer.rest
    if(pass<2||continuing){
      if(end>until)return
      beginAnswer(pass+1,end)
    }else{
      if(now>=end&&!plan.some(e=>e.note)){clearPartner();cue('turn','Ваша очередь')}
      return
    }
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
        const start=soundTime()+rising/1000
        units.forEach((u,i)=>announce({at:start+i*1.8,chime:true,begins:true,line:[0,i,0,null,.35,.7-i*.13,u.bearing]}))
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
$('saveSetup').onclick=async()=>{
  const saving=saveSetup()
  $('bowls').close()
  notice(await saving?'Чаши добавлены в «Сохранённое»':'Не удалось сохранить чаши на устройстве')
}
$('presence').onclick=()=>startPiece(4)
// Two boxes about a finished practice. The answers stay in this browser.
function askRating(id,parent,done){
  const answers=['Мне понравилось',pieces[id][4]].map(text=>{
    const label=el('label','',parent),box=el('input','',label)
    box.type='checkbox';el('span',text,label);return box
  })
  return button('Запомнить',()=>{
    // Another tab may have counted meanwhile.
    ratings=load('ratings',ratings)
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
  // The first mallet needs time to rise. In «Присутствии» the player leads.
  const base=soundTime()+(id===4?0:rising/1000)
  practice={id,short,custom,duration,base,paused:false,tape:newTape(),
    notes:writePiece(id,prefs,duration,dice(Math.random()*2**32)),queue:[]}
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
  holdBowls();brighten();showPractice();conduct(performance.now());keepTime();tellSystem()
}
function feedPractice(now,until){
  const s=practice
  if(s.paused||s.done)return
  for(;;){
    if(!s.queue.length){
      const {value}=s.notes.next()
      if(!value)return
      s.queue.push(value)
    }
    const at=s.base+s.queue[0].at
    if(at>until)return
    planNote(s.queue.shift(),at)
  }
}
function showPractice(){
  const s=practice
  if(s.paused||s.done)return
  const dt=clip(heardTime()-s.base,0,s.duration)
  // The time is up, but the last bowl is still ringing. Let it finish.
  if(dt===s.duration&&!units.some(u=>u.ringing(performance.now()))){finishPiece();return}
  $('elapsed').textContent=clock(dt)+' / '+(s.duration===Infinity?'∞':clock(s.duration))
  $('progress').value=dt/s.duration
}
function pausePiece(){
  const s=practice
  if(!s||s.done)return
  if(s.paused){
    unlock();keepTime()
    const time=soundTime(),[next]=s.queue
    s.base+=time-s.paused;s.paused=false
    // Leave the mallet time to rise for the next note.
    if(next)s.base+=Math.max(0,time+rising/1000-s.base-next.at)
  }else{
    // The notes that have not begun wait for the same place in the music.
    const waiting=withdraw(e=>e.note).map(e=>e.note).filter(note=>!note.begun)
    s.queue.unshift(...new Set(waiting))
    s.paused=soundTime()||.001;units.forEach(u=>u.damp())
  }
  holdBowls();tellSystem()
  $('pause').textContent=s.paused?'Продолжить':'Пауза';brighten()
}
$('pause').onclick=pausePiece
$('finish').onclick=()=>endPiece()
async function saveHeard(s){
  const t=s.tape
  if(!t.events.some(e=>e[2]!==2))return 'Сначала дайте чашам прозвучать'
  if(t.savedLength===t.events.length)return 'Уже сохранено. Откройте меню → «Сохранённое»'
  const track={name:pieces[s.id][0],model:t.model,notes:t.notes,shape:t.shape,events:t.events.slice(),ms:tapeLength(t.events)}
  if(!validTape(track))return 'Не удалось собрать запись'
  t.savedLength=t.events.length
  return await saveTrack(track)?'Запись в меню → «Сохранённое»':'Память заполнена. Скачайте запись из меню до закрытия вкладки'
}
$('savePiece').onclick=async()=>{if(practice)notice(await saveHeard(practice))}
// The clock has run out by itself.
function finishPiece(){
  const s=practice
  if(s.id!==1||s.short||document.querySelector('dialog[open]')){endPiece();return}
  // Someone may be falling asleep. Leave the scene dark and quiet and keep
  // the question until the next deliberate touch or the next visit.
  s.done=true
  save('pendingRating',s.id)
  $('elapsed').textContent=clock(s.duration)+' / '+clock(s.duration)
  tellSystem()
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
    const saveButton=button('Сохранить запись',async()=>{
      const saving=saveHeard(s)
      saveButton.remove()
      el('p',await saving,buttons,'sub')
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
  clearPartner();motifs=[]
  if(practice){practice=null;body.classList.remove('presence');brighten();tellSystem()}
  if(playing)stopPlayback()
}
// The space bar and «Тишина». A practice is paused, not lost.
function silence(){
  if(mode==='sessions')pausePiece()
  else hush()
}
$('hush').onclick=silence
// Tell the system what is playing, so that it can be paused from the lock
// screen where the browser supports that, and is not muted as an effect.
function tellSystem(){
  const title=practice?pieces[practice.id][0]:playing?.tape.name
  const {audioSession,mediaSession}=navigator
  if(audioSession)audioSession.type=title?'playback':'auto'
  if(!mediaSession)return
  mediaSession.metadata=title&&window.MediaMetadata?new MediaMetadata({title,artist:'Поющие чаши'}):null
  mediaSession.playbackState=!title?'none':practice?.paused||practice?.done?'paused':'playing'
}
for(const [action,fn] of Object.entries({
  play(){if(practice?.paused)pausePiece()},
  pause(){if(!practice)hush();else if(!practice.paused)pausePiece()},
  stop(){if(practice)endPiece();else hush()}
})){
  // An unknown action throws in older browsers.
  try{navigator.mediaSession?.setActionHandler(action,fn)}catch{}
}
studio={quiet,silence,event:musicEvent,giveWay,feed,delay,tick,scene:applyScene,
  busy:()=>!!recording||!!playing||!!practice&&!practice.paused&&!practice.done||phrase.length>0,
  shape:()=>playing?.tape.shape??shapeOf(prefs),
  model:()=>playing?voiceOf(playing.tape):defaultModel,
  legacy:()=>playing?.tape.events[0].length===6,
  blocked:()=>!!playing||mode==='sessions'&&(practice?.id!==4||!!practice.paused),
  noRub:()=>!!playing||mode==='sessions',
  background:()=>!!practice||!!playing||mode==='together'&&continuing||units.some(u=>u.locked)}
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
  clearTimeout(testing.timer)
  testing.voices.forEach(v=>v.stop());testing=null
}
function audition(j,sign,btn){
  endTest();unlock()
  const p=neutral.slice();p[j]=sign
  const voices=shifted([144,216,288],p).map((f,i)=>new Bronze(room,f,i,{...soundProfile(),...shapeOf(p),count:1}))
  const start=room.soon+.02
  for(const b of btn.parentNode.children)pressed(b,b===btn)
  if(j===3&&sign===1)for(let dt=0;dt<2.5;dt+=stride)voices[0].rub(.57,.47,undefined,start+dt)
  else (j===4?[0,2+sign*.65,4+sign*1.3]:[0]).forEach((dt,k)=>voices[k].hit(.76,.72,undefined,start+dt))
  testing={voices,timer:setTimeout(()=>{endTest();pressed(btn,false)},9000)}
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
  return {model:defaultModel,notes:getNotes(),shape:shapeOf(prefs),start:soundTime(),events:[],last:[],hits:0}
}
function capture(tape,elapsed,u,kind,a,b,angle=u.pose.target){
  let ms=Math.max(0,Math.round(elapsed*1000))
  // A strike is due a few ms ahead. The hand that damps it comes after it.
  if(kind===2)ms=Math.max(ms,tape.events.at(-1)?.[0]??0)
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
  // Two bowls can be reported a frame apart in the wrong order.
  let place=tape.events.length
  while(place&&tape.events[place-1][0]>ms)place--
  tape.events.splice(place,0,[ms,u.i,kind,+values[u.i].toFixed(4),+a.toFixed(3),+b.toFixed(3),
    +wrapAngle(angle).toFixed(4),settings.amount,settings.tool,settings.place])
}
// The list changes at once. The promise tells whether the device keeps it.
const store=new Store((list,outside)=>{
  tracks=list
  // Another tab has saved or deleted something while the list is on the screen.
  if(!outside||!panel.open||$('panelTitle').textContent!==libraryTitle)return
  const at=panel.scrollTop
  openLibrary();panel.scrollTop=at
})
const saveTrack=t=>store.save(t)
async function endTape(open){
  const t=recording
  if(!t)return
  for(const u of units)u.lift()
  recording=null;setLock(false)
  $('stopRecord').querySelector('span').textContent='Стоп'
  if(!t.events.some(e=>e[2]!==2)){notice('Запись пуста. Попробуйте ударить по чаше');return}
  const tape={name:'Импровизация '+new Date().toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'}),
    model:t.model,events:t.events,shape:t.shape,notes:t.notes,
    ms:tapeLength(t.events,(soundTime()-t.start)*1000)}
  const saving=saveTrack(tape)
  if(open){hush();openLibrary()}
  const ok=await saving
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
  setLock(true)
  notice('Идёт запись · до 3 минут')
}
function stopPlayback(){
  const before=playing?.before
  playing=null;room.use(defaultModel);setLock(false);holdBowls()
  guide.setAttribute('aria-live','polite')
  if(before)recallSpace(before)
  $('record').hidden=false
  body.classList.remove('playing')
  if(mode==='play')guide.innerHTML=originalGuide
  tellSystem()
}
function startPlayback(tape,loop=false){
  const problem=tapeProblem(tape)
  if(problem){notice(problem);return}
  panel.close();unlock();switchMode('play');setNotes(tape.notes)
  room.use(voiceOf(tape))
  playing={tape,loop,base:soundTime()+rising/1000,next:0,rubs:[],before:{...settings}}
  const [, , , , , , ,amount,tool,place]=tape.events[0]
  if(amount!==undefined)recallSpace({amount,tool,place})
  else room.space(-1)
  body.classList.add('playing')
  setLock(true);holdBowls();$('record').hidden=true
  // The guide becomes a running clock. Do not read it out every second.
  guide.setAttribute('aria-live','off')
  showTape();conduct(performance.now());keepTime();tellSystem()
}
function feedTape(now,until){
  const p=playing,{events,ms}=p.tape
  for(;;){
    const line=events[p.next],at=p.base+(line?line[0]:ms)/1000
    if(at>until)return
    if(line){
      const [time,i,kind]=line
      const begins=kind===0||kind===1&&!(time-p.rubs[i]<300)
      if(kind===1)p.rubs[i]=time
      announce({at,line,begins})
      p.next++
    }else{
      if(!p.loop)return
      // End every round as an export does and go straight to the next.
      for(const u of units)announce({at:Math.max(now,at-.28),line:[ms,u.i,2,null,0,0]})
      p.base+=ms/1000;p.next=0;p.rubs=[]
    }
  }
}
function showTape(){
  const {tape,loop,base}=playing,whole=tape.ms/1000
  let dt=heardTime()-base
  if(dt>=whole&&!loop){hush();return}
  // The next round is planned before the last one is over.
  if(loop&&dt<-rising/1000)dt+=whole
  const line=(loop?'∞  ':'')+tape.name+' · '+clock(dt)+' / '+clock(whole)
  if(guide.textContent!==line)guide.textContent=line
}
// Water, mallet and place of a tape. Its sound has already been planned.
function applyScene([,,,,,,,amount,tool,place]){
  if(!playing)return
  if(settings.place!==place)space(place)
  if(settings.tool!==tool)chooseTool(tool)
  if(settings.amount!==amount)setLevel(amount)
}
const libraryTitle='Сохранённое'
function openLibrary(){
  if(recording){endTape(true);return}
  if(mode==='sessions')switchMode('play')
  if(playing)hush()
  show(libraryTitle)
  const notes=getNotes()
  button('Сохранить чаши · '+notes.map(hzText).join(' · ')+' Гц',async()=>{
    const saving=saveSetup();openLibrary()
    if(!await saving)el('p','Не удалось сохранить строй на устройстве')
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
      button('Сохранить',async()=>{
        const saving=store.rename(track,field.value.trim()||track.name);openLibrary()
        if(!await saving)el('p','Изменения действуют только в этой вкладке')
      },edit,'primary')
      button('Назад',openLibrary,edit)
      const remove=button('Удалить',()=>{
        remove.textContent='Удалить навсегда?'
        remove.onclick=async()=>{
          const removing=store.remove(track);openLibrary()
          if(!await removing)el('p','Не удалось удалить запись. После перезагрузки она появится снова')
        }
      },edit)
    },bar)
  }
  el('p','Хранится только в этом браузере. В архив войдут все записи и чаши, «Подбор на слух» и оценки практик.',content,'sub')
  const bar=row()
  button('Экспорт архива',()=>download(new Blob([writeArchive({tracks,ear:prefs,ratings})],{type:'application/json'}),
    'singing-bowls-'+new Date().toISOString().slice(0,10)+'.json'),bar)
  button('Импорт архива',()=>{
    const field=document.createElement('input')
    field.type='file';field.accept='.json,application/json'
    field.onchange=async()=>{
      const [file]=field.files
      if(!file)return
      const words=await bringArchive(await file.text())
      openLibrary();content.prepend(el('p',words,content,'report'))
    }
    field.click()
  },bar)
}
$('library').onclick=openLibrary
// Returns what has come of it, in words.
async function bringArchive(text){
  ratings=load('ratings',ratings)
  const found=readArchive(text,{tracks,ear:prefs,ratings})
  if(found.problem)return found.problem
  let kept=!found.rows.length||await store.bring(found.rows)
  if(found.takesEar){prefs=found.ear;kept=save('ear',prefs)&&kept}
  if(found.takesRatings){ratings=found.ratings;kept=save('ratings',ratings)&&kept}
  return found.report+(kept?'':'. Память браузера недоступна или заполнена, всё это останется только до закрытия вкладки')
}
function share(track){
  const tape=contentOf(track)
  show('Поделиться музыкой')
  el('p','Открытка открывается в браузере без интернета. В ней только эта пьеса и маленький проигрыватель. WAV можно отправить как обычный звук.')
  const bar=row()
  button('Скачать открытку',()=>download(postcard(tape),'bowls.html'),bar,'primary')
  const wav=button('Скачать WAV',async()=>{
    wav.disabled=true;wav.textContent='Готовлю звук…'
    try{download(await wavFile(tape,part=>{wav.textContent='Готовлю звук… '+Math.round(100*part)+' %'}),'bowls.wav')}
    catch{el('p','Браузеру не удалось собрать WAV. Попробуйте скачать открытку.',bar)}
    finally{wav.textContent='Скачать WAV';wav.disabled=false}
  },bar)
  if(/^https?:$/.test(location.protocol))writeLink(tape).then(text=>{
    const url=location.href.split('#')[0]+'#music='+text
    if(url.length<=8000)button('Скопировать ссылку',async()=>{
      try{await navigator.clipboard.writeText(url);el('p','Ссылка скопирована',bar)}
      catch{const field=el('input','',bar);field.type='text';field.value=url;field.select()}
    },bar)
  })
  button('К записям',openLibrary)
}
// A link can also be opened in a tab where the instrument already runs.
async function openLink(){
  const {hash}=location,text=hash.slice(7)
  if(!hash.startsWith('#music=')||hash.length>8000)return
  try{
    const packed=text.startsWith(linkMark)
    if(packed&&!globalThis.DecompressionStream){notice('Для этой ссылки нужен более новый браузер');return}
    const t=packed?await readLink(text):JSON.parse(decodeURIComponent(text))
    if(hash!==location.hash)return
    const problem=tapeProblem(t)
    if(problem){notice(problem);return}
    t.name=String(t.name||'Музыкальная открытка').slice(0,52)
    endTest();show(t.name)
    button('Слушать',()=>startPlayback(t),content,'primary')
  }catch{notice('Ссылка повреждена')}
}
openLink()
window.addEventListener('hashchange',openLink)
// Called about ten times a second while something is going on.
function tick(){
  if(recording){
    const dt=heardTime()-recording.start
    $('stopRecord').querySelector('span').textContent='Стоп '+clock(dt)
    if(dt>=180)endTape(false)
  }
  if(playing)showTape()
  else if(practice){showPractice();shade()}
}
