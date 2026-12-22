'use strict'
const clip=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const mix=(a,b,t)=>a+(b-a)*t
const radians=Math.PI/180
const seated=20
const panLimit=75*radians, cinemaPan=.055
const lookUp=-38, lookDown=78, overhead=86
const maxPitch=seat=>seat===overhead?89:lookDown
const settings={place:0,amount:.76,tool:0,seat:seated,height:seated,elevation:seated,yaw:0,zoom:1,cinema:false,motion:true,daytime:'auto'}
// Local civil time only. The two places keep their own skyline and acoustics.
const sunlight={
  dawn:  {sky:['alpenglow','garden'],day:.69,light:[1.08,.90,.77],twilight:0},
  day:   {sky:['noon','clear'],day:1,light:[1.,1.,.99],twilight:0},
  sunset:{sky:['alpenglow','garden'],day:.46,light:[1.06,.88,.79],twilight:.5},
  dusk:  {sky:['lake','moonlit'],day:.23,light:[.87,.79,1.02],twilight:1},
  night: {sky:['lake','moonlit'],day:0,light:[.68,.79,1.],twilight:0}
}
function localLight(hour){
  return hour<5?'night':hour<8?'dawn':hour<17?'day':hour<19?'sunset':hour<20?'dusk':'night'
}
function currentLight(mode){
  return Object.hasOwn(sunlight,mode)?mode:localLight(new Date().getHours())
}
// Bearings and apparent heights of the sun or moon on the two panoramas.
// These directions and the soft cast shadows never depend on head pose.
function skySource(place,day){
  const valley=place===1
  const az=day===1?-.72:valley?(day<.35?-.342:-.711):-.215
  const alt=day===1?.94:valley?(day<.35?.209:.068):day<.35?.148:.117
  return [Math.sin(az)*Math.cos(alt),Math.sin(alt),-Math.cos(az)*Math.cos(alt)]
}
const tableEdge=(tilt,single,portrait)=>tilt===overhead?0:single?.54:portrait?.225:.38
const waterY=amount=>.225+.69*amount
const vessel=[
  [.001,.155],[.32,.155],[.41,.167],[.50,.189],[.59,.228],[.68,.272],
  [.752,.321],[.816,.381],[.876,.448],[.923,.523],[.961,.604],[.985,.693],
  [1.002,.79],[1.005,.87],[1.001,.931],[.997,.978],[.998,.99],[.994,1.],
  [.983,1.006],[.971,1.003],[.963,.996],[.961,.984],[.963,.968],
  [.966,.927],[.968,.864],[.964,.794],[.951,.711],[.929,.623],
  [.889,.544],[.843,.477],[.782,.417],[.71,.362],[.626,.312],
  [.54,.275],[.442,.244],[.341,.224],[.244,.221],[.001,.221]
]
function wetRadius(h){
  for(let j=21;j<vessel.length-1;j++){
    const [x,y]=vessel[j],[x1,y1]=vessel[j+1]
    if(h>=y1)return mix(x,x1,clip((h-y)/(y1-y)))
  }
  return 0
}
// A normal and patina map shared by the three vessels. Irregular hammer
// depressions, soft edges and several octaves of grain in a periodic tile.
function hammeredMap(){
  let seed=1938
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const n=384,grid=17,map=new Uint8Array(4*n*n)
  const field=Array.from({length:grid*grid},()=>[.12+rand()*.76,.12+rand()*.76,rand()])
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    let u=x*grid/n,v=y*grid/n,dx=0,dy=0,c=0,k=0
    for(let j=Math.floor(v)-1;j<=Math.floor(v)+1;j++)for(let i=Math.floor(u)-1;i<=Math.floor(u)+1;i++){
      let pt=field[((j+grid)%grid)*grid+(i+grid)%grid]
      let a=u-i-pt[0],b=v-j-pt[1],w=Math.exp(-(a*a+b*b)*11)
      dx+=a*w;dy+=b*w;c+=w*pt[2];k+=w
    }
    let i=4*(x+y*n)
    map[i]=255*clip(.5+.74*dx/k+.09*(rand()-.5))
    map[i+1]=255*clip(.5+.74*dy/k+.09*(rand()-.5))
    map[i+2]=255*clip(.14+.64*c/k+.21*rand());map[i+3]=255
  }
  return {data:map,width:n,height:n}
}
// Independent, repeatable channels for wind, mist and short waves.
function weatherMap(){
  const size=128,data=new Uint8Array(4*size*size)
  let seed=711
  for(let i=0;i<data.length;i++){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    data[i]=seed>>>24
  }
  return {width:size,height:size,data}
}
// Suspension lines on the steps, measured on the cylindrical panorama.
// The gap on the right is where the row passes behind the stupa.
const prayerLines=[
  {count:17,drop:19,knots:[[566,370],[599,391],[636,412],[673,430],[708,441],[735,445],[753,445],[775,436]]},
  {count:14,drop:16,knots:[[566,439],[596,457],[625,477],[662,490],[688,495],[712,491],[736,481]],end:[779,448]},
  {count:12,drop:15,knots:[[985,496],[1009,493],[1032,487],[1055,480],[1076,469],[1093,451]]}
]
function lineHeight(knots,x){
  let i=1
  while(i<knots.length-1&&x>knots[i][0])i++
  const [a,y]=knots[i-1],[b,z]=knots[i]
  return mix(y,z,(x-a)/(b-a))
}
// Both hillsides use the same pixel scale. R and G describe light
// through glass and its diffusion. B marks the old fabric on the other
// hill, where a thin strip of foliage must show behind the moving hems.
function hillsideMap(){
  const width=768,height=256,data=new Uint8Array(width*height*4)
  function screen(x0,y0,x1,y1,h,power){
    for(let x=x0;x<x1;x++){
      const col=(x+.5-x0)/(x1-x0)*power.length
      const inset=col%1
      const top=mix(y0,y1,col/power.length)
      for(let y=Math.ceil(top);y+.5<top+h;y++){
        const t=(y+.5-top)/h
        const i=((y-320)*width+x-512)*4
        // Vertical mullions, horizontal rail and the smaller carved bars.
        const frame=clip((Math.min(inset,1-inset)-.085)*13)*clip((Math.abs(t-.55)-.028)*33)
        const fret=.53+.47*Math.abs(Math.cos(9.42*inset)*Math.sin(21*t))
        const inside=power[Math.floor(col)]*(.46+.54*Math.sin(t*2.69))
        data[i]=255*inside*frame*fret
        data[i+1]=255*inside
      }
    }
  }
  screen(754,397,801,395,34,[.17,.29,.36,.23])
  screen(854,391,920,387,35,[.45,.76,.96,.81,.52])
  screen(972,384,1019,381,35,[.26,.29,.20,.12])
  screen(755,468,800,465,34,[.48,.68,.77,.47])
  screen(972,456,1016,454,34,[.08,.11,.08,.05])
  screen(561,512,579,511,27,[.34,.53])
  screen(1240,445,1259,444,27,[.60,.48])
  for(const {drop,knots} of prayerLines){
    for(let x=knots[0][0]-3;x<knots.at(-1)[0]+3;x++){
      const top=lineHeight(knots,x)
      for(let y=Math.floor(top)-3;y<=top+drop+5;y++){
        const distance=Math.min(y-top+3,top+drop+5-y,x-knots[0][0]+3,knots.at(-1)[0]+3-x)
        data[((y-320)*width+x-512)*4+2]=255*clip(distance/3)
      }
    }
  }
  return {width,height,data}
}
// Both ends of the loaded line are knots on the main boughs. All the
// timber, flexible twigs and folded leaves are one indexed draw call.
function cordPoint(x){
  const u=x+7
  const y=u<0?.02*u*u:.074*Math.min(4,u)**2+.592*Math.max(0,u-4)
  return [x,6.09+y,-12]
}
function canopy(){
  const pos=[],nor=[],tex=[],indices=[],joints=[]
  let seed=538
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const signed=()=>random()*2-1
  function vertex(p,n,x,y,joint){
    pos.push(p.x,p.y,p.z);nor.push(n.x,n.y,n.z);tex.push(x,y)
    joints.push(joint.x,joint.y,joint.z)
  }
  // Sweep a ring along the spine. Re-project the previous radial basis
  // onto each normal plane to keep the bark grain continuous around bends.
  function limb(points,radii,flex,sides){
    let u=vec(.27,.22,.85),length=.01
    for(let j=0;j<points.length;j++){
      const center=points[j]
      const tangent=(points[j+1]||center).clone().sub(points[j-1]||center).normalize()
      u.addScaledVector(tangent,-u.dot(tangent)).normalize()
      const v=tangent.clone().cross(u)
      if(j)length+=center.distanceTo(points[j-1])
      for(let i=0;i<=sides;i++){
        const t=2*Math.PI*i/sides
        const normal=u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v,Math.sin(t))
        const wrinkle=.09*Math.sin(t*4+length*.49)+.056*Math.sin(t*7-length*1.9)
        const p=center.clone().addScaledVector(normal,radii[j]*(1+wrinkle))
        vertex(p,normal.multiplyScalar(1+flex[j]),i/sides,-length*.19,center)
        if(i&&j){
          const k=pos.length/3-1,q=k-sides-1
          indices.push(q-1,q,k,k,k-1,q-1)
        }
      }
    }
  }
  function trunk(path){
    const spine=[],radii=[]
    for(let i=0;i<path.length-1;i++){
      const a=path[Math.max(0,i-1)],b=path[i],c=path[i+1],d=path[Math.min(i+2,path.length-1)]
      const span=b.distanceTo(c)
      for(let j=0;j<7;j++){
        const t=j/7,v=t*t,w=v*t
        const p=b.clone().lerp(c,3*v-2*w)
        p.addScaledVector(c.clone().sub(a),.5*(w-2*v+t))
        p.addScaledVector(d.clone().sub(b),.5*(w-v))
        const bend=Math.sin(Math.PI*t)*span*.037
        p.x+=bend*Math.cos(i*1.35+3*t)
        p.y+=bend*Math.sin(i*2.81+6*t)
        spine.push(p)
        radii.push(mix(b.radius,c.radius,t)*(1+.07*Math.sin(5*i+8*t)))
      }
    }
    spine.push(path.at(-1));radii.push(.05)
    limb(spine,radii,spine.map(()=>0),12)
  }
  // Sprigs have a central stem, a drooping outer tip and two folded sides.
  // Each grows in a different direction. Their orientation is world-fixed.
  function sprig(root,ph,size,lift,bend){
    const f=vec(Math.cos(ph),lift,Math.sin(ph)).normalize()
    const across=vec(-f.z,signed()*.81,f.x).normalize()
    const n=across.clone().cross(f).normalize()
    const twist=signed()*.28
    for(let j=0;j<=3;j++)for(let i=0;i<=2;i++){
      const t=j/3,w=(i-1)*.5
      const p=root.clone().addScaledVector(f,t*size).addScaledVector(across,w*size)
      p.y+=size*(.13*Math.sin(3.14*t)-.27*t*t-.34*Math.abs(w)+w*t*twist)
      const normal=n.clone().addScaledVector(across,w*.84).addScaledVector(f,.47*t).normalize()
      vertex(p,normal.multiplyScalar(1+bend),w+.5,1-t,root)
      if(i&&j){
        const k=pos.length/3-1
        indices.push(k-4,k-3,k,k-4,k,k-1)
      }
    }
  }
  function spray(root,dir,length,width,tier,bend){
    const next=root.clone().addScaledVector(dir,length)
    const amount=bend+.068+.09*(3-tier)
    const middle=root.clone().lerp(next,.47)
    middle.x+=.17*signed()*length
    middle.y-=.09*length
    limb([root,middle,next],[width,.74*width,.49*width],[bend,(amount+bend)*.5,amount],4)
    const ph=random()*6.28
    if(tier>0){
      for(let j=0;j<3;j++){
        const a=ph+2.09*j+.33*signed()
        const onward=vec(Math.cos(a),signed()*.86-.14,Math.sin(a)).addScaledVector(dir,1.02).normalize()
        spray(next,onward,length*(.50+.28*random()),width*.52,tier-1,amount)
      }
    }else for(let j=0;j<5;j++){
      const t=.31+.69*j/4
      const stem=t<.47?root.clone().lerp(middle,t/.47):middle.clone().lerp(next,(t-.47)/.53)
      sprig(stem,ph+j*2.4,1.26+1.02*random(),signed()*.81+.14,mix(bend,amount,t))
    }
  }
  for(const side of [-1,1]){
    const y=cordPoint(side*17)[1]
    const path=[[21,-6,15,1.38],[20,3,14,.86],[19,8.8,12,.58],[19.4,12,8,.39],
      [19,12.76,3,.315],[17.6,y+3.3,-2,.214],[17.5,y+1.2,-8,.157],[17,y,-12,.123],
      [15.4,y+.66,-12.6,.098],[13.5,y+1.1,-13.7,.053]].map(([x,h,z,r])=>{
        const p=vec(side*x,h,z)
        p.radius=r
        return p
      })
    trunk(path)
    for(const p of path.slice(2)){
      for(let i=0;i<3;i++){
        const dir=vec(-side*(.2+random()),signed()+.53,signed()*1.7).normalize()
        spray(p,dir,2.28+random()*1.38,p.radius*.32,2,0)
      }
    }
  }
  const mesh=meshData(pos,tex,indices,nor)
  mesh.attributes.joint={array:new Float32Array(joints),itemSize:3,count:joints.length/3}
  return mesh
}
function meshData(position,uv,indices,normal){
  const attr=(values,itemSize)=>{
    const array=new Float32Array(values)
    return {array,itemSize,count:array.length/itemSize}
  }
  return {attributes:{position:attr(position,3),uv:attr(uv,2),normal:attr(normal||position.length,3)},
    index:{array:new Uint16Array(indices),count:indices.length}}
}
function votiveFlags(){
  const pos=[],uv=[],indices=[],hinges=[]
  const radius=173,scale=2.02*radius/2172
  let id=0
  function anchor(s,y){
    const a=-.41-(1-s/2172)*2.02
    const h=3+(.638*724-y)*scale
    pos.push(radius*Math.sin(a),h,-radius*Math.cos(a))
  }
  for(const {count,drop,knots,end} of prayerLines){
    const left=knots[0][0],pitch=(knots.at(-1)[0]-left)/count
    const line=end?[...knots,end]:knots
    for(let j=0;j<line.length;j++){
      const [x,h]=line[j],k=pos.length/3
      for(const offset of [0,.93]){
        anchor(x,h+offset)
        hinges.push(0,0,0);uv.push(0,-1)
      }
      if(j)indices.push(k-2,k-1,k,k,k-1,k+1)
    }
    for(let i=0;i<count;i++,id++){
      const length=scale*drop*(1+.109*Math.sin(41*id))
      for(let y=0;y<=5;y++)for(let x=0;x<=3;x++){
        const u=x/3,v=y/5
        const s=left+pitch*(i+.056+.885*u+.034*Math.sin(id*2.37))
        anchor(s,lineHeight(knots,s))
        hinges.push(length*(1+.057*Math.sin(4.1*u+id)),v,id)
        uv.push(((id+1)%5+.04+.92*u)/5,.02+.96*v)
        if(x&&y){
          const k=pos.length/3-1
          indices.push(k-5,k-4,k,k-5,k,k-1)
        }
      }
    }
  }
  return meshData(pos,uv,indices,hinges)
}
// The line is tied to two boughs. Each panel has its own mass, grain
// and hem. Positions and normals share one dynamic draw for the line.
function prayerFlags(panelCount){
  const positions=[],coords=[],indices=[]
  const cols=8,rows=10,stride=cols+1
  function panel(nx,ny,vertex){
    const start=positions.length/3
    for(let y=0;y<=ny;y++)for(let x=0;x<=nx;x++){
      const [a,b,c,u,v]=vertex(x/nx,y/ny)
      positions.push(a,b,c);coords.push(u,v)
      if(x&&y){
        const i=start+y*(nx+1)+x,j=i-nx-1
        indices.push(j-1,j,i-1,i-1,j,i)
      }
    }
  }
  panel(180,1,(u,v)=>{
    const [x,y,z]=cordPoint(-17+u*34)
    return [x,y-.026*v,z+.012*v,u,-1]
  })
  const start=positions.length/3
  for(let i=0;i<panelCount;i++)panel(cols,rows,(u,v)=>{
    const [x,y,z]=cordPoint(-12.07+.712*(i+.045+.90*u))
    const wave=Math.sin(i*5+u*9+v*1.6)
    const length=1.082+.056*Math.cos(i*6.98)
    return [x+.086*v,y-length*v+.021*v*wave,z+v*(.055*wave+.075*Math.sin(5*u+i)-.21),
      ((i%5)+.014+.972*u)/5,.01+.98*v]
  })
  const mesh=meshData(positions,coords,indices)
  mesh.cloth=new Cloth(mesh.attributes,start,stride,rows)
  return mesh
}
function breezeAt(t){
  return .51+.235*Math.sin(.81*t)+.157*Math.sin(1.33*t+2.27)+.072*Math.cos(.37*t)
}
// Fixed-step Verlet integration. The eye, frame rate and current level
// of detail play no part in the motion. Only the lower edges are free.
class Cloth {
  constructor(attrs,start,stride,rows){
    const p=this.points=attrs.position.array
    this.normals=attrs.normal.array
    this.previous=p.slice()
    this.start=start
    this.stride=stride
    this.rows=rows
    this.panelSize=stride*(rows+1)
    const links=[],warp=[]
    const tie=(i,j,k)=>{
      const pinned=(j-start)%this.panelSize<stride
      i*=3;j*=3
      const d=Math.hypot(p[i]-p[j],p[i+1]-p[j+1],p[i+2]-p[j+2])
      links.push(i,j,d,pinned?k:k*.5,pinned?0:k*.5)
    }
    for(let i=start;i<p.length/3;i++){
      const u=(i-start)%stride,v=Math.floor((i-start)%this.panelSize/stride)
      if(!v)continue
      tie(i,i-stride,1)
      warp.push(links[links.length-3])
      if(u)tie(i,i-1,.95)
      if(u)tie(i,i-stride-1,.57)
      if(u<stride-1)tie(i,i-stride+1,.57)
      if(u>1)tie(i,i-2,.21)
      if(v>1)tie(i,i-2*stride,.29)
    }
    this.links=new Float32Array(links)
    this.warp=new Float32Array(warp)
    this.updateNormals()
    this.tick=0
  }
  step(t){
    const p=this.points,last=this.previous
    const air=breezeAt(t)
    const g=31/(60*60)
    for(let first=this.start;first<p.length/3;first+=this.panelSize){
      const x=p[first*3],wave=t-.146*x-1.08
      const pulse=Math.sin(1.71*wave)+.42*Math.sin(2.84*wave-.89)
      const pressure=.077+air*(.517+.306*pulse)+.059*pulse
      const crosswind=.217+.088*Math.sin(wave*1.76)
      const weight=1+.087*Math.sin(6*x)
      for(let y=1;y<=this.rows;y++){
        const v=y/this.rows,a=wave-v*.31
        const roll=.125*Math.sin(6.21*a-2.09*x)
        const twist=.156*Math.sin(7.27*a+.81*x)
        for(let u=0;u<this.stride;u++){
          const i=(first+y*this.stride+u)*3
          const corner=2*u/(this.stride-1)-1
          const eddy=Math.sin(13.41*a+corner*3.72+x*2.86)
          const push=weight*pressure*(1+roll+corner*twist+eddy*v*.26)
          const dx=(p[i]-last[i])*.925+g*(push*crosswind+.042*twist)
          const dy=(p[i+1]-last[i+1])*.925-g*(1-.18*push)
          const dz=(p[i+2]-last[i+2])*.925-g*push
          last[i]=p[i];last[i+1]=p[i+1];last[i+2]=p[i+2]
          p[i]+=dx;p[i+1]+=dy;p[i+2]+=dz
        }
      }
    }
    // Warp, weft, diagonals and a weaker resistance to sharp creases.
    const links=this.links
    for(let pass=0;pass<3;pass++){
      for(let k=0;k<links.length;k+=5){
        const i=links[k],j=links[k+1]
        const x=p[j]-p[i],y=p[j+1]-p[i+1],z=p[j+2]-p[i+2]
        const d=1-links[k+2]/Math.sqrt(x*x+y*y+z*z+1e-12)
        const a=d*links[k+3],b=d*links[k+4]
        p[i]+=x*a;p[i+1]+=y*a;p[i+2]+=z*a
        p[j]-=x*b;p[j+1]-=y*b;p[j+2]-=z*b
      }
    }
    // A final sweep from the sewn seam down prevents cumulative
    // elongation under load without needing extra solver iterations.
    let k=0
    for(let first=this.start;first<p.length/3;first+=this.panelSize){
      for(let point=first+this.stride;point<first+this.panelSize;point++){
        const i=point*3,j=i-this.stride*3
        const x=p[i]-p[j],y=p[i+1]-p[j+1],z=p[i+2]-p[j+2]
        const d=this.warp[k++]/Math.sqrt(x*x+y*y+z*z+1e-12)
        if(d<1){p[i]=p[j]+x*d;p[i+1]=p[j+1]+y*d;p[i+2]=p[j+2]+z*d}
      }
    }
  }
  updateNormals(){
    const p=this.points,n=this.normals
    for(let i=this.start;i<p.length/3;i++){
      const u=(i-this.start)%this.stride,v=(i-this.start)%this.panelSize
      const k=i*3
      const a=u?k-3:k,b=u<this.stride-1?k+3:k
      const c=v<this.stride?k:k-3*this.stride,d=v>=this.panelSize-this.stride?k:k+3*this.stride
      const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
      const l=p[d]-p[c],m=p[d+1]-p[c+1],r=p[d+2]-p[c+2]
      n[k]=y*r-z*m;n[k+1]=z*l-x*r;n[k+2]=x*m-y*l
    }
  }
  advance(time){
    const target=Math.floor(time*60+1e-6)
    if(target<=this.tick)return false
    this.tick=Math.max(this.tick,target-9)
    while(this.tick<target)this.step(++this.tick/60)
    this.updateNormals()
    return true
  }
}
// Two small gliders. The leading edge and trailing fingers fold at the
// wrist on a recovery stroke. The turn and bank are evaluated in flight.
function gliders(){
  const position=[],uv=[],indices=[]
  for(let bird=0;bird<2;bird++){
    const strip=rows=>{
      const start=position.length/3
      for(const [x,y,z,a,b,c] of rows){
        const i=position.length/3
        position.push(x,y,z,a,b,c)
        uv.push(0,bird,1,bird)
        if(i>start)indices.push(i-2,i-1,i,i,i-1,i+1)
      }
    }
    for(const side of [-1,1]){
      strip([[0,.03,-.136,0,.034,.187],[.32,.123,-.117,.32,.127,.156],
        [.6,.106,-.192,.61,.116,.124],[.81,.073,-.17,.81,.079,.07],
        [1.,.061,-.117,.987,.04,-.022]].map(([x,y,z,a,b,c])=>[side*x,y,z,side*a,b,c]))
    }
    strip([[0,0,-.313,0,.046,-.301],[-.091,-.056,-.149,.092,.066,-.149],
      [-.042,-.028,.157,.042,.026,.157],[-.124,.041,.37,.125,.052,.378]])
  }
  return meshData(position,uv,indices)
}
function models(){
  const lathe=(profile,n)=>new THREE.LatheGeometry(profile.map(p=>new THREE.Vector2(...p)),n)
  const stick=lathe([
    [.001,0],[.072,0],[.093,.007],[.107,.022],[.111,.04],[.111,.621],[.109,.64],
    [.10,.654],[.087,.655],[.089,.665],[.089,.684],[.082,.692],[.078,.7],[.074,.743],
    [.073,.827],[.078,1.19],[.084,1.38],[.089,1.505],[.086,1.548],[.079,1.573],
    [.054,1.589],[.026,1.596],[.001,1.598]],52)
  return {
    deck:new THREE.PlaneGeometry(2,2),
    // The narrow crop can show a longer string without covering the menu.
    flags:prayerFlags(11),portraitFlags:prayerFlags(15),votive:votiveFlags(),canopy:canopy(),gliders:gliders(),
    metal:lathe(vessel,168),
    liquid:lathe(Array.from({length:39},(_,j)=>[1-j/38,0]),132),
    fabric:new THREE.TorusGeometry(.575,.167,28,148).rotateX(-Math.PI/2).scale(1,.72,1).translate(0,.121,0),
    mallet:stick,drops:new THREE.SphereGeometry(1,12,9),
    stream:lathe([[.001,0],[.044,.012],...Array.from({length:93},(_,k)=>[.022+.00013*k,.032+k*.053])],14)
  }
}

