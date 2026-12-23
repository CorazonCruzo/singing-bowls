// The water of a bowl on two scales of time, without a page or a graphics card.
// Swells up to 16 Hz are followed wave by wave: the eye sees them run, meet the
// wall and come back. The ripples that the ringing wall raises swing 30 to 500
// times a second. The eye sees only where they stand and how strong they are, so
// only their strength is followed here and the shader draws the rest.
// This file is loaded before the shaders, they take the sizes of its tables.

// Metres and seconds: the radius of the bowl, surface tension over density,
// gravity, the viscosity of water.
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
// Where they stand: a star of plane waves around the middle, all of one length,
// [cos β, sin β, side]. Two squares for n=2, two honeycombs for n=3. Near the wall
// each of the two takes the sectors where it lies along the wall, `side` tells
// which one. Higher shapes have one plain star. Nothing here knows the time, the
// mallet or the place of a strike. Squares and stars of eight are known from
// experiments, the other symmetries follow the shape of the rim by choice.
const starSizes=[4,6,4,5,6]
const stars=starSizes.map((size,j)=>Array.from({length:size},(_,i)=>
  [Math.cos(Math.PI*i/size),Math.sin(Math.PI*i/size),j<2?1-i%2*2:0]))
// How strongly full strikes of the shapes shake the water, in thresholds. The
// drops of a boiling bowl begin about 12 to 20 thresholds up, so a full strike of
// the fundamental lies there. The rest is chosen by eye: the mean slope of grown
// ripples and the share of the plain ripples that every wall makes, however quiet.
const drive=16,steepness=[.42,.34,.27,.21,.17],murmur=.05
// The strength of the ripples of one shape has 2n equal sectors, one is enough.
const fanChart={sector:24,rows:24}
// Heights of the swells: metres a second of the whole bowl under a hard blow, its
// bend in metres, the height that ripples can lift the water, in bowl radii.
const recoil=.02,bending=.0005,loftiest=.006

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
const sharp=.1,sweep=.3
// No light is lost or made on its way down. The mean of the sum in the shader over
// a wide lattice, for 32 powers of the lens: power/(1+power)=i/32. Four waves with
// two squares alike, halfway and with one square alone, then all other stars. The
// shader divides by it. checks/cymatics.test.cjs measures it once more.
const evenness=[
  [.995,.995,.995,.995],[.995,.995,.995,.995],[.997,.997,.997,.997],[1,1,1,1],
  [1.004,1.004,1.004,1.004],[1.01,1.01,1.01,1.01],[1.019,1.019,1.019,1.019],[1.03,1.03,1.03,1.03],
  [1.045,1.044,1.044,1.044],[1.063,1.063,1.063,1.062],[1.085,1.085,1.085,1.085],[1.111,1.111,1.112,1.113],
  [1.142,1.142,1.142,1.146],[1.178,1.179,1.178,1.184],[1.218,1.225,1.222,1.228],[1.264,1.29,1.287,1.282],
  [1.319,1.377,1.42,1.31],[1.37,1.457,1.626,1.317],[1.364,1.443,1.494,1.315],[1.319,1.372,1.347,1.308],
  [1.251,1.273,1.222,1.264],[1.169,1.165,1.125,1.2],[1.088,1.082,1.067,1.101],[1.022,1.041,1.124,.998],
  [.958,.985,1.032,.9],[.851,.837,.804,.796],[.707,.655,.609,.696],[.544,.479,.447,.54],
  [.388,.33,.31,.36],[.248,.206,.196,.215],[.131,.104,.103,.107],[.044,.032,.034,.034]]

