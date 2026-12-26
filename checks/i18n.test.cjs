// No browser, dependencies or audio device. Exercise real UI and player code.
'use strict'
const assert = require('node:assert/strict')
const vm = require('node:vm')
const {instrument, read} = require('./instrument.cjs')
const codes = ['en','ru','es','de','fr','pt','ja','zh','el']
const solfege = {
  ru:'До Ре Ми Фа Соль Ля Си', es:'Do Re Mi Fa Sol La Si', fr:'Do Ré Mi Fa Sol La Si',
  pt:'Dó Ré Mi Fá Sol Lá Si', el:'Ντο Ρε Μι Φα Σολ Λα Σι', de:'C D E F G A H'
}
const {languages,copies} = vm.runInNewContext(read('i18n.js')+';({languages,copies})')
const keys = Object.keys(copies.en).sort()
assert.deepEqual(Object.keys(languages), codes)
assert.equal(keys.length, 276)
const placeholders = text => text.match(/\{\d+\}/g)?.sort() || []
const russian = /\p{Script=Cyrillic}/u
for(const file of ['index.html','lab/controls.html','lab/build.py','studio.css','style.css']){
  const source = read(file)
  for(const [tag] of source.matchAll(/<button [^>]*data-label="close"[^>]*>/g))assert(tag.includes('class="close"'),tag)
  assert(!russian.test(source),file)
  for(const [,key] of source.matchAll(/data-(?:i18n|title|label)="(\w+)"/g))
    assert(keys.includes(key), file+' '+key)
}
for(const file of ['bowl','pointer','scores','tape','store','controls','studio','lab/study']){
  const source = read(file+'.js').replace(/\/\/[^\n]*/g,'')
  assert(!russian.test(source),file)
  for(const [,key] of source.matchAll(/\btr\('([a-zA-Z0-9]+)'[,)]/g))
    assert(keys.includes(key),file+' '+key)
}
for(const file of ['dist/singing-bowls.html','dist/echo.html']){
  const page=read(file)
  assert(page.includes(read('i18n.js')))
  assert(!/<script src=|<link rel="stylesheet"/.test(page))
  if(file.includes('echo')){
    assert(page.includes(read('lab/study.js')))
    assert(page.includes(read('lab/controls.html')))
  }
}

// Forced > explicit choice > preferred languages in order > language > English.
const detect = options => instrument(options).run('lang')
const storage = {'bowls2.lang':'pt-BR'}
assert.equal(detect(), 'en')
assert.equal(detect({navigator:{language:'ru-RU'}}), 'ru')
assert.equal(detect({navigator:{languages:['it','es-MX'],language:'fr'}}), 'es')
assert.equal(detect({navigator:{languages:['uk'],language:'zh-TW'}}), 'zh')
assert.equal(detect({storage,search:'?lang=it',navigator:{language:'el'}}),'pt')
assert.equal(detect({storage,search:'?lang=ZH-Hant-TW'}),'zh')
assert.equal(detect({storage:{'bowls2.lang':'constructor'},search:'?lang=__proto__'}),'en')
assert.equal(storage['bowls2.lang'],'pt-BR')
const denied = instrument({protocol:'file:',search:'?lang=ru'})
assert.equal(denied.run(`
  localStorage.getItem=localStorage.setItem=()=>{throw Error('denied')}
  globalThis.history={calls:0,replaceState(){this.calls++}}
  setLanguage('el');lang+history.calls+detectLanguage()
`),'el0ru')
const web = instrument({search:'?other=1&lang=de',hash:'#music=keep'})
assert.equal(web.run(`
  globalThis.history={replaceState(_,title,url){this.url=String(url)}}
  setLanguage('fr');history.url
`),'http://localhost/?other=1&lang=fr#music=keep')