class BowlGL {
  constructor(gl,art){
    this.gl=gl;this.programs={};this.meshes={};this.atlas=[]
    this.textureLimit=gl.getParameter(gl.MAX_TEXTURE_SIZE)
    for(const name of ['metal','deck','shade','flags','votive','canopy','gliders','liquid','mallet','drops','fabric','matte'])this.programs[name]=this.program(name)
    for(const [key,geo] of Object.entries(models()))this.meshes[key]=this.upload(geo)
    this.multisample=gl.getParameter(gl.SAMPLES)>1
    this.background=gl.createFramebuffer()
    const maps=[hammeredMap(),art.walnut,art.sky,art.cedar,art.craft,art.prayer,art.khaden,hillsideMap(),null,art.chorten,art.range,weatherMap(),art.spurs,art.bark,art.ficus,art.gompa]
    const aniso=gl.getExtension('EXT_texture_filter_anisotropic')
    maps.forEach((source,i)=>{
      // Unit 8 holds the cached floor and contact shadows.
      if(!source)return
      let tex=gl.createTexture()
      gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,tex)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
      for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D,axis,source.data?gl.REPEAT:gl.MIRRORED_REPEAT)
      if(aniso && (source===art.cedar || source===art.khaden)){
        const limit=gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)
        gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,limit))
      }
      if(source.data)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,source.width,source.height,0,gl.RGBA,gl.UNSIGNED_BYTE,source.data)
      else if(source===art.chorten||source===art.spurs){
        tex=this.cleanMatte(tex,source,i,source===art.chorten)
      }else{
        const cutout=source===art.gompa||source===art.range||source===art.ficus
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,cutout)
        this.uploadImage(source)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
      }
      gl.generateMipmap(gl.TEXTURE_2D);this.atlas[i]=tex
    })
    this.layer=gl.createTexture()
    gl.activeTexture(gl.TEXTURE8);gl.bindTexture(gl.TEXTURE_2D,this.layer)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.clearColor(0,0,0,0);gl.enable(gl.DEPTH_TEST)
  }
  // Resolve the white sky between needles once, before generating the
  // mip chain. Every level stores coverage-weighted RGB and true alpha.
  cleanMatte(source,image,unit,stupa){
    const gl=this.gl
    const {width,height}=this.uploadImage(image)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    const tex=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D,tex)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.background)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0)
    gl.bindTexture(gl.TEXTURE_2D,source)
    gl.viewport(0,0,width,height)
    const id=matrix().elements
    this.draw('matte',{view:id,model:id,optics:[0,0,0,0],source:unit,lamps:7,stupa:+stupa},'deck')
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.deleteTexture(source)
    gl.bindTexture(gl.TEXTURE_2D,tex)
    return tex
  }
  uploadImage(image){
    // Some mobile contexts cap the long side of a panorama at 2048.
    const gl=this.gl,scale=this.textureLimit/Math.max(image.width,image.height)
    if(scale<1){
      const small=document.createElement('canvas')
      small.width=Math.round(image.width*scale);small.height=Math.round(image.height*scale)
      small.getContext('2d').drawImage(image,0,0,small.width,small.height)
      image=small
    }
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image)
    return image
  }
  setSky(image){
    // Only the central vista changes with the time and selected place.
    const gl=this.gl
    gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.atlas[2])
    this.uploadImage(image)
    gl.generateMipmap(gl.TEXTURE_2D)
  }
  program(name){
    const gl=this.gl,p=gl.createProgram()
    const vertex={liquid:shaders.surface,drops:shaders.particles,canopy:shaders.branches,gliders:shaders.flight,votive:shaders.pennant}[name]||shaders.vertex
    for(const [kind,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,shaders[name]]]){
      const s=gl.createShader(kind)
      gl.shaderSource(s,src);gl.compileShader(s);gl.attachShader(p,s);gl.deleteShader(s)
    }
    gl.linkProgram(p)
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(name+': '+gl.getProgramInfoLog(p))
    const slots=[]
    for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){
      const u=gl.getActiveUniform(p,i)
      slots.push([u.name.split('[')[0],u.type,gl.getUniformLocation(p,u.name)])
    }
    return {p,slots}
  }
  upload(geometry){
    const gl=this.gl,vao=gl.createVertexArray()
    gl.bindVertexArray(vao)
    const updates=[]
    const buffer=(kind,src,dynamic=false)=>{
      const handle=gl.createBuffer()
      gl.bindBuffer(kind,handle)
      gl.bufferData(kind,src,dynamic?gl.DYNAMIC_DRAW:gl.STATIC_DRAW)
      if(dynamic)updates.push([handle,src])
    }
    for(const [i,name] of ['position','normal','uv','joint'].entries()){
      const attr=geometry.attributes[name]
      if(!attr)continue
      buffer(gl.ARRAY_BUFFER,attr.array,geometry.cloth&&i<2)
      gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,attr.itemSize,gl.FLOAT,false,0,0)
    }
    buffer(gl.ELEMENT_ARRAY_BUFFER,geometry.index.array)
    return {vao,count:geometry.index.count,cloth:geometry.cloth,updates}
  }
  draw(name,u,mesh=name){
    const gl=this.gl,{p,slots}=this.programs[name],{vao,count,cloth,updates}=this.meshes[mesh]
    gl.useProgram(p);gl.bindVertexArray(vao)
    if(cloth?.advance(u.wind)){
      for(const [buffer,data] of updates){
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
        gl.bufferSubData(gl.ARRAY_BUFFER,0,data)
      }
    }
    for(const [key,type,loc] of slots){
      let v=u[key]
      switch(type){
        case gl.SAMPLER_2D:gl.uniform1i(loc,v);break
        case gl.FLOAT_MAT4:gl.uniformMatrix4fv(loc,false,v);break
        case gl.FLOAT_VEC2:gl.uniform2fv(loc,v);break
        case gl.FLOAT_VEC3:gl.uniform3fv(loc,v);break
        case gl.FLOAT_VEC4:gl.uniform4fv(loc,v);break
        default:gl.uniform1f(loc,v)
      }
    }
    const blended=mesh==='stream'||u.shown<1
    if(blended){
      gl.enable(gl.BLEND)
      gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
    }
    gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,0)
    if(blended)gl.disable(gl.BLEND)
  }
  render(frame){
    const gl=this.gl
    gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    // Only the wood, rug and contact shadows are baked. A transparent
    // pixel of this cache exposes the moving world in the next pass.
    gl.depthMask(false)
    if(this.lastView!==frame.layout){
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.background)
      if(w!==this.layerW||h!==this.layerH){
        gl.activeTexture(gl.TEXTURE8);gl.bindTexture(gl.TEXTURE_2D,this.layer)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.layer,0)
        this.layerW=w;this.layerH=h
      }
      this.draw('deck',frame.deck)
      gl.bindFramebuffer(gl.FRAMEBUFFER,null)
      this.lastView=frame.layout
    }
    this.draw('shade',frame.deck,'deck')
    gl.depthMask(true)
    if(frame.flight)this.draw('gliders',frame.flight)
    if(frame.votive)this.draw('votive',frame.votive)
    if(frame.trees){
      // Coverage is already resolved against the sky. Keep canvas alpha
      // opaque or the page beneath will show through a second time.
      gl.colorMask(true,true,true,false)
      const coverage=this.multisample?gl.SAMPLE_ALPHA_TO_COVERAGE:gl.BLEND
      if(!this.multisample)gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
      gl.enable(coverage)
      this.draw('canopy',frame.trees)
      gl.disable(coverage)
      gl.colorMask(true,true,true,true)
    }
    if(frame.flags)this.draw('flags',frame.flags,frame.deck.size[0]<1.13*frame.deck.size[1]?'portraitFlags':'flags')
    for(const bowl of frame.bowls){
      for(const item of bowl)this.draw(...item)
    }
  }
}

