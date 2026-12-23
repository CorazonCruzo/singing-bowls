// Saved recordings and bowls. They live in IndexedDB, one row each, so two open
// tabs never write over each other. Where IndexedDB is missing or refuses to
// open, as on some file:// pages, the same rows stay in localStorage. Nothing
// here asks for a permission.
const shelfKey='bowls2.tracks'
const newestFirst=(a,b)=>b.added-a.added
// A short fingerprint of a text, 53 bits.
function printOf(text){
  let a=0xdeadbeef,b=0x41c6ce57
  for(let i=0;i<text.length;i++){
    const c=text.charCodeAt(i)
    a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677)
  }
  a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909)
  b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909)
  return (4294967296*(2097151&b)+(a>>>0)).toString(36)
}
const newId=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10)
// Older versions kept a plain list, the newest first. Every tab gives its rows
// the same names, so they can be carried over only once.
function named(list){
  const seen={}
  return (Array.isArray(list)?list:[]).filter(t=>t&&Array.isArray(t.notes)).map((t,i)=>{
    if(t.id)return t
    const id='old-'+printOf(JSON.stringify(t)),n=seen[id]=(seen[id]??0)+1
    return {...t,id:n>1?id+'-'+n:id,added:-i}
  })
}
// A change names a row and tells what becomes of it: `make` receives the row as
// it is at that moment, or nothing, and returns the new one, or nothing.
function changed(list,edits){
  const rows=new Map(list.map(t=>[t.id,t]))
  for(const {id,make} of edits){
    const next=make(rows.get(id))
    if(next)rows.set(id,next)
    else rows.delete(id)
  }
  return [...rows.values()].sort(newestFirst)
}

class SimpleShelf{
  constructor(disk){this.disk=disk}
  all(){
    try{return named(JSON.parse(this.disk.getItem(shelfKey))).sort(newestFirst)}
    catch{return []}
  }
  // Read again just before writing: another tab may have added a row.
  change(edits){this.disk.setItem(shelfKey,JSON.stringify(changed(this.all(),edits)))}
  again(){throw Error('There is no other shelf')}
}

const asked=request=>new Promise((ok,fail)=>{
  request.onsuccess=()=>ok(request.result);request.onerror=()=>fail(request.error)
})
const finished=tx=>new Promise((ok,fail)=>{
  tx.oncomplete=()=>ok();tx.onabort=tx.onerror=()=>fail(tx.error??Error('aborted'))
})
class DeepShelf{
  static async open(factory){
    const request=factory.open('bowls2',1),shelf=Object.assign(new DeepShelf(),{factory})
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('tracks',{keyPath:'id'})
      request.result.createObjectStore('carried',{keyPath:'id'})
    }
    // Some browsers never answer. The simple shelf is better than none.
    let timer
    const late=new Promise((_,fail)=>{timer=setTimeout(()=>fail(Error('IndexedDB is silent')),4000)})
    try{shelf.db=await Promise.race([asked(request),late])}
    finally{clearTimeout(timer)}
    // Let a newer version in another tab change the tables.
    shelf.db.onversionchange=()=>shelf.db.close()
    return shelf
  }
  // A long sleep or a cleaning of the browser can break the connection.
  again(){
    this.db.close()
    return DeepShelf.open(this.factory)
  }
  // Bring the rows of localStorage here, each of them once. The list itself
  // stays where it was. A row deleted here later does not come back, and rows
  // saved while IndexedDB was out of order still find their way. Returns those
  // for which there was no room.
  async carry(rows){
    if(!rows.length)return []
    const fresh=[]
    const tx=this.db.transaction(['tracks','carried'],'readwrite'),done=finished(tx)
    const tracks=tx.objectStore('tracks'),carried=tx.objectStore('carried')
    for(const row of rows)carried.get(row.id).onsuccess=e=>{
      if(e.target.result)return
      fresh.push(row);carried.put({id:row.id});tracks.put(row)
    }
    return done.then(()=>[],()=>fresh)
  }
  async all(){
    return (await asked(this.db.transaction('tracks').objectStore('tracks').getAll())).sort(newestFirst)
  }
  change(edits){
    const tx=this.db.transaction('tracks','readwrite'),done=finished(tx),tracks=tx.objectStore('tracks')
    for(const {id,make} of edits)tracks.get(id).onsuccess=e=>{
      const next=make(e.target.result)
      if(next)tracks.put(next)
      else tracks.delete(id)
    }
    return done
  }
}

