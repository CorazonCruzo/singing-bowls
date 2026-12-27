'use strict'
// Everything the bowls do without a hand: a practice, a reply, a tape, a
// locked bowl. Each step is one line of a tape with a time on the audio clock.
// The mallet starts to rise first, then the sound is handed to the audio
// device, and the contact is seen and written down at the moment it is heard.
// A busy page can be late with the picture but not with the music.
const rising=600                 // ms from the first movement to the contact
const booking=.4                 // s of sound the device always has in hand
const longest=75,crowd=32        // a hidden page: seconds and notes
const limit=2600                 // lines, enough for three singing bowls
const stride=.09                 // s between the rubs of steady singing
const circling=1.65              // rad/s of an unattended mallet
const plan=[]

// {at, line, note, ...}. `begins` marks a strike or the first rub of a song.
function announce(entry){
  let i=plan.length
  while(i&&plan[i-1].at>entry.at)i--
  plan.splice(i,0,entry)
  keepTime()
}
// How far ahead sound is booked. Timers of a hidden page may sleep for a
// minute, so give the device much more, within reason.
const reach=()=>document.hidden?longest:booking
// Take back what has not been heard yet, all of it or a part. Entries that
// the device has already begun are finished as played. Returns the rest.
function withdraw(which=()=>true){
  if(!room)return []
  const now=room.ctx.currentTime,t=performance.now()
  const gone=[],begun=[]
  for(const entry of plan.splice(0)){
    if(!which(entry))plan.push(entry)
    else if(entry.booked&&entry.at<=now)begun.push(entry)
    else gone.push(entry)
  }
  for(const entry of begun)contact(entry,t)
  for(const u of units){
    if(!gone.some(e=>e.line[1]===u.i))continue
    const booked=gone.filter(e=>e.booked&&e.line[1]===u.i)
    for(const e of booked)if(e.line[2]===0)u.synth?.cancel(e.voice,now)
    if(booked.some(e=>e.line[2]===1)){
      // Another source may still be singing on the same bowl. Book it anew.
      u.synth?.cut(now)
      for(const e of plan)if(e.at>now&&e.line[1]===u.i&&e.line[2]===1)e.booked=false
    }
    u.pose.lower(t)
  }
  if(gone.length)wake()
  return gone
}
function book(entry,now){
  const {line}=entry
  entry.booked=true
  entry.at=Math.max(entry.at,now+.006)
  entry.voice=perform(room,units.map(u=>u.voice()),line,entry.at)
  // A practice leaves the note to the bowl. Keep the one that sounds.
  line[3]||=units[line[1]].synth.f
}
function contact(entry,t){
  const {line}=entry,[,i,kind,f,a,b]=line,u=units[i]
  if(entry.note)entry.note.begun=true
  if(line.length===10)studio?.scene(line)
  if(values[i]!==f)u.name(f)
  if(kind===0){
    if(!u.pose.grip&&!uiOpen()){
      u.pose.aim(u.bearingOf(entry),t)
      // Start the impulse here. Otherwise advance() immediately counts
      // the whole previous frame as part of the rebound.
      u.pose.land(t)
    }
    u.knock(a,b,entry.voice,false,true)
  }
  if(kind===1)u.glide(a,b,entry)
  if(kind===2){
    u.pose.lower(t)
    studio?.event(u,2,0,0,true,entry.at)
  }
  if(kind===3)u.pose.lower(t)
}
// Called on every frame and by a timer while anything is planned.
function conduct(t){
  if(!room||room.ctx.state!=='running')return
  const {clock,ctx}=room,now=ctx.currentTime
  clock.sample(t)
  const until=now+Math.max(reach(),rising/1000+.15)
  studio?.feed(now,until)
  for(const u of units)u.hum(now,until)
  // A page that froze for longer than the booked sound goes on from the place
  // where the music stopped. Nothing is skipped or played in one heap.
  const next=plan.find(e=>!e.booked),late=next?.at<now?now+.05-next.at:0
  if(late){
    for(const e of plan)if(!e.booked)e.at+=late
    for(const u of units)if(u.drone)u.drone.at+=late
    studio?.delay(late)
  }
  let notes=0
  for(const [i,entry] of plan.entries()){
    if(entry.at>now+reach()||i>=limit||(notes+=entry.begins?1:0)>crowd)break
    if(!entry.booked)book(entry,now)
  }
  const heard=clock.audioAt(t)
  while(plan[0]?.booked&&plan[0].at<=heard)contact(plan.shift(),t)
  if(!document.hidden&&plan.length&&!uiOpen())for(const u of units)u.expect(plan.find(e=>e.line[1]===u.i&&e.line[2]<2),t)
  // Between two animation frames the audio clock keeps running. Bring
  // the normal housekeeping tick forward for a booked impact. Recheck
  // the clock above when it fires, since the output latency can change.
  if(!document.hidden)for(const e of plan){
    if(!e.booked||e.at>heard+.1)break
    if(e.line[2]===0){keepTime(clock.perfAt(e.at));break}
  }
}
let beat=0,beatAt
function keepTime(at=performance.now()+100){
  if(beat){
    if(at>=beatAt-1)return
    clearTimeout(beat)
  }
  beatAt=at
  beat=setTimeout(()=>{
    beat=0
    const t=performance.now()
    conduct(t)
    studio?.tick()
    if(plan.length||units.some(u=>u.locked||u.key)||studio?.busy())keepTime()
  },Math.max(1,Math.ceil(at-performance.now())))
}