// One fixed perspective lens for the view, geometry and all pointer rays.
// The optical centre stays put as the neck rotates. A rigid camera must
// give the same change of angle for a stroke anywhere on the trackpad.
const vec=(...v)=>new THREE.Vector3(...v)
const matrix=()=>new THREE.Matrix4()
const distance=3.92
function turnView(camera,tilt,yaw,x,y,toX,toY){
  const gain=.96/camera.focal
  return [tilt+(y-toY)*gain,yaw+(toX-x)*gain]
}
function headCamera(w,h,cx,aimY,radius,seat,tilt,yaw,zoom=1,lens=distance,offset=seat>1?0:10*radians){
  const pitch=tilt-offset,neutral=seat-offset
  const s=Math.sin(pitch), c=Math.cos(pitch), a=Math.sin(yaw), b=Math.cos(yaw)
  const home=vec(0,1+lens*Math.sin(seat),lens*Math.cos(seat))
  const eye=home.clone()
  if(seat<1){
    // The eyes are forward of and above the neck joint. Yaw about the
    // vertical axis at the neck, then nod about its local lateral axis.
    // Relative to a 17 cm bowl radius the lever is about 9 cm by 5 cm.
    const reach=t=>.52*Math.cos(t)+.31*Math.sin(t)
    const rise=t=>.31*Math.cos(t)-.52*Math.sin(t)
    const arm=reach(tilt)
    eye.x=-a*arm
    eye.y+=rise(tilt)-rise(seat)
    eye.z+=reach(seat)-b*arm
  }
  const right=vec(b,0,-a), down=vec(a*s,-c,b*s), forward=vec(-a*c,-s,-b*c)
  const base=radius*lens*Math.cos(offset), focal=base*zoom
  const cy=aimY-focal*Math.tan(offset),homeY=aimY-base*Math.tan(offset)
  const projection=matrix().set(
    right.x,right.y,right.z,-right.dot(eye),
    -down.x,-down.y,-down.z,down.dot(eye),
    forward.x,forward.y,forward.z,-forward.dot(eye),
    0,0,0,1)
  const optics=[2*focal/w,2*focal/h,2*cx/w-1,1-2*cy/h]
  function ray(x,y){
    const u=(x-cx)/focal,v=(y-cy)/focal
    return forward.clone().addScaledVector(right,u).addScaledVector(down,v)
  }
  // Solve the desired rest framing once in the neutral pose. Even in a
  // trio every base sits on y=0, and all bowls share the same perspective.
  function seatAt(x,y,r){
    const u=(x-cx)/base, v=(y-homeY)/base
    const d=home.y/(Math.sin(neutral)+v*Math.cos(neutral)+r/base)
    return [u*d,home.z+d*(v*Math.sin(neutral)-Math.cos(neutral)),r*d/base]
  }
  function bowl(place){
    const [ox,oz,scale]=place
    const localEye=eye.clone().sub(vec(ox,0,oz)).multiplyScalar(1/scale)
    const mat=projection.clone().multiply(matrix().makeScale(scale,scale,scale).setPosition(ox,0,oz))
    function depth(p){
      return p.dot(forward)-localEye.dot(forward)
    }
    function point(p){
      const v=p.clone().sub(localEye),z=depth(p),x=v.dot(right)
      return [cx+x*focal/z,cy+v.dot(down)*focal/z]
    }
    const centre=vec(0,1,0)
    const z=depth(centre)
    const [x,y]=z>.1?point(centre):[-4*w,-4*h]
    const r=focal/Math.max(1,z)
    function locate(dx,dy){
      const dir=ray(x+dx*r,y+dy*r)
      if(z<=.1)return {x:dx*r,y:dy*r,a:Math.atan2(dy,dx),r:1000}
      if(dir.y>=-.0001){
        // The hand may trace an arc above the horizon. Preserve the
        // limiting bearing there without reporting a physical contact.
        const u=(localEye.y-1)*dir.x-localEye.x*dir.y
        const v=(localEye.y-1)*dir.z-localEye.z*dir.y
        return {x:dx*r,y:dy*r,a:Math.atan2(v,u),r:1000}
      }
      const t=(1-localEye.y)/dir.y
      const u=localEye.x+dir.x*t,v=localEye.z+dir.z*t
      return {x:u*r,y:v*r,a:Math.atan2(v,u),r:Math.hypot(u,v)}
    }
    function slide(dx,dy,p){
      const [sx,sy]=point(p)
      return ray(sx+dx*r,sy+dy*r).multiplyScalar(depth(p)).add(localEye).sub(p)
    }
    const view={point,eye:localEye.toArray(),view:mat.elements,locate,depth,slide,lens,seat}
    return {x,y,r,view,place}
  }
  const uniforms={camera:[cx,cy,focal],eye:eye.toArray(),right:right.toArray(),
    down:down.toArray(),forward:forward.toArray()}
  return {focal,home,lens,aimY,ray,seatAt,bowl,uniforms,optics,projection:projection.elements}
}