const tape = {name:'A </script> & B',notes:[144],ms:900,shape:{rich:1,pulse:1},events:[[0,0,0,144,.8,.55]]}
const main = instrument()
const {run} = main
run(`globalThis.testTape=${JSON.stringify(tape)};units[0].hit(.7);globalThis.live=units[0].synth`)
const archive = run(`writeArchive({tracks:[testTape],ear:[1,0,0,0,0],ratings:{0:{liked:1,attempts:1}}})`)
let biggest=0
for(const code of codes){
  const copy=copies[code],notes=(solfege[code]||'C D E F G A B').split(' ')
  assert.deepEqual(Object.keys(copy).sort(), keys,code)
  for(const key of keys){
    const text=copy[key]
    assert.equal(typeof text,'string',code+' '+key)
    assert(text.trim()&&!text.includes('undefined'),code+' '+key)
    if(code!=='ru')assert(!russian.test(text),code+' '+key)
    assert.deepEqual(placeholders(text),placeholders(copies.en[key]),code+' '+key)
    if(key.endsWith('Pref'))assert.equal(text.split(' / ').length,3)
    if(/^help\d+$/.test(key))assert(/^[^。.]+[.。].+/.test(text))
  }
  run(`setLanguage('${code}')`)
  assert.equal(main.storage['bowls2.lang'],code)
  assert(run('units[0].synth===live'))
  assert.equal(copy.hz,code==='ru'?'Гц':'Hz')
  const scale=notes.flatMap((n,i)=>[2,6].includes(i)?[n]:[n,n+'♯'])
  const ladder=run('ladder.map(n=>n.name)')
  for(let i=0;i<49;i++)assert.equal(ladder[i],scale[i%12]+'₂₃₄₅₆'[Math.floor(i/12)])
  assert.equal(run('hzText(1024.256)'),(1024.26).toLocaleString(code,{useGrouping:false}))
  assert(run('units[0].btn.ariaLabel.includes(tr("hz"))&&units[0].tuning.title.startsWith(tr("tune"))'))
  const chords=run('chords'),pieces=run('pieces')
  assert.equal(chords.length,10)
  assert.equal(pieces.length,7)
  chords.forEach(([name,,info],i)=>assert.deepEqual([name,info],[copy['chord'+i],copy['chordInfo'+i]]))
  pieces.forEach(([name,,,info,goal],i)=>assert.deepEqual([name,info,goal],[copy['piece'+i],copy['pieceInfo'+i],copy['goal'+i]]))
  const readFile=run('text=>readArchive(text,{tracks:[],ear:[],ratings:{}})')
  assert.equal(readFile('bad').problem,copy.badArchive)
  const data=JSON.parse(archive)
  assert.equal(readFile(JSON.stringify({...data,version:2})).problem,copy.newArchive)
  data.tracks.push({...tape,model:7},{...tape,ms:0})
  const report=readFile(JSON.stringify(data)).report
  for(const key of ['added','broken','newer','restoredEar','restoredRatings'])
    assert(report.includes(copy[key].replace('{0}',1)),code+' '+key)
  assert.equal(run('trackProblem({})'),copy.badBowls)
  assert.equal(run('contentOf({notes:[200]}).name'),copy.untitled)
  assert.equal(run('tapeProblem({...testTape,model:3})'),copy.newTape)
  assert.equal(run('tapeProblem({})'),copy.badTape)
  const card=run('postcard(testTape).parts.join("")')
  biggest=Math.max(biggest,Buffer.byteLength(card))
  assert(card.includes('<html lang="'+code+'">')&&card.includes('A &lt;/script&gt; &amp; B'))
  assert(!card.includes('const copies=')&&!card.includes('localStorage'))
  assert(card.includes('<button>'+copy.listen+'</button>')&&card.includes('aria-label="'+copy.volume+'"'))
  const js=/<script>([\s\S]*?)\nplayCard\(/.exec(card)[1]
  const player=vm.runInNewContext(js+';({words,tapeProblem})')
  assert.equal(player.tapeProblem(tape),'')
  assert.equal(player.tapeProblem({...tape,model:3}),copy.newTape)
  assert.equal(player.tapeProblem(null),copy.badTape)
  for(const key of ['app','listen','preparing','hush','again','retry','volume'])assert.equal(player.words[key],copy[key])
  assert.equal(run(`writeArchive({tracks:[testTape],ear:[1,0,0,0,0],ratings:{0:{liked:1,attempts:1}}})`).replace(/"saved":"[^"]*"/,''),archive.replace(/"saved":"[^"]*"/,''))
}
assert(biggest<50000)
run("switchMode('together');cue('answer','answer');setLanguage('ja')")
assert.equal(run('guide.textContent'),copies.ja.answer)
run("startPiece(0);pausePiece();globalThis.same=practice;setLanguage('fr')")
assert(run('practice===same&&practice.paused'))
assert.equal(main.$('pause').textContent,copies.fr.resume)
assert.equal(run('guide.textContent'),copies.fr.pieceInfo0)
run("choosePiece();setLanguage('pt')")
assert.equal(main.$('panelTitle').textContent,copies.pt.feel)
assert(main.$('content').textContent.includes(copies.pt.piece1))
run("testStep(2,neutral.slice());setLanguage('el')")
assert(main.$('content').find('▷  Α'))
assert(main.$('content').find('▷  Β'))

// Execute the study on a tiny stage. A language change must preserve the blind
// assignment, the selected example and the timers of an unfinished phrase.
const nodes={}, get=id=>nodes[id]??={append(){},setAttribute(){}}
const lab=vm.createContext({
  document:{getElementById:id=>id==='instructions'?null:get(id),createElement:()=>({}),documentElement:{},querySelectorAll:()=>[]},
  $:get,values:[],Unit:class{btn={};damp(){}hit(){}},terrace:{init(){}},layout(){},
  translateBowls(){},volume(){},unlock(){},setTimeout(){return 1},clearTimeout(){},performance
})
vm.runInContext(read('i18n.js')+';let units;'+read('lab/study.js')+';play("a")',lab)
const fixed=vm.runInContext('fixed',lab)
for(const code of codes){
  get('language').value=code
  get('language').onchange()
  const copy=copies[code]
  assert.equal(get('hint').textContent,copy.nowPlaying.replace('{0}',copy.ab[0]))
  assert(vm.runInContext('mode==="a"&&timers.length===10',lab))
  assert.equal(vm.runInContext('fixed',lab),fixed)
}
get('reveal').onclick()
for(const code of codes){
  vm.runInContext(`setLanguage('${code}')`,lab)
  const {difference,ab}=copies[code]
  assert.equal(get('hint').textContent,difference.replace('{0}',ab[+(fixed==='b')]).replace('{1}',ab[+(fixed==='a')]))
}
console.log(`OK: ${codes.length} locales × ${keys.length} keys, detection, live labels, notes, scores, archives, cards (max ${biggest} bytes), both builds and A/B study`)
