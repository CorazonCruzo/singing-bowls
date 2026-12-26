// Run with node checks/score.test.cjs. No packages or audio device required.
const fs=require('node:fs')
const vm=require('node:vm')
const path=require('node:path')
const assert=require('node:assert/strict')
const {pieces,score,reply,shifted,chords}=vm.runInNewContext(
  fs.readFileSync(path.join(__dirname,'..','i18n.js'),'utf8')+';\n'+
  fs.readFileSync(path.join(__dirname,'..','scores.js'),'utf8')+
  '\n;({pieces,score,reply,shifted,chords})')
for(const setting of [-1,0,1]){
  const prefs=Array(5).fill(setting)
  for(const [id,[name,duration,chord]] of pieces.entries()){
    if(id===4)continue // Manual only
    for(const seconds of [30,180,duration,1800]){
      const generate=score(id,prefs)
      const notes=shifted(chords[chord][1],prefs)
      let t=0,count=0,prev=0
      while(t<Math.min(seconds,1800)){
        const step=generate(t,seconds)
        if(!step)break
        const {i,gap,hz,r,level,hold}=step
        const f=hz??notes[i]
        assert(f>=60&&f<=1100,name)
        assert(gap>0&&hold>=0&&hold<gap&&level>0&&level<=1&&r>=0&&r<=1,name)
        if(id===0)assert(gap>prev)
        if(id===1&&t>seconds*.65)assert.equal(i,0)
        prev=gap;t+=gap;count++
      }
      assert(count>=3,name)
    }
  }
  const phrase=[{i:1,t:1,r:.5},{i:0,t:1.8,r:.4},{i:2,t:2.1,r:.45}]
  const answers=[0,1,2].map(pass=>reply(phrase,pass,prefs))
  assert.equal(answers[2].at(-1).i,0)
  assert(answers[0][1].at<answers[1][1].at&&answers[1][1].at<answers[2][1].at)
}
console.log('OK: practices, register, pauses, replies')
for(const n of [2,3]){
  const phrase=Array.from({length:n},(_,i)=>({i,t:i*.6,r:.63}))
  for(let pass=0;pass<30;pass++){
    for(const {i} of reply(phrase,pass,[0,0,0,0,0],n))assert(i>=0&&i<n)
  }
}
