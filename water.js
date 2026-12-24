// The water of a bowl on two scales of time, without a page or a graphics card.
// Swells up to 16 Hz are followed wave by wave: the eye sees them run, meet the
// wall and come back. Faster waves travel at the wall frequency, or stand at
// half of it. Follow their envelopes here and resolve the carrier in the shader.
// This file is loaded before the shaders, they take the sizes of its tables.

// Metres and seconds: the radius of the bowl, surface tension over density,
// gravity, the viscosity of water.
const swarm=40
const basin=.085,tension=7.28e-5,earth=9.81,viscosity=1e-6
// Water in a bowl is never perfectly clean. A thin film holds its surface and
// calms short waves faster, `film` is its share. `clinging` is what the line
// where water meets bronze takes from every swell, per second. Chosen by eye.
const film=.4,clinging=.6
const depthOf=water=>basin*Math.max(0,water-.221)
// Waves of the length 2π/k on water h deep, ω²=(gk+σk³/ρ)·tanh(kh).
const swingOf=(k,h)=>Math.sqrt((earth*k+tension*k**3)*Math.tanh(k*h))
// How fast they calm down, per second: friction inside the water, under the film
// and at the floor.
const calmingOf=(k,w,h=1)=>2*viscosity*k*k+film*k*Math.sqrt(viscosity*w/8)+k*Math.sqrt(viscosity*w/2)/Math.sinh(Math.min(50,2*k*h))
// The wall that rings at f Hz raises waves of half of that pitch (Faraday 1831,
// Terwagne & Bush 2011). Solve the law above for the wave number, per metre.
function waveNumber(f,depth){
  const w2=(Math.PI*f)**2,h=Math.max(1e-4,depth)
  let k=Math.cbrt(w2/tension)
  for(let i=0;i<6;i++){
    const th=Math.tanh(k*h),lift=earth*k+tension*k**3
    k-=(lift*th-w2)/((earth+3*tension*k*k)*th+lift*h*(1-th*th))
  }
  return k
}
// Bessel functions J of the orders 0…top at one point, Miller's recurrence.
function besselAt(x,top,out=[]){
  if(x<1e-9){for(let m=0;m<=top;m++)out[m]=m?0:1;return out}
  let n=2*Math.ceil((Math.max(top,x)+18+3*Math.cbrt(x))/2),above=0,here=1e-30,sum=0
  for(;n>=0;n--){
    if(n<=top)out[n]=here
    if(n%2===0)sum+=n?2*here:here
    const below=2*n/x*here-above
    above=here;here=below
    if(Math.abs(here)>1e100){
      here*=1e-100;above*=1e-100;sum*=1e-100
      for(let m=n;m<=top;m++)out[m]*=1e-100
    }
  }
  for(let m=0;m<=top;m++)out[m]/=sum
  return out
}
// A round basin with a hard wall holds only waves that stand level at it,
// J′(α)=0. All α of one order below `reach`.
function eigenvalues(m,reach){
  const list=[],j=[],slope=x=>(besselAt(x,m+1,j),m?(j[m-1]-j[m+1])/2:-j[1])
  let from=Math.max(.5,.9*m),was=slope(from)
  while(from<reach){
    const to=from+.25,now=slope(to)
    if(was*now<=0){
      let x=from+.25*was/(was-now)
      // Bessel's equation gives J″, so Newton is exact in a few steps.
      for(let i=0;i<6;i++){const d=slope(x);x+=d/(d/x+(1-m*m/(x*x))*j[m])}
      if(x<reach)list.push(x)
    }
    from=to;was=now
  }
  return list
}
// All swells of a round basin up to α=reach, about 16 Hz in a full bowl. `share`
// is the integral of the squared shape over a disc of radius 1.
const swellReach=40
let swellList
const swells=()=>{
  if(swellList)return swellList
  swellList=[]
  for(let m=0;m<swellReach;m++)for(const a of eigenvalues(m,swellReach)){
    const top=besselAt(a,m)[m]
    swellList.push({m,a,share:Math.PI*(m?.5:1)*(1-m*m/(a*a))*top*top})
  }
  return swellList
}
// The chart of the surface that the shader reads: bearings by distances. A bowl
// that plays alone gets the fine one.
const charts=[{around:256,rows:48},{around:128,rows:32}]
// J of the orders m-1, m and m+1 for every swell on every row of a chart.
const chartTables=[]
function chartTable(i){
  if(chartTables[i])return chartTables[i]
  const {rows}=charts[i],list=swells(),table=new Float64Array(3*rows*list.length),j=[]
  list.forEach(({m,a},k)=>{
    for(let row=0;row<rows;row++){
      besselAt(a*row/(rows-1),m+1,j)
      table.set([m?j[m-1]:-j[1],j[m],j[m+1]],3*(k*rows+row))
    }
  })
  return chartTables[i]=table
}
// Sum of n complex waves, in place. n is a power of two.
const twiddles={}
function fourier(re,im,n){
  const w=twiddles[n]??=Float64Array.from({length:n},(_,i)=>i<n/2?Math.cos(2*Math.PI*i/n):Math.sin(2*Math.PI*(i-n/2)/n)),half=n/2
  for(let i=1,j=0;i<n;i++){
    let bit=half
    for(;j&bit;bit>>=1)j^=bit
    j^=bit
    if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t}
  }
  for(let size=1;size<n;size*=2){
    const step=half/size
    for(let k=0;k<size;k++){
      const c=w[k*step],s=w[half+k*step]
      for(let a=k;a<n;a+=2*size){
        const b=a+size,x=re[b]*c-im[b]*s,y=re[b]*s+im[b]*c
        re[b]=re[a]-x;im[b]=im[a]-y;re[a]+=x;im[a]+=y
      }
    }
  }
}