// The list as this tab sees it. A change shows at once. If the device refuses
// to keep it, it stays valid until the tab is closed. `tell` receives the list,
// and whether the news came from outside.
class Store{
  constructor(tell){
    this.tell=tell;this.list=[];this.stored=[];this.loose=[]
    // Even to look at them can be forbidden.
    let disk,factory
    try{disk=globalThis.localStorage}catch{}
    try{factory=globalThis.indexedDB}catch{}
    const simple=new SimpleShelf(disk)
    const settle=(shelf,rows)=>{this.shelf=shelf;this.stored=rows;this.show(true)}
    this.ready=Promise.resolve()
    if(factory)this.ready=DeepShelf.open(factory).then(async shelf=>{
      const left=await shelf.carry(simple.all())
      this.loose.push(...left.map(row=>({id:row.id,make:old=>old??row})))
      settle(shelf,await shelf.all())
    }).catch(()=>settle(simple,simple.all()))
    else settle(simple,simple.all())
    try{
      this.channel=new BroadcastChannel('bowls2')
      this.channel.onmessage=()=>this.refresh()
    }catch{}
    globalThis.window?.addEventListener('storage',e=>{if(e.key===shelfKey||e.key===null)this.refresh()})
  }
  show(outside=false){
    // Until IndexedDB has opened there is nothing to show but new changes.
    this.list=changed(this.stored,this.loose)
    this.tell(this.list,outside)
  }
  async refresh(){
    await this.ready
    try{this.stored=await this.shelf.all()}catch{return}
    this.show(true)
  }
  // Returns whether the device keeps the change.
  async change(...edits){
    this.loose.push(...edits);this.show()
    await this.ready
    try{
      try{await this.shelf.change(edits)}
      catch{
        this.shelf=await this.shelf.again()
        await this.shelf.change(edits)
      }
    }catch{return false}
    this.loose=this.loose.filter(e=>!edits.includes(e))
    this.stored=changed(this.stored,edits)
    this.channel?.postMessage('changed')
    return true
  }
  save(track){
    const row={...track,id:newId(),added:Math.max(Date.now(),1+(this.list[0]?.added??0))}
    return this.change({id:row.id,make:()=>row})
  }
  // A row that another tab has deleted meanwhile stays deleted.
  rename({id},name){return this.change({id,make:row=>row&&{...row,name}})}
  remove({id}){return this.change({id,make:()=>null})}
  bring(rows){return this.change(...rows.map(row=>({id:row.id,make:old=>old??row})))}
}

// What a recording or a set of bowls consists of, without its place on the
// shelf and without anything unknown.
const habits=['place','amount','tool','cinema','daytime','motion','height']
function contentOf(t){
  const name=String(t.name??'').slice(0,52)||'Без названия',{notes}=t
  if(t.events){
    const {rich,pulse}=t.shape??{}
    return {name,...t.model===undefined?{}:{model:t.model},notes,shape:{rich,pulse},ms:t.ms,events:t.events}
  }
  return {name,notes,locked:notes.map((_,i)=>!!t.locked?.[i]),
    space:Object.fromEntries(habits.filter(k=>t.space?.[k]!==undefined).map(k=>[k,t.space[k]]))}
}
// The same music under another name is the same.
const musicOf=t=>printOf(JSON.stringify({...contentOf(t),name:''}))
function trackProblem(t){
  if(t?.events)return tapeProblem(t)
  const fine=t&&Array.isArray(t.notes)&&[1,2,3].includes(t.notes.length)&&t.notes.every(f=>Number.isFinite(f)&&f>=60&&f<=1100)
  return fine?'':'Чаши повреждены'
}

// Everything the player has made, in one file.
const archiveFormat='singing-bowls.archive',archiveVersion=1
function writeArchive({tracks,ear,ratings}){
  return JSON.stringify({format:archiveFormat,version:archiveVersion,saved:new Date().toISOString(),ear,ratings,
    tracks:tracks.map(t=>({id:t.id,added:t.added,...contentOf(t)}))})
}
// Join a file with what is already here. Returns the new rows, the settings
// after joining and the words for the player, or a problem in words.
function readArchive(text,{tracks,ear,ratings}){
  let file
  try{file=JSON.parse(text)}catch{}
  if(file?.format!==archiveFormat||!Number.isInteger(file.version)||!Array.isArray(file.tracks))return {problem:'Это не архив «Поющих чаш»'}
  if(file.version>archiveVersion)return {problem:'Архив сделан в более новой версии. Обновите «Поющие чаши», чтобы его открыть'}
  const ids=new Set(tracks.map(t=>t.id)),music=new Set(tracks.map(musicOf)),rows=[]
  let known=0,broken=0,newer=0
  for(const t of file.tracks){
    const problem=trackProblem(t)
    if(problem){
      if(/новой версии/.test(problem))newer++
      else broken++
      continue
    }
    const id=typeof t.id==='string'&&t.id&&t.id.length<80?t.id:newId()
    if(ids.has(id)||music.has(musicOf(t))){known++;continue}
    // Two rows of the file with the same music were two rows on its shelf.
    ids.add(id)
    rows.push({...contentOf(t),id,added:Number.isFinite(t.added)?t.added:Date.now()})
  }
  // The ear that has already chosen here is right. Of two counts of the same
  // practice the longer one stays: adding them up would count twice.
  const chosen=list=>Array.isArray(list)&&list.length===5&&list.every(v=>[-1,0,1].includes(v))&&list.some(Boolean)
  const takesEar=!chosen(ear)&&chosen(file.ear),merged={...ratings}
  let takesRatings=0
  for(const [id,r] of Object.entries(file.ratings??{})){
    const counts=Object.fromEntries(['attempts','success','liked','relaxed','total'].filter(k=>Number.isInteger(r?.[k])&&r[k]>=0).map(k=>[k,r[k]]))
    const size=x=>(x?.attempts??0)+(x?.total??0)
    if(!/^\d$/.test(id)||size(counts)<=size(merged[id]))continue
    merged[id]={liked:0,...counts};takesRatings++
  }
  const report=[rows.length?'Добавлено: '+rows.length:'Новых записей нет']
  if(known)report.push('Уже были здесь: '+known)
  if(broken)report.push('Повреждены: '+broken)
  if(newer)report.push('Из более новой версии: '+newer)
  if(takesEar)report.push('Восстановлен «Подбор на слух»')
  if(takesRatings)report.push('Восстановлены оценки практик')
  return {rows,ear:takesEar?file.ear:ear,ratings:merged,takesEar,takesRatings,report:report.join('. ')}
}