const finishes=[[1.,.727,.46],[1.12,.546,.348],[.86,.85,.84]]
const ease=x=>x*x*(3-2*x)
// The pad is a rounded cylinder. Project its axis on the radial section of
// the bowl and find the closest permissible pivot for this particular lean.
function wallClearance(height, outward, up) {
  let distance = 1.1
  if (up < .42) return distance
  const pad = .111
  const across2 = Math.max(0, 1 - outward * outward - up * up)
  const offset = pad * outward / Math.hypot(outward, up)
  for (let i = 1; i <= 18; i++) {
    const [r, y] = vessel[i]
    const along = clip((y - height - offset) / up, .04 - pivot, .62 - pivot)
    const dy = y - height - up * along
    if (Math.abs(dy) < pad) {
      const radius = r + Math.sqrt(pad * pad - dy * dy)
      distance = Math.max(distance, Math.sqrt(radius * radius - across2 * along * along) - outward * along)
    }
  }
  return distance
}
function stickPose(p, s, compact) {
  const {rest, lift, angle, wrist, gap, recoil} = p
  const up = vec(0, 1, 0), radial = vec(Math.cos(angle), 0, Math.sin(angle))
  const tangent = vec(-radial.z, 0, radial.x)
  // A right-handed grip: the elbow stays on the player's side of the
  // bowl. On the far arc the arm reaches out while the wrist tilts in.
  // The lean varies continuously with reach, even when turning around.
  const reachAcross = .5 - radial.z*.5
  const high = ease(clip((s.seat - 47) / 36))
  const lateral = .42 + .14*reachAcross
  const grip = vec(lateral,1,.31 + .5*reachAcross*reachAcross + .41*high)
    .addScaledVector(tangent,.19*wrist)
    .addScaledVector(radial,.055 + recoil*.68 + gap*.16)
  grip.x -= radial.x*.125
  if(compact){
    // Bring the hand over the rim as the pad approaches the right edge
    // of a phone. Keep the same contact angle and the same length of wood.
    const tuck=ease(clip((radial.x+.22*radial.z+.06)/1.03))
    grip.x=mix(grip.x,-.41-.035*radial.z,tuck)
    grip.z-=.125*tuck*(1-high)
  }
  // Keep the shaft broadside to the line of sight when the camera is high.
  // A gentle roll of the hand prevents the grip from vanishing behind the tip.
  const tilt = s.seat*radians
  const rise = distance*Math.sin(tilt)+.1
  const sightX = -1.11*radial.x/rise
  const sightZ = (distance*Math.cos(tilt)-1.11*radial.z)/rise
  const rollAside = Math.exp(-(((grip.z-sightZ)/.47)**2))
  grip.x += rollAside * Math.max(0,sightX + .49 - grip.x)
  grip.normalize()
  const q = new THREE.Quaternion().setFromUnitVectors(up, vec(rest.dx, 0, rest.dz))
  q.slerp(new THREE.Quaternion().setFromUnitVectors(up, grip), lift + .46 * lift * (1 - lift))
  const shaft = up.clone().applyQuaternion(q)
  const height = .111 + pivot * shaft.y + .556 * ease(lift) +
    lift * (.011 * radial.z + .021 * wrist * radial.x + gap * .18 + recoil * .48)
  const wall = wallClearance(height, shaft.dot(radial), shaft.y)
  const blend = ease(lift)
  const reach = mix(rest.radius, wall + gap + recoil, blend) + .16 * lift * (1 - lift)
  const contact = radial.clone().multiplyScalar(Math.max(wall, reach))
  contact.y = height
  const position = contact.addScaledVector(shaft, -pivot)
  const roll = lift * (.19 * radial.x + .24 * wrist)
  q.multiply(new THREE.Quaternion().setFromAxisAngle(up, roll))
  return {position, q}
}
// A fraction along the projected shaft is not the same fraction along
// the wood. Recover the material point once, on pointer down.
function gripPoint({rod,view,r}, drag) {
  if (drag.wood == null) {
    const a=view.depth(rod.tip),b=view.depth(rod.end)
    drag.wood=drag.handle*a/mix(b,a,drag.handle)
  }
  const point = rod.tip.clone().lerp(rod.end,drag.wood)
  const [x,y] = view.point(point)
  drag.anchor ??= [x-r*drag.baseX,y-r*drag.baseY]
  return {point, view, along:.103+1.407*drag.wood, q:rod.q,
    baseX:(x-drag.anchor[0])/r, baseY:(y-drag.anchor[1])/r,
    dx:0, dy:0, trailX:0, trailY:0, blend:0}
}
function holdRod(position,q,grip) {
  const {view,point,along,dx,dy,blend} = grip
  const lift = ease(clip(Math.hypot(dx,dy)/.65))
  // Let the wrist tip the wood up a little on pickup. The fingers stay
  // fixed while the heavier padded end pivots around them.
  const rotation = grip.q.clone().slerp(new THREE.Quaternion(),.19*lift)
  const shaft = vec(0,1,0).applyQuaternion(rotation)
  // Only the head trails the hand. Limit the tilt on a fast reversal.
  const trail = view.slide(dx-grip.trailX,dy-grip.trailY,point).clampLength(0,.16)
  const lean = shaft.clone().addScaledVector(trail,.52)
  lean.y = Math.max(0,lean.y)
  lean.normalize()
  rotation.premultiply(new THREE.Quaternion().setFromUnitVectors(shaft,lean))
  const at = point.clone().add(view.slide(dx,dy,point))
  // Drawing down towards the player would push the pad through the mat.
  // Come closer on the same viewing ray, preserving the screen position.
  const floor = .111 + lean.y*along + .075*lift
  const eye = vec(...view.eye)
  if (at.y < floor && eye.y > floor) at.lerp(eye,(floor-at.y)/(eye.y-at.y))
  at.addScaledVector(lean,-along)
  position.lerp(at,1-blend)
  q.slerp(rotation,1-blend)
}
function striker(p, s, compact) {
  const {position, q} = stickPose(p, s, compact)
  const up = vec(0, 1, 0)
  if (p.flight) {
    const {from, progress} = p.flight
    // Continue a pickup into a reach across the opening when the pointer
    // moves on. Avoid changing the arc's direction at the angle seam.
    const crossing = Math.max(p.flight.crossing, ease(clip((Math.abs(wrapAngle(p.angle-from.angle))-.72)/.9)))
    const start = stickPose(from, s, compact)
    const fraction = ease(progress)
    const over = ease(clip((progress - .285) / .495))
    const height = mix(start.position.y, position.y, fraction)
    // Nearby placements follow the outside wall. For a large change of
    // bearing, lift clear of the lip before moving across the opening.
    const a = Math.atan2(start.position.z, start.position.x)
    const b = Math.atan2(position.z, position.x)
    const arc = a + wrapAngle(b - a) * fraction
    const reach = mix(Math.hypot(start.position.x, start.position.z), Math.hypot(position.x, position.z), fraction)
      + .124 * Math.sin(progress * Math.PI)
    position.x = mix(Math.cos(arc) * reach, mix(start.position.x, position.x, over), crossing)
    position.z = mix(Math.sin(arc) * reach, mix(start.position.z, position.z, over), crossing)
    const arcHeight = Math.sin(progress*Math.PI)
    position.y = height + arcHeight*(.11 + 1.01*crossing)
    position.x += .072 * arcHeight*arcHeight * crossing
    q.slerp(start.q, 1 - fraction)
  }
  if (p.carry) holdRod(position,q,p.carry)
  const shaft = up.clone().applyQuaternion(q)
  const model = matrix().compose(position, q, vec(1, 1, 1))
  return {
    model: model.elements, q,
    tip: position.clone().addScaledVector(shaft, .103),
    end: position.clone().addScaledVector(shaft, 1.51)
  }
}
// A narrow portrait crop must still leave both ends of the resting mallet
// on screen in the initial view.
function restHalfWidth(rest,tilt,lens){
  const {angle:a,dx,dz}=rest
  const side=l=>{
    const x=rest.radius*Math.cos(a)+dx*l
    const z=rest.radius*Math.sin(a)+dz*l
    return Math.abs(x)*lens/(lens+.889*Math.sin(tilt)-z*Math.cos(tilt))
  }
  return Math.max(side(-pivot),side(1.598-pivot))+.17
}
// The low sill, trees and cord keep their world positions through a turn.
function veranda(deck,camera){
  const y=1+camera.lens*Math.sin(seated*radians),z=camera.lens*Math.cos(seated*radians)
  const scale=(z+deck.rear)/15.4
  deck.side=15.4*scale
  return matrix().makeScale(scale,scale,scale).setPosition(0,y-2.86*scale,z-4.4*scale).elements
}
function sceneFrame(units,t,s,w,h){
  const {day,light,twilight}=sunlight[s.place===2?'night':s.lightMode||currentLight(s.daytime)]
  const common={jet:0,wood:1,hammer:0,craft:4,cedar:3,rug:6,sky:2,gompa:15,chorten:9,ridge:10,weather:11,spurs:12,bark:13,ficus:14,lamps:7,wind:s.wind??0,air:s.air??.5,day,light,twilight,studioLight:+(s.place===2),
    optics:s.camera.optics,valley:+(s.place===1),sunDir:skySource(s.place,day),
    pixelCone:1/(s.camera.focal*(s.pixelRatio||1)),
    time:(t*.001)%4096,quality:s.quality,tool:s.tool}
  const id=matrix().elements
  const deck={...common,layer:8,model:id,view:id,seats:Array(12).fill(0),starts:Array(12).fill(0),ends:Array(12).fill(0),
    lod:Math.max(0,Math.log2(1080*common.pixelCone)),
    size:[w,h],...s.camera.uniforms,optics:[0,0,0,0],rear:11.2}
  const bowls=[]
  for(const u of units){
    const {view,place}=u.geom
    const compact=w<h*1.13
    const j=u.i,i=j*4
    if(!u.pose.rest)u.pose.advance(t,s.multi?ensembleRest:compact?narrowRest:wideRest)
    const shown=s.multi?u.pose.shown:1,active=shown>0
    const rod=striker(u.pose,s,compact)
    u.geom.rod=rod
    u.geom.stick=shown>.3&&view.depth(rod.tip)>0&&view.depth(rod.end)>0?[view.point(rod.tip),view.point(rod.end)]:null
    const [cx,cz,scale]=place
    deck.seats.splice(i,4,cx,cz,scale,1)
    deck.rear=Math.max(deck.rear,1.38*scale-cz)
    for(const [point,list] of [[rod.tip,deck.starts],[rod.end,deck.ends]]){
      list.splice(i,4,cx+point.x*scale,cz+point.z*scale,point.y,shown)
    }
    const energy=u.level(t),water=waterY(s.fill),wet=wetRadius(water)
    const knocks=[]
    for(let k=0;k<3;k++){
      const hit=u.ripples.at(-1-k)
      if(hit)knocks.push(Math.cos(hit.a)*.85*wet,Math.sin(hit.a)*.85*wet,(t-hit.t)/1000,hit.v)
      else knocks.push(0,0,10,0)
    }
    const phase=common.time*(4.5+j*.75)+j
    const uniforms={...common,eye:view.eye,view:view.view,tip:rod.tip.toArray(),handle:rod.end.toArray(),
      model:id,tint:finishes[j],energy,water:water,phase,wetRadius:wet,knocks,flow:s.flow,pourPoint:[-.28,-.1]}
    const queue=[['fabric',uniforms],['metal',uniforms]]
    if(s.fill>.002){
      queue.push(['liquid',{...uniforms,model:matrix().makeScale(wet,1,wet).setPosition(0,water,0).elements}])
      if(s.flow>.015){
        queue.push(['drops',{...uniforms,jet:1,model:matrix().makeScale(s.flow,1,s.flow).setPosition(-.28,water,-.1).elements},'stream'])
      }
      if(energy>.54||s.flow>.12){
        const power=clip(Math.max(0,energy-.54)*2+s.flow)
        for(let k=0;k<(s.quality>.65?13:5);k++){
          const f=(common.time*(1.91+k*.063)+k*.43)%1
          const a=k*1.62+Math.floor((common.time*(1.91+k*.063)+k*.43)%23)*.27
          const d=power*(.009+.004*Math.sin(k*31))
          const radius=s.flow>.12?.2*f:wet*(.93-.29*f)
          const model=matrix().makeScale(d,d*1.3,d).setPosition(
            Math.cos(a)*radius+(s.flow>.12?-.28:0),
            water+4*f*(1-f)*power*(.16+.14*Math.cos(32*k)),
            Math.sin(a)*radius+(s.flow>.12?-.1:0))
          queue.push(['drops',{...uniforms,model:model.elements}])
        }
      }
    }
    if(active)queue.push(['mallet',{...uniforms,model:rod.model,shown}])
    bowls.push(queue)
  }
  const span=[2.56,1.71]
  if(s.multi)for(let i=0;i<units.length;i++){
    const [x,z,r]=deck.seats.slice(4*i,4*i+3)
    span[0]=Math.max(span[0],Math.abs(x)+1.32*r)
    span[1]=Math.max(span[1],Math.abs(z+.17)*1.36+1.6*r)
  }
  deck.matSize=span
  deck.rear=Math.max(deck.rear,span[1]+1.9)
  const cord=veranda(deck,s.camera)
  const structure={...common,view:s.camera.projection}
  const flags=s.place!==2&&!s.multi&&s.seat!==overhead?
    {...structure,time:s.wind??0,model:cord,weave:5}:null
  const trees=s.place===2?null:{...structure,model:cord,layer:8}
  const votive=trees?{...structure,model:id,layer:8,weave:5}:null
  const flight=trees&&day>.35&&s.motion?{...structure,model:id,layer:8}:null
  return {deck,trees,votive,flight,flags,bowls,layout:s}
}