// THE FAST RIPPLES. Each of the five shapes of the rim, n=2…6, raises its own.
// Real waves are 9 mm to 1 mm long. The picture shows them `closeUp` times longer,
// the smallest whole number for which every note can still be seen on a screen.
// All times and thresholds use the true length.
const closeUp=3
const orders=[2,3,4,5,6]
const drive=9.6,steepness=[.45,.41,.36,.30,.24]
const fanChart={sector:24,rows:24}
const bearings=Array.from({length:fanChart.sector},(_,s)=>{
  const b=2*Math.PI*s/fanChart.sector
  return [Math.cos(b),Math.sin(b)]
})
// dω/dk, including gravity and the floor even for a thin film.
function groupSpeed(k,w,h){
  const th=Math.tanh(k*h)
  return ((earth+3*tension*k*k)*th+(earth*k+tension*k**3)*h*(1-th*th))/(2*w)
}
// Velocity of the bowl on the pad (m/s), time to reverse it (s), deformation
// of the wall (m), and the bound on mean lift in bowl radii. Model parameters.
const recoil=.01,returnTime=.006,bending=.00115,loftiest=.006

// How the shaking of the wall reaches into the bowl, for n waves around the rim,
// 1 at the wall. Water cannot be squeezed, so it moves at once everywhere but less
// and less away from the wall, over about the depth of the water. This is the flow
// between a floor and a free surface, cos nθ·Σ I(κr)/κI′(κR), κ=(p+½)π/h.
function reachOf(n,h,radius,rows,out,at=0){
  const debye=x=>{const z=Math.sqrt(1+x*x);return [n*(z+Math.log(x/(1+z)))-.25*Math.log(1+x*x),z/x]}
  let full=0
  for(let i=0;i<rows;i++)out[at+i]=0
  for(let p=0;p<14;p++){
    const k=(p+.5)*Math.PI/h,size=Math.exp(-k*.0027)/k
    if(p&&size*k<.02)break
    const [top,slope]=debye(k*radius/n)
    full+=size/slope
    for(let i=1;i<rows;i++)out[at+i]+=size/slope*Math.exp(debye(k*radius*i/(rows-1)/n)[0]-top)
  }
  for(let i=1;i<rows;i++)out[at+i]/=full
}