// The water of one bowl. Heights are in bowl radii.
class Pond{
  constructor(){
    const n=swells().length,{sector,rows}=fanChart,sizes=starSizes.length
    // Every swell: its cos mθ and sin mθ, heights and speeds.
    this.high=new Float64Array(2*n);this.fast=new Float64Array(2*n)
    // Its wave number per metre, pace, calming, and what a slope of pressure does.
    this.k=new Float64Array(n);this.pace=new Float64Array(n);this.calms=new Float64Array(n);this.yields=new Float64Array(n)
    this.push=new Float64Array(2*n);this.pull=new Float64Array(2*n)
    // The strength of the ripples, 0…1: shape, distance, bearing within a sector.
    this.fans=new Float32Array(sizes*rows*sector);this.reach=new Float64Array(sizes*rows)
    this.tones=Array.from({length:sizes},()=>({hz:0,k:0,calm:0,lift:0,shake:0,grown:false,fades:new Float64Array(rows)}))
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
    for(let j=0;j<starSizes.length;j++){reachOf(j+2,h,radius,rows,this.reach,j*rows);this.tones[j].hz=0}
    // What a pressure along the wall gives to every swell, see `lift` and `kick`.
    this.lifts=this.project((j,r)=>this.reach[j*rows+r]**2,j=>[0,2*(j+2)])
    this.bends=this.project((j,r)=>this.reach[j*rows+r],j=>[j+2])
    this.stepOf=null
  }
  // The shares of the swells in a function of the distance times cos mθ.
  project(f,orders){
    const {rows}=fanChart,list=[]
    for(let j=0;j<starSizes.length;j++)swells().forEach(({m,a,share},i)=>{
      if(!orders(j).includes(m))return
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
  // A blow moves the bowl on its cushion and bends the wall for the few
  // milliseconds of contact. The longer the contact, the less the short swells get.
  // Water never sees the mallet itself: it knocks on the bronze from outside.
  kick({force,angle,inside=0,soft=.008},age){
    const gentle=i=>Math.exp(-((this.pace[i]*soft*.6)**2))
    swells().forEach(({m,a,share},i)=>{
      if(m>1)return
      const j=besselAt(a,2)
      // x=r·cos θ in the swells with m=1, a round heap in the middle for m=0.
      if(m)this.nudge(i,...[Math.cos(angle),Math.sin(angle)].map(v=>-v*recoil*force*this.yields[i]*this.wet*Math.PI*j[2]/a/share*gentle(i)),age)
      else if(inside)this.nudge(i,-inside*force*2.2e-3*this.yields[i]*basin*Math.exp(-((a*.16)**2)/2)/share/this.wet**2,0,age)
    })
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
  follow(d,heard,flow,pour){
    const {fans,reach,tones}=this,{sector,rows}=fanChart,waves=heard?.waves
    const power=waves?.[0].power??[0,0,0],ease=1-Math.exp(-d/.05)
    this.glow+=ease*(Math.min(1,heard?.level??0)-this.glow)
    for(let i=0;i<3;i++)this.swing[i]+=ease*(power[i]-this.swing[i])
    // The pressure at the end of this step. It was `push` at its start.
    this.pull.fill(0)
    for(let j=0;j<tones.length;j++){
      const tone=tones[j],[all,along,aside]=waves?.[j]?.power??[0,0,0],hz=waves?.[j]?.hz
      if(hz&&hz!==tone.hz){
        const k=waveNumber(hz,this.depth),w=Math.PI*hz
        // The threshold is a shake of 2γ/ωk metres. The wall lifts the water by the
        // square of its speed over 4g, as a steady wind of sound would.
        Object.assign(tone,{hz,k,calm:calmingOf(k,w,this.depth)})
        // The ripples that run from the wall lose 1/e on the way γ needs for it.
        for(let r=0,fade=basin*this.wet*tone.calm*k/(1.5*w);r<rows;r++)tone.fades[r]=Math.exp((r/(rows-1)-1)*fade)
        tone.shake=drive*(tone.hz/waves[0].hz)**-.5
        tone.lift=(tone.shake*2*viscosity*k/w*2*w)**2/(4*earth*basin)
      }
      // Far below the threshold not even the edge of the water answers.
      if(!tone.grown&&tone.shake*Math.sqrt(all)<.05)continue
      this.still=false;tone.grown=false
      const {calm,shake}=tone,soon=murmur*(1-Math.exp(-calm*d))
      for(let s=0;s<sector;s++){
        const b=2*Math.PI*s/sector,swing=shake*Math.sqrt(Math.max(0,.5*(all+along*Math.cos(b)+aside*Math.sin(b))))
        for(let r=1;r<rows;r++){
          const i=(j*rows+r)*sector+s,push=swing*reach[j*rows+r],grow=calm*(push-1),limit=calm*Math.min(3*push,push+2)
          // da/dt=γ[(Γ-1)a-(Γ+2)a³] exactly, and a little that every wall gives. Below
          // the threshold the limit is 3Γ, so they calm down as plain waves do.
          // Nothing can grow out of still water where the wall does not reach.
          if(!fans[i]&&push<.05)continue
          const a2=fans[i]*fans[i],more=Math.exp(Math.min(60,2*grow*d)),way=Math.abs(grow*d)<1e-6?2*d:(more-1)/grow
          const next=(a2?Math.sqrt(a2*more/(1+limit*a2*way)):0)+soon*Math.min(1,push)*tone.fades[r]
          fans[i]=next<2e-4?0:next
          if(fans[i])tone.grown=true
        }
      }
      if(!j)this.ripe=Math.max(...fans.subarray((rows-4)*sector,(rows-3)*sector))
      const lift=.5*Math.min(tone.lift*all,loftiest)/Math.max(all,1e-9)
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
  }
  // Nobody can see less than this: slopes of a third of a thousandth.
  flat(){
    for(let i=0;i<this.k.length;i++){
      const k=this.k[i]*basin,w=this.pace[i]
      for(const n of [2*i,2*i+1])if(Math.abs(this.high[n])*k>3e-4||Math.abs(this.fast[n])*k>3e-4*w||this.push[n])return false
    }
    return this.fans.every(a=>a<.004)
  }
  hush(){
    if(this.still)return
    for(const list of [this.high,this.fast,this.push,this.pull,this.fans])list.fill(0)
    for(const tone of this.tones)tone.grown=false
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
  // What the shader needs besides the charts: for every shape the length of its
  // ripples as shown, in bowl radii, and their slope when they are fully grown.
  lace(){
    this.tones.forEach(({k},j)=>{this.shown[4*j]=k*basin/closeUp;this.shown[4*j+1]=k?steepness[j]:0})
    return this.shown
  }
}