// THE LIGHT ON THE FLOOR. A wave is a lens, light from one point of it covers
// |det(1+H)| of the floor. The ripples swing too fast for the eye, so every point
// is seen at four moments of the swing. These four with equal weights give the
// exact mean over a period for any polynomial up to the seventh power. The shapes
// swing at different paces, so their moments are shuffled, the first three almost
// without a link between them.
const moments=(a=Math.cos(Math.PI/8),b=Math.sin(Math.PI/8))=>[[a,b,-b,-a],[b,-a,a,-b],[a,-a,-b,b],[b,-b,-a,a],[-b,-a,a,b]]
// Between two moments the light sweeps over the floor, `sweep` is how far. The
// lens of a crest cannot be sharper than `sharp`.
const sharp=.04,sweep=.3
// Local normalisation of the lens uses eight equally spaced offsets of the
// carrier. The same rotation is applied to all orders before taking the determinant.
const offsets=Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)])

// The water of one bowl. Heights are in bowl radii.
class Pond{
  constructor(){
    const n=swells().length,{sector,rows}=fanChart,sizes=orders.length
    // Every swell: its cos mθ and sin mθ, heights and speeds.
    this.high=new Float64Array(2*n);this.fast=new Float64Array(2*n)
    // Its wave number per metre, pace, calming, and what a slope of pressure does.
    this.k=new Float64Array(n);this.pace=new Float64Array(n);this.calms=new Float64Array(n);this.yields=new Float64Array(n)
    this.push=new Float64Array(2*n);this.pull=new Float64Array(2*n)
    // The strength of the ripples, 0…1: shape, distance, bearing within a sector.
    const cells=sizes*rows*sector
    this.envelopes=new Float32Array(2*cells)
    this.fans=this.envelopes.subarray(0,cells);this.travel=this.envelopes.subarray(cells)
    this.reach=new Float64Array(sizes*rows)
    this.returns=[];this.origin=null
    this.tones=Array.from({length:sizes},()=>({hz:0,k:0,calm:0,lift:0,shake:0,grown:false,
      delay:new Float64Array(rows),attenuation:new Float64Array(rows),pump:new Float64Array(rows),
      history:[]}))
    this.shown=new Float32Array(4*sizes)
    this.swing=[0,0,0];this.glow=0;this.ripe=0
    this.chart=charts.map(({around,rows})=>new Float32Array(4*around*rows));this.detail=0
    this.last=null;this.heard=-Infinity;this.water=0;this.wet=0;this.seed=4177;this.next=0
    this.version=0;this.still=true
  }
  random(){return (this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0)/4294967296}
  // Anything left to see. The page draws until the water is a mirror again.
  get moving(){return !this.still||this.glow>.004}
  // Another level of water. The swells keep their shapes and get new paces.
  settle(water,wet){
    if(water===this.water&&wet===this.wet)return
    const h=Math.max(2e-4,depthOf(water)),radius=basin*wet,{rows}=fanChart
    this.water=water;this.wet=wet;this.depth=h
    swells().forEach(({m,a},i)=>{
      const k=a/radius,w=swingOf(k,h)
      this.k[i]=k;this.yields[i]=k*Math.tanh(k*h)
      this.calms[i]=Math.min(.9*w,calmingOf(k,w,h)+clinging);this.pace[i]=Math.sqrt(w*w-this.calms[i]**2)
    })
    for(let j=0;j<orders.length;j++){reachOf(j+2,h,radius,rows,this.reach,j*rows);this.tones[j].hz=0}
    // What a pressure along the wall gives to every swell, see `lift` and `kick`.
    this.lifts=this.project((j,r)=>this.reach[j*rows+r]**2,j=>[0,2*(j+2)])
    this.bends=this.project((j,r)=>this.reach[j*rows+r],j=>[j+2])
    this.stepOf=null
  }
  // The shares of the swells in a function of the distance times cos mθ.
  project(f,select){
    const {rows}=fanChart,list=[]
    for(let j=0;j<orders.length;j++)swells().forEach(({m,a,share},i)=>{
      if(!select(j).includes(m))return
      let sum=0
      for(let r=1;r<rows;r++)sum+=f(j,r)*this.shape(i,r)*r/(rows-1)*(r<rows-1?1:.5)
      list.push([j,i,sum/(rows-1)*Math.PI*(m?1:2)/share])
    })
    return list
  }
  // The shape of a swell on the rows of the fans.
  shape(i,r){
    const {rows}=fanChart,n=swells().length
    if(!Pond.shapes){
      Pond.shapes=new Float64Array(n*rows)
      swells().forEach(({m,a},k)=>{for(let row=0;row<rows;row++)Pond.shapes[k*rows+row]=besselAt(a*row/(rows-1),m)[m]})
    }
    return Pond.shapes[i*rows+r]
  }
  // Give a swell a speed or, with `rise`, a height, `age` seconds ago. The motion
  // since then is exact, so it does not matter when the next frame comes.
  nudge(i,cos,sin,age,rise=0){
    const w=this.pace[i],g=this.calms[i],fade=Math.exp(-g*age),c=fade*Math.cos(w*age),s=fade*Math.sin(w*age)/w
    const up=rise?c+g*s:s,on=rise?-(w*w+g*g)*s:c-g*s,{high,fast}=this
    high[2*i]+=cos*up;high[2*i+1]+=sin*up
    fast[2*i]+=cos*on;fast[2*i+1]+=sin*on
    this.still=false
  }
  // Something touches the water at one point: a drop that falls back, the stream.
  // `push` is its momentum over the density of water, in bowl radii.
  tap(x,z,wide,push,age=0){
    if(!this.wet)return
    const r=Math.min(1,Math.hypot(x,z)/this.wet),a=Math.atan2(z,x),j=besselAt(0,0)
    let order=-1,cos=1,sin=0
    swells().forEach(({m,a:alpha,share},i)=>{
      if(m!==order){order=m;cos=Math.cos(m*a);sin=Math.sin(m*a)}
      const k=alpha/this.wet,soft=Math.exp(-.5*(k*wide)**2)
      if(soft<1e-4)return
      const v=-push*this.yields[i]*basin*soft*besselAt(alpha*r,m,j)[m]/(share*this.wet*this.wet)
      this.nudge(i,v*cos,v*sin,age)
    })
  }
  // The cushion first stops and then returns the bowl. Three impulses +1,-2,+1
  // cancel both net velocity and displacement. Split the step at each impulse
  // analytically, including frames that contain the complete return.
  recoilAt(impulse,age){
    for(const [i,x,z] of impulse)this.nudge(i,x,z,age)
  }
  kick({force,angle,inside=0,soft=.008},age){
    this.origin??=angle
    const gentle=i=>Math.exp(-((this.pace[i]*soft*.6)**2)),impulse=[]
    swells().forEach(({m,a,share},i)=>{
      if(m>1)return
      if(m){
        const v=-recoil*force*this.yields[i]*this.wet*Math.PI*besselAt(a,2)[2]/a/share*gentle(i)
        impulse.push([i,v*Math.cos(angle),v*Math.sin(angle)])
      }else if(inside)this.nudge(i,-inside*force*2.2e-3*this.yields[i]*basin*Math.exp(-((a*.16)**2)/2)/share/this.wet**2,0,age)
    })
    for(let k=0;k<3;k++){
      const part=k===1?impulse.map(([i,x,z])=>[i,-2*x,-2*z]):impulse
      const late=age-k*returnTime
      if(late>=0)this.recoilAt(part,late)
      else this.returns.push({part,left:-late})
    }
    // A thin ring under a load in one place bends like Σ cos nθ/(n²-1)².
    for(const [j,i,share] of this.bends){
      const n=j+2,size=9*bending/basin*force*share/((n*n-1)**2)*gentle(i)
      this.nudge(i,size*Math.cos(n*angle),size*Math.sin(n*angle),age,1)
    }
  }
  // Follow the bowl to the moment t, ms. `hear` tells what BowlState.read knows
  // about any moment on the way.
  step(t,hear,{water,wet,flow=0,pour=[0,0]}){
    const dt=this.last==null?0:Math.max(0,Math.min(5,(t-this.last)/1000)),first=this.last==null
    this.last=Math.max(t,this.last??t)
    if(wet<.05){this.hush();return}
    this.settle(water,wet)
    // At least 60 looks a second, the same water on a slow and a fast display.
    const parts=Math.min(24,Math.max(1,Math.ceil(dt*60-.1)))
    for(let i=1;i<=parts;i++){
      const heard=hear?.(t-1000*dt*(1-i/parts)),d=dt/parts
      if(d)this.follow(d,heard,flow,pour)
      // A clock that starts anew brings new blows with small numbers.
      if(heard?.blows?.some(b=>b.at+b.age<this.heard-.3))this.heard=-Infinity
      for(const blow of heard?.blows??[])if(blow.at>this.heard){
        if(!first||blow.age<.5)this.kick(blow,Math.max(0,blow.age))
      }
      for(const {at} of heard?.blows??[])this.heard=Math.max(this.heard,at)
    }
    if(!this.still&&!flow&&this.flat())this.hush()
  }
  tune(tone,j,hz,base){
    const {rows}=fanChart,h=this.depth,R=basin*this.wet,w=Math.PI*hz
    const k=waveNumber(hz,h),wall=waveNumber(2*hz,h)
    const calm=calmingOf(k,w,h),loss=calmingOf(wall,2*w,h)
    const range=groupSpeed(k,w,h)/calm,speed=groupSpeed(wall,2*w,h)
    // Threshold acceleration ~ γω/k. For a fixed displacement the acceleration
    // grows as ω². Calibrate one full fundamental in threshold units, not dB.
    const shake=j?drive*(w*k/calm)/(Math.PI*base.hz*base.k/base.calm):drive
    Object.assign(tone,{hz,k,wall,calm,shake,range,speed,loss,base:j?base.hz:hz})
    tone.lift=(shake*2*calm/k)**2/(4*earth*basin)
    for(let r=0;r<rows;r++){
      const u=r/(rows-1),distance=R*(1-u)
      tone.delay[r]=distance/speed
      // Converging flux scales as 1/r outside the focal spot. Match
      // both value and derivative at its edge without a singular pole.
      const spread=u<.20?.10+2.5*u*u:u
      tone.attenuation[r]=Math.exp(-loss*tone.delay[r])/Math.sqrt(spread)
      // Local excitation by the wall field, with viscous loss along the ray.
      tone.pump[r]=Math.sqrt(this.reach[j*rows+r]/Math.max(.32,u))*Math.exp(-distance/range)
    }
  }
  // The incoming train at r left the wall distance/c_g ago. Interpolate the
  // three Stokes components before projecting, so nodes can pass through zero.
  incoming(tone,j,d,all,along,aside,scale){
    const {history,delay,attenuation}=tone,{rows,sector}=fanChart
    const t=(history.at(-1)?.[0]??0)+d
    history.push([t,all*scale,along*scale,aside*scale])
    while(history.length>2&&history[1][0]<t-delay[0])history.shift()
    let l=0
    for(let r=0;r<rows;r++){
      const when=t-delay[r]
      while(l+2<history.length&&history[l+1][0]<when)l++
      const a=history[l],b=history[l+1]??a,f=a===b?0:(when-a[0])/(b[0]-a[0])
      const x=a[1]+f*(b[1]-a[1]),y=a[2]+f*(b[2]-a[2]),z=a[3]+f*(b[3]-a[3])
      const offset=(j*rows+r)*sector,fade=when<a[0]?0:attenuation[r]
      // Opposing wave packets overlap at the focus. Keep the mean power
      // there and recover the angular contrast smoothly out to half radius.
      const u=Math.min(1,2*r/(rows-1)),contrast=u*u*(3-2*u)
      for(let s=0;s<sector;s++){
        const pair=bearings[s],v=.5*(x+contrast*(y*pair[0]+z*pair[1]))
        this.travel[offset+s]=v>0?fade*Math.sqrt(v):0
      }
    }
  }
  follow(d,heard,flow,pour){
    const {fans,tones}=this,{sector,rows}=fanChart,waves=heard?.waves
    const power=waves?.[0].power??[0,0,0],ease=1-Math.exp(-d/.05)
    this.glow+=ease*(Math.min(1,heard?.level??0)-this.glow)
    for(let i=0;i<3;i++)this.swing[i]+=ease*(power[i]-this.swing[i])
    this.origin??=heard?.exciter??null
    this.pull.fill(0);this.ripe=0
    for(let j=0;j<tones.length;j++){
      const tone=tones[j],wave=waves?.[j],hz=wave?.hz
      const [all,along,aside]=wave?.power??[0,0,0],coupling=wave?.coupling??1
      if(hz&&(hz!==tone.hz||tone.base!==tones[0].hz))this.tune(tone,j,hz,tones[0])
      if(!tone.k||(!tone.grown&&all<1e-8&&!tone.history.length))continue
      this.still=false;tone.grown=false
      const {calm,pump}=tone,shake=tone.shake*coupling
      // Saturate the slope of breaking harmonic waves, not their frequency.
      const slope=.285/(1+.9*j),gain=3.1*Math.sqrt(coupling)
      this.incoming(tone,j,d,all,along,aside,(slope*gain)**2/(1+all*gain*gain))
      if(all<1e-8&&tone.history.every(v=>v[1]<1e-8))tone.history.length=0
      for(let s=0;s<sector;s++){
        const pair=bearings[s],swing=shake*Math.sqrt(Math.max(0,.5*(all+along*pair[0]+aside*pair[1])))
        for(let r=rows-1;r>=0;r--){
          const i=(j*rows+r)*sector+s,push=swing*pump[r]
          if(!fans[i]&&push<=1)continue
          // A small seed only at onset. Below threshold no forced subharmonic.
          const grow=calm*(push-1),limit=calm*Math.min(3*push,push+2)
          const a=fans[i]||.065,a2=a*a,more=Math.exp(Math.min(60,2*grow*d))
          const way=Math.abs(grow*d)<1e-6?2*d:(more-1)/grow
          const next=Math.sqrt(a2*more/(1+limit*a2*way))
          fans[i]=next<2e-4?0:next
          if(fans[i])tone.grown=true
          if(!j&&r===rows-2&&next>this.ripe)this.ripe=next
        }
      }
      const lift=.5*Math.min(tone.lift*all*coupling**2,loftiest)/Math.max(all,1e-9)
      for(const [n,i,share] of this.lifts)if(n===j){
        const size=lift*share*earth*this.yields[i]
        if(swells()[i].m){this.pull[2*i]+=size*along;this.pull[2*i+1]+=size*aside}
        else this.pull[2*i]+=size*all
      }
    }
    if(flow>.01){
      this.still=false
      this.stream(d,flow,pour)
    }else this.next=0
    if(!this.still)this.swells(d)
    this.push.set(this.pull)
  }
  // The stream breaks into lumps before it lands. Each of them knocks near its foot.
  stream(d,flow,[x,z]){
    this.next-=d
    while(this.next<0){
      const age=Math.min(d,-this.next),a=2*Math.PI*this.random(),far=.05*Math.sqrt(this.random())
      this.tap(x+far*Math.cos(a),z+far*Math.sin(a),.045,flow*(.4+1.2*this.random())*1.1e-3,age)
      this.next+=.012+.02*this.random()
    }
  }
  // One exact step of all swells under a pressure that changes evenly.
  swells(d){
    const {high,fast,push,pull,pace,calms}=this,n=pace.length
    if(this.stepOf!==d){
      this.stepOf=d;this.turns??=new Float64Array(3*n)
      for(let i=0;i<n;i++){
        const fade=Math.exp(-calms[i]*d)
        this.turns[3*i]=fade*Math.cos(pace[i]*d);this.turns[3*i+1]=fade*Math.sin(pace[i]*d)/pace[i]
        this.turns[3*i+2]=pace[i]**2+calms[i]**2
      }
    }
    for(let i=0;i<n;i++){
      const c=this.turns[3*i],s=this.turns[3*i+1],w2=this.turns[3*i+2],g=calms[i]
      for(let k=2*i;k<2*i+2;k++){
        const drift=(pull[k]-push[k])/d/w2,start=push[k]/w2-2*g*drift/w2
        const x=high[k]-start,v=fast[k]-drift
        high[k]=start+drift*d+x*(c+g*s)+v*s
        fast[k]=drift+v*(c-g*s)-x*w2*s
      }
    }
    for(let i=this.returns.length-1;i>=0;i--){
      const event=this.returns[i]
      event.left-=d
      if(event.left<=0){
        this.recoilAt(event.part,-event.left)
        this.returns.splice(i,1)
      }
    }
  }
  // Nobody can see less than this: slopes of a third of a thousandth.
  flat(){
    for(let i=0;i<this.k.length;i++){
      const k=this.k[i]*basin,w=this.pace[i]
      for(const n of [2*i,2*i+1])if(Math.abs(this.high[n])*k>3e-4||Math.abs(this.fast[n])*k>3e-4*w||this.push[n])return false
    }
    return !this.returns.length&&this.envelopes.every(a=>a<.0004)
  }
  hush(){
    if(this.still&&this.origin==null)return
    for(const list of [this.high,this.fast,this.push,this.pull,this.envelopes])list.fill(0)
    for(const tone of this.tones){tone.grown=false;tone.history.length=0}
    this.returns.length=0;this.origin=null
    this.ripe=0
    this.still=true;this.version++;this.blank=false
  }
  // Fill the chart: height, its slopes along x and z and its curvature ∇²η. The
  // slopes are never kept along the radius and across it: these two directions
  // spin around the middle, x and z do not, so the middle is as smooth as the rest.
  // There all bearings hold one value, J₀(0)=1 gives the slope of m=1.
  paint(detail=0){
    const {around,rows}=charts[detail],out=this.chart[detail]
    if(this.still){
      if(this.blank===detail)return out
      out.fill(0);this.blank=detail;this.detail=detail;this.version++
      return out
    }
    this.blank=false;this.detail=detail;this.version++
    const table=chartTable(detail),list=swells(),{high}=this,mask=around-1
    const [ar,ai,br,bi]=this.waves?.[detail]??((this.waves??=[])[detail]=Array.from({length:4},()=>new Float64Array(around)))
    const loud=[]
    for(let i=0;i<list.length;i++)if(Math.abs(high[2*i])+Math.abs(high[2*i+1])>2e-7)loud.push(i)
    for(let row=0;row<rows;row++){
      ar.fill(0);ai.fill(0);br.fill(0);bi.fill(0)
      for(const i of loud){
        const {m,a}=list[i],k=a/this.wet,at=3*(i*rows+row),c=high[2*i]/2,s=high[2*i+1]/2
        const J=table[at+1],up=(m+1)&mask,down=(1-m)&mask,low=k*table[at],top=k*table[at+2],bend=-k*k*J
        // η+i∇²η is c·cos mθ+s·sin mθ, a wave each way round.
        ar[m]+=c*J+s*bend;ai[m]+=c*bend-s*J
        const back=-m&mask
        ar[back]+=c*J-s*bend;ai[back]+=c*bend+s*J
        // ∂x+i∂z of J(kr)e^{imθ} is -kJ₊e^{i(m+1)θ}, ∂x-i∂z is kJ₋e^{i(m-1)θ}.
        br[up]-=c*top;bi[up]+=s*top
        br[down]+=c*low;bi[down]+=s*low
      }
      fourier(ar,ai,around);fourier(br,bi,around)
      for(let j=0,o=4*row*around;j<around;j++,o+=4){
        out[o]=ar[j];out[o+1]=br[j];out[o+2]=bi[j];out[o+3]=ai[j]
      }
    }
    return out
  }
  // Both displayed wave numbers, the incoming phase and the first contact.
  // Once a standing wave is born, moving the exciter cannot spin its carrier.
  lace(){
    this.tones.forEach(({k,wall},j)=>{
      this.shown[4*j]=k*basin/closeUp;this.shown[4*j+1]=(wall||0)*basin/closeUp
      const n=orders[j]
      this.shown[4*j+2]=n*Math.max(1,Math.round(.36*k*basin*this.wet/(closeUp*n)))
      this.shown[4*j+3]=this.origin??0
    })
    return this.shown
  }
}
