'use strict'
const clip=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const mix=(a,b,t)=>a+(b-a)*t
const radians=Math.PI/180
const seated=21, defaultZoom=.8
const panLimit=75*radians, cinemaPan=.055
const lookUp=-38, lookDown=78, overhead=86
const maxPitch=seat=>Math.min(89,Math.max(lookDown,seat+3))
const settings={place:0,amount:.76,tool:0,seat:seated,height:seated,elevation:seated,yaw:0,zoom:defaultZoom,cinema:false,motion:true,daytime:'auto'}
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
// Hours of the clock with the light that is fully there. One light turns into
// the next between two entries, and halfway through its name changes too.
const daylight=[[4.25,'night'],[5.75,'dawn'],[7.25,'dawn'],[8.75,'day'],[16.25,'day'],
  [17.75,'sunset'],[18.5,'sunset'],[19.5,'dusk'],[20.5,'night']]
function clockHour(date=new Date()){
  return date.getHours()+date.getMinutes()/60+date.getSeconds()/3600
}
function mixLight(a,b,t){
  return {day:mix(a.day,b.day,t),twilight:mix(a.twilight,b.twilight,t),
    light:a.light.map((v,i)=>mix(v,b.light[i],t))}
}
// The light of a named hour, or of this minute for «auto». `turn` is the way
// already gone from one named light to the other.
function lightAt(mode,hour=clockHour()){
  let from=mode,to=mode,turn=1
  if(!Object.hasOwn(sunlight,mode)){
    const i=daylight.findIndex(([h])=>hour<h),[start,a]=daylight.at(i<1?-1:i-1),[end,b]=daylight[Math.max(0,i)]
    from=a;to=b
    // Eight bits of colour cannot show a finer step than this.
    if(a!==b)turn=Math.round(256*ease((hour-start)/(end-start)))/256
  }
  return {...mixLight(sunlight[from],sunlight[to],turn),from,to,turn,mode:turn<.5?from:to}
}
// Bearings and apparent heights of the sun or moon on the two panoramas.
// These directions and the soft cast shadows never depend on head pose.
// Between the named hours the source glides from one place to the next.
function skySource(place,day,out=[0,0,0]){
  const valley=place===1,moon=1-smoothstep(.23,.46,day),high=smoothstep(.69,1,day)
  const az=mix(mix(valley?-.711:-.215,valley?-.342:-.215,moon),-.72,high)
  const alt=mix(mix(valley?.068:.117,valley?.209:.148,moon),.94,high)
  out[0]=Math.sin(az)*Math.cos(alt);out[1]=Math.sin(alt);out[2]=-Math.cos(az)*Math.cos(alt)
  return out
}
// As in the shaders.
const smoothstep=(a,b,x)=>ease(clip((x-a)/(b-a)))
const tableEdge=(tilt,single,portrait)=>(single?.42:portrait?.225:.33)*(1-smoothstep(25,58,tilt))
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
// Close the mouth at the same unit circle used by locate(). Each pair
// below it bounds one conical strip of the visible bronze.
const shoulder=[[1,1],...vessel.slice(1,16).reverse()]
function wetRadius(h){
  for(let j=21;j<vessel.length-1;j++){
    const [x,y]=vessel[j],[x1,y1]=vessel[j+1]
    if(h>=y1)return mix(x,x1,clip((h-y)/(y1-y)))
  }
  return 0
}
// A normal and patina map shared by the three vessels. The fourth channel
// records depth under the hammer. The ridges take a polish before the pits do.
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
    map[i+2]=255*clip(.14+.64*c/k+.21*rand())
    map[i+3]=255*clip(k)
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
// hill. A follows the open door and its patch of light on the steps.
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
        const fret=.35+.65*Math.abs(Math.cos(9.42*inset)*Math.sin(21*t))
        const glass=.89+.11*Math.sin(32.1*Math.floor(col*3)+Math.floor(t*6)+x0)
        const inside=power[Math.floor(col)]*(.46+.54*Math.sin(t*2.69))*glass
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
  for(let y=473;y<576;y++)for(let x=807;x<=907;x++){
    const step=y-523+(x-880)*.033
    const edge=x-881+.67*Math.max(0,step)
    let glow
    if(step<0){
      const aperture=clip((13.5-Math.abs(edge))*.72)*clip((y-473-.038*edge*edge)*.7)
      // A recessed hall seen through the half-open inner leaves. The
      // warmest light falls on the floor, with two tiny pools above the
      // crossbar. Keep the jamb and the lintel in shadow.
      const right=1-smoothstep(4.3,6.6,edge-.064*step)
      const left=smoothstep(-10,-8,edge)
      const floor=smoothstep(-14,-6,step)*(.22+.09*right)
      const lamp=(Math.exp(-.7*(edge+5.9)**2)+.87*Math.exp(-.8*(edge+.3)**2))*Math.exp(-.44*(step+16.5)**2)
      const rail=smoothstep(-16,-14,step)*(1-smoothstep(-13,-10,step))
      glow=aperture*(.023+floor+left*right*((.026+.25*Math.exp(step*.047))*(1-.82*rail)+.85*lamp))
    }else{
      const beam=14+.24*step
      const spread=1-smoothstep(beam-2,beam+2+step*.29,Math.abs(edge))
      glow=spread*(.35+.19*Math.cos(step*.89))*Math.exp(-step*.076)
    }
    data[((y-320)*width+x-512)*4+3]=Math.round(255*glow)
  }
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
  const sag=.594*smoothstep(-17,-9,x)*(1-smoothstep(-6.2,1.5,x))
  return [x,7.31+y-1.19*smoothstep(-5.4,-.75,x)-sag,-12]
}
function canopy(){
  const pos=[],nor=[],tex=[],indices=[],joints=[]
  // Collect the centres of leafy sprays in the tree's own space.
  // A small density grid lets us bake three light paths per vertex
  // once, without shadow maps or extra passes when the light changes.
  const density=new Float32Array(64*48*64)
  const cell=(x,y,z)=>Math.floor(x+32)+64*(Math.floor(y+8)+48*Math.floor(z+32))
  let seed=538
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const signed=()=>random()*2-1
  function vertex(p,n,x,y,joint){
    // Let the terminal forks arch over the taut line. Apply the same
    // rise to a whole spray and its pivot, leaving both knots in place.
    const lift=joint.x<0 ? .61*smoothstep(-13.5,-9,joint.x)*(1-smoothstep(-9,-6,joint.z)) : 0
    pos.push(p.x,p.y+lift,p.z);nor.push(n.x,n.y,n.z);tex.push(x,y)
    joints.push(joint.x,joint.y+lift,joint.z)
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
    const twist=signed()*.39
    const centre=root.clone().addScaledVector(f,.55*size)
    density[cell(centre.x,centre.y,centre.z)]+=size*size*.32
    for(let j=0;j<=3;j++)for(let i=0;i<=2;i++){
      const t=j/3,w=(i-1)*.5
      const p=root.clone().addScaledVector(f,t*size).addScaledVector(across,w*size)
      p.y+=size*(.107*Math.sin(Math.PI*t)-.19*t*t-.19*Math.abs(w)+w*t*twist)
      const normal=n.clone().addScaledVector(across,w*.78-t*twist).addScaledVector(f,.68*t-.24).normalize()
      vertex(p,normal.multiplyScalar(1+bend),w+.5,1-t,root)
      if(i&&j){
        const k=pos.length/3-1
        indices.push(k-4,k-3,k,k-4,k,k-1)
      }
    }
  }
  // Individual folded leaves on the outer forks. The last two rings
  // taper to a long drip tip. Their midribs are attached to the twig.
  function leaf(stem,ph,size,bend){
    const f=vec(Math.cos(ph),.49*Math.sin(ph*4.),Math.sin(ph)).normalize()
    const across=vec(-f.z,.68*Math.sin(3.*ph),f.x).normalize()
    const normal=across.clone().cross(f).normalize()
    for(let j=0;j<=5;j++)for(let i=-1;i<=1;i++){
      const t=[0,.13,.32,.62,.82,1][j],w=[.009,.272,.33,.205,.052,.003][j]
      const p=stem.clone().addScaledVector(f,t*size).addScaledVector(across,i*w*size)
      p.y+=size*(.36*t-.88*t*t-.26*w*Math.abs(i))
      const n=normal.clone().addScaledVector(f,1.76*t-.36).addScaledVector(across,i*.29).normalize()
      vertex(p,n.multiplyScalar(1+bend),.5+i*.5,2.+t,stem)
      if(i>-1&&j){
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
    }else{
      // Alternate lateral shoots. Keep some of the thinner tips open
      // to the sky rather than ending every branch in a dense rosette.
      for(let j=0;j<5;j++){
        const t=.16+.84*j/4
        const stem=t<.47?root.clone().lerp(middle,t/.47):middle.clone().lerp(next,(t-.47)/.53)
        const size=.84+1.26*random(),lift=signed()*.93+.08
        if(j===4||j===2&&ph<2.8)leaf(stem,ph+j*2.4,size*.39,mix(bend,amount,t))
        else sprig(stem,ph+j*2.4,size,lift,mix(bend,amount,t))
      }
      const twig=next.clone().addScaledVector(dir,.48)
      twig.y+=.05
      limb([next,twig],[.56*width,.012],[amount,amount+.09],4)
      leaf(twig,ph,.52+.14*Math.cos(ph),amount+.09)
      leaf(twig,ph+2.26,.42,amount+.09)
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
  const light=new Float32Array(pos.length)
  for(let i=0;i<light.length;i+=3){
    const x=pos[i],y=pos[i+1],z=pos[i+2]
    let sky=0,low=0,high=0
    for(let j=1;j<=7;j++){
      sky+=density[cell(x,y+j,z)]||0
      low+=density[cell(x-.46*j,y+.18*j,z-.87*j)]||0
      high+=density[cell(x-.39*j,y+.81*j,z-.44*j)]||0
    }
    light[i]=1/(1+.24*sky)
    light[i+1]=1/(1+.39*low)
    light[i+2]=1/(1+.39*high)
  }
  mesh.attributes.opening={array:light,itemSize:3,count:light.length/3}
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
const chortenSpan=1.85, chortenStart=.19
function votiveFlags(){
  const pos=[],uv=[],indices=[],hinges=[]
  const radius=173,scale=chortenSpan*radius/2172
  let id=0
  function anchor(s,y){
    const a=-chortenStart-(1-s/2172)*chortenSpan
    // Inverse of the hillside cylinder in materials.js.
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
        uv.push(id+((id+1)%5+.04+.92*u)/5,.02+.96*v)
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
    const [x,y,z]=cordPoint(-12.07+.712*(i+.045+.899*u+.026*Math.sin(i*9)))
    const seed=i*2.39996
    const wave=Math.sin(seed+u*(5.7+1.8*Math.cos(seed))+v*1.6)
    const cut=.014*Math.cos(3.7*u+seed)+.008*Math.sin(8.9*u-3*seed)
    const length=1.101+.064*Math.cos(i*6.98)+cut*v**3
    // Integer part identifies the panel, the fraction is its print.
    return [x+.044*v,y-length*v+.009*v*wave,z+v*(.052*wave+.038*Math.sin(5*u+i)-.18),
      i+((i%5)+.014+.972*u)/5,.01+.98*v]
  })
  const mesh=meshData(positions,coords,indices)
  mesh.cloth=new Cloth(mesh.attributes,start,stride,rows)
  return mesh
}
function breezeAt(t){
  t*=.47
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
    const g=31/(60*60)
    for(let first=this.start;first<p.length/3;first+=this.panelSize){
      // One travelling gust reaches successive seams about .19 s apart.
      // A lighter corner responds faster than the belly of the panel.
      const x=p[first*3],phase=(first-this.start)/this.panelSize*2.39996
      const time=t-.271*(x+12),air=breezeAt(time)
      const pulse=Math.sin(1.18*time)+.39*Math.sin(2.05*time-.81)
      const load=.061+.169*air+(.032+.058*air)*pulse
      // The cloth spills air as it lifts. Soften only the strongest gusts.
      const pressure=load<.185?load:.185+.069*Math.tanh((load-.185)/.069)
      const crosswind=.28+.34*Math.sin(1.62*time-.46)+.117*Math.cos(2.39*time)
      const weight=1+.076*Math.sin(phase)
      for(let y=1;y<=this.rows;y++){
        const v=y/this.rows,hem=v*v*v
        // Opposite pressures travel down the warp. The constraints
        // carry the turn of the S through the fabric, even in a lull.
        const curl=Math.sin(3.63*time-6.42*v+.58*Math.sin(phase))
        const twist=Math.sin(4.71*time-3.16*v+phase)
        for(let u=0;u<this.stride;u++){
          const i=(first+y*this.stride+u)*3
          const corner=2*u/(this.stride-1)-1
          const loose=hem*(.39+.61*corner*corner)
          const flutter=loose*Math.sin(9.21*time-6.77*v+3.26*corner+phase)
          const ripple=.097*curl+.079*corner*twist+.115*flutter
          const push=weight*pressure+(.43+.77*air)*ripple
          const dx=(p[i]-last[i])*.92+g*(pressure*crosswind+.027*twist*v+.041*flutter)
          const dy=(p[i+1]-last[i+1])*.89-g*(1-.17*push-.068*flutter)
          const dz=(p[i+2]-last[i+2])*.916-g*push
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
// Pulled silk bunches next to the piping. Flatten the bearing surfaces and
// keep the folds on the free shoulder of the cushion. Match both UV seams.
function cushion(){
  const pad=new THREE.TorusGeometry(.575,.167,36,192)
  const {position,uv}=pad.attributes
  for(let i=0;i<position.count;i++){
    const a=uv.getX(i)*2*Math.PI,b=uv.getY(i)*2*Math.PI
    const hem=Math.cos(b),shoulder=Math.sin(b)
    const tuck=Math.cos(32*a+.8*Math.sin(7*a)+shoulder*.65)
    const fold=(.004*Math.cos(11*a)+.003*Math.sin(19*a)+.007*tuck)*hem**2
    const bulge=.167+fold+.004*Math.cos(3*a)
    const r=.575+bulge*hem
    position.setXYZ(i,r*Math.cos(a),r*Math.sin(a),.121*shoulder*(1.21-.21*shoulder**2))
  }
  pad.computeVertexNormals()
  return pad.rotateX(-Math.PI/2).translate(0,.121,0)
}
// The small discs in an ensemble are only a few pixels high near the
// horizon. A full fan of skinny wedges at every radius runs the expensive
// fragment shader on mostly empty 2 × 2 quads. Space vertices by arc length
// instead. Keep the same 168 points along the lip and the dense meniscus.
function ensembleSurface(){
  const pos=[0,0,0],uv=[0,0],indices=[]
  const radii=Array.from({length:22},(_,i)=>.915*(i+1)/22)
  radii.push(.94,.96,.973,.981,.989,.995,1)
  let prev=0,n=1
  for(const r of radii){
    const m=r>=.973?168:Math.max(8,Math.min(120,4*Math.round(30*r/.93)))
    const start=pos.length/3
    for(let i=0;i<m;i++){
      const a=2*Math.PI*i/m
      pos.push(r*Math.sin(a),0,r*Math.cos(a));uv.push(i/m,r)
    }
    // Join concentric rings in order of edge midpoint angle. The first
    // ring is a fan around one vertex, without degenerate triangles.
    for(let i=0,j=0;i<n||j<m;){
      const a=prev+i%n,b=start+j%m
      if(i<n&&(j===m||(2*i+1)*m<(2*j+1)*n)){
        i++
        if(n>1)indices.push(a,b,prev+i%n)
      }else indices.push(a,b,start+(++j)%m)
    }
    prev=start;n=m
  }
  return meshData(pos,uv,indices)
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
    flags:prayerFlags(11),portraitFlags:prayerFlags(14),votive:votiveFlags(),canopy:canopy(),gliders:gliders(),
    metal:lathe(vessel,168),
    // Extra rings at the wall keep the curve of the meniscus at low angles.
    liquid:lathe([1,.995,.989,.981,.973,.962,.95,.936,
      ...Array.from({length:36},(_,j)=>(35-j)*.92/35)].map(r=>[r,0]),168),
    pool:ensembleSurface(),
    fabric:cushion(),
    mallet:stick,drops:new THREE.SphereGeometry(1,12,9),
    stream:lathe([[.001,0],[.044,.012],...Array.from({length:93},(_,k)=>[.022+.00013*k,.032+k*.053])],14)
  }
}

// Drops thrown off the water where the wall swings most, and splashed up around the
// stream. They fall as fast as in a real bowl of this size, so a hop of a
// centimetre takes a tenth of a second. Many hop again a few times before the
// water takes them back. Where one lands it knocks on the water, see Pond.tap.
// The first half of the swarm belongs to the wall, the rest to the stream.
const gravity=earth/basin
class Spray{
  constructor(seed=917){
    this.drops=new Float32Array(4*swarm);this.fling=new Float32Array(3*swarm)
    this.count=0;this.last=null;this.seed=seed;this.rise=0
    this.flights=Array.from({length:swarm},()=>
      ({size:0,age:0,life:0,x:0,y:0,z:0,vx:0,vy:0,vz:0,hops:0}))
    this.wait=[this.pause(),this.pause()]
    this.recover=0;this.group=0
  }
  random(){return (this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0)/4294967296}
  pause(){return -Math.log(1-this.random())}
  // Rejection sampling on the actual wall. The chart repeats every
  // quarter turn for n=2. Local breakage favours high wave energy.
  source({fans,swing:[all,along,aside],ripe}){
    const {sector,rows}=fanChart,peak=all+Math.hypot(along,aside)
    for(let tries=0;tries<48;tries++){
      const a=2*Math.PI*this.random(),r=.68+.29*Math.sqrt(this.random())
      const power=(all+along*Math.cos(4*a)+aside*Math.sin(4*a))/peak
      const i=Math.round(r*(rows-1))*sector+Math.round(2*a*sector/Math.PI)%sector
      const fan=fans?clip(fans[i]/ripe):1
      if(this.random()<power**4*fan**2)return [a,r]
    }
  }
  // A flight is a chord of the wet disc. Bound the landing point,
  // then keep the horizontal velocity constant all the way there.
  leap(d,vy,vx,vz,wet){
    // Departure and restitution are relative to the free surface. Once
    // airborne the bead keeps this initial velocity in the bowl frame.
    d.vy=vy+this.rise;d.age=0;d.life=2*vy/gravity
    const x=d.x+vx*d.life,z=d.z+vz*d.life
    const scale=Math.min(1,(wet-d.size)/Math.hypot(x,z))
    const dx=x*scale-d.x,dz=z*scale-d.z
    const span=Math.max(d.life,Math.hypot(dx,dz)/2.5)
    d.vx=dx/span;d.vz=dz/span
  }
  burst(wave,power,crown,capacity,delay,age){
    const source=crown?[this.random()*2*Math.PI,0]:this.source(wave)
    if(!source)return
    const {wet,water,pour}=wave,start=crown?swarm/2:0
    let left=1+Math.floor(4*this.random()**1.5)
    for(let i=start;i<start+capacity&&left;i++){
      const d=this.flights[i]
      if(d.size)continue
      const a=source[0]+(this.random()-.5)*(crown?3:.13)
      const c=Math.cos(a),s=Math.sin(a)
      const r=crown?.045:wet*(source[1]+.04*(this.random()-.5))
      d.x=c*r+(crown?pour[0]:0);d.z=s*r+(crown?pour[1]:0);d.y=water-this.rise*age
      d.hops=0;d.size=crown?.004+.014*this.random()**2:.0065+.009*this.random()**1.36
      const height=power*(crown?.025+.1*this.random():.046+.184*this.random()**1.38)
      const run=crown?.65+1.35*this.random():.25-2.1*this.random()**1.5
      const side=crown?0:1.75*(this.random()-this.random())
      this.leap(d,Math.sqrt(2*gravity*height),c*run-s*side,s*run+c*side,wet)
      d.age=-delay
      left--
    }
  }
  step(t,wave,flow,quality,land){
    const dt=this.last==null?0:clip((t-this.last)/1000,0,.07)
    this.last=t;this.count=0
    const {swing:[all,along,aside],ripe,fill,water,wet}=wave
    const change=water-(this.level??water)
    this.level=water
    // A tape can replace the water instantly. Do not interpret a jump
    // as a jet. During a pour the level travels at most .421 radii/s.
    if(Math.abs(change)>.5*dt+1e-7){
      for(const d of this.flights)d.size=0
      this.rise=0
    }else this.rise=dt?change/dt:0
    const peak=Math.sqrt(.5*(all+Math.hypot(along,aside)))
    const power=smoothstep(.605,.872,peak)*smoothstep(.51,.766,ripe)*(.4+.6*fill)
    // A breaking crest releases neighbouring beads together. The next
    // group needs time to build, even under sustained drive. Count the
    // active fraction of the last frame after this quiet interval. The
    // stream has its own clock and keeps flowing throughout.
    const quiet=Math.min(dt,this.recover)
    this.recover-=quiet
    if(power<.035)this.group=0
    const capacity=quality>.65?swarm/2:swarm/4
    for(const j of [0,1]){
      const strength=j?flow:power
      if(wet<.3||strength<(j?.12:.035))continue
      const rate=(j?31*strength:29*Math.sqrt(strength))*(quality>.65?1:.5)
      this.wait[j]-=(j?dt:dt-quiet)*rate
      while(this.wait[j]<=0){
        const delay=dt+this.wait[j]/rate
        this.burst(wave,strength,j,capacity,delay,dt-delay)
        this.wait[j]+=this.pause()
        if(!j){
          if(!this.group)this.group=6+Math.floor(this.random()*7)
          if(!--this.group){
            this.recover=.19+.115*this.random()-(dt-delay)
            this.wait[j]+=(dt-delay)*rate
            break
          }
        }
      }
    }
    for(const [i,d] of this.flights.entries()){
      if(!d.size)continue
      if(Math.hypot(d.x,d.z)>=wet){d.size=0;continue}
      d.age+=dt
      while(d.size){
        // Intersect the parabola with this frame's linearly moving
        // level. The positive root is the descending intersection. A
        // change of fill speed cannot bend a trajectory in progress.
        const speed=d.vy-this.rise
        const distance=d.y-water+this.rise*d.age
        const closing=distance===0?Math.abs(speed):Math.sqrt(Math.max(0,speed*speed+2*gravity*distance))
        d.life=(speed+closing)/gravity
        if(d.age<d.life)break
        const late=d.age-d.life
        d.x+=d.vx*d.life;d.z+=d.vz*d.life
        if(Math.hypot(d.x,d.z)>=wet){d.size=0;break}
        land?.(d.x,d.z,4.2*d.size**3*closing,late)
        if(i<swarm/2&&d.hops<2&&closing>1&&this.random()<.72*ripe){
          const restitution=.38+.36*this.random(),drag=.42+.42*this.random()
          const kick=()=>.85*(this.random()-.5)*ripe
          d.y=water-this.rise*late;d.hops++
          this.leap(d,restitution*closing,drag*d.vx+kick(),drag*d.vz+kick(),wet)
          d.age=late
        }else d.size=0
      }
      if(!d.size)continue
      const k=4*this.count,n=3*this.count++
      this.drops[k]=d.x+d.vx*d.age
      this.drops[k+1]=d.y+d.vy*d.age-.5*gravity*d.age*d.age
      this.drops[k+2]=d.z+d.vz*d.age
      this.drops[k+3]=d.size
      this.fling[n]=d.vx*.0025;this.fling[n+1]=(d.vy-gravity*d.age)*.0025;this.fling[n+2]=d.vz*.0025
    }
    return this.count
  }
}

// A tree is indexed in branch order. Bound consecutive groups of triangles
// once, with room for the whole wind cycle. The far cloth swings on hinges.
function windBounds({attributes:{position,normal,joint},index}){
  const p=position.array,n=normal.array,q=joint?.array
  const margin=new Float32Array(position.count)
  for(let i=0;i<margin.length;i++){
    const j=3*i
    if(!q){margin[i]=n[j]*n[j+1];continue}
    const flex=Math.max(0,Math.hypot(n[j],n[j+1],n[j+2])-1)
    const arm=Math.hypot(p[j]-q[j],p[j+1]-q[j+1],p[j+2]-q[j+2])
    // |pressure| < .78, |angle| < .19 rad in the LEAVES shader.
    margin[i]=.28*flex+.20*arm
  }
  const boxes=[]
  for(let start=0;start<index.count;){
    const stop=Math.min(index.count,start+3*96)
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
    for(let i=start;i<stop;i++){
      const k=index.array[i],d=margin[k]+.002
      for(let a=0;a<3;a++){
        lo[a]=Math.min(lo[a],p[3*k+a]-d)
        hi[a]=Math.max(hi[a],p[3*k+a]+d)
      }
    }
    boxes.push({start,stop,lo,hi});start=stop
  }
  return boxes
}
// In local space the four sides of the frustum are linear forms of
// the view rows. Keep a single contiguous draw, including any interior
// gaps. Only camera changes need this check, never a change in wind.
function visibleSpan(mesh,{view,model,optics}){
  const m=matrix().fromArray(view).multiply(matrix().fromArray(model)).elements
  const planes=[]
  for(let a=0;a<2;a++)for(const side of [-1,1]){
    const xy=side*optics[a],z=1+side*optics[2+a]
    planes.push([0,4,8,12].map(i=>xy*m[i+a]+z*m[i+2]))
  }
  let first=Infinity,last=0
  for(const {start,stop,lo,hi} of mesh.boxes){
    if(planes.some(([x,y,z,d])=>x*(x>0?hi:lo)[0]+y*(y>0?hi:lo)[1]+z*(z>0?hi:lo)[2]+d<0))continue
    first=Math.min(first,start);last=stop
  }
  mesh.offset=last?2*first:0
  mesh.visible=last?last-first:0
}

class BowlGL {
  constructor(gl){
    this.gl=gl;this.programs={};this.meshes={};this.atlas=[]
    this.textureLimit=gl.getParameter(gl.MAX_TEXTURE_SIZE)
    this.multisample=gl.getParameter(gl.SAMPLES)>1
    this.background=gl.createFramebuffer()
    this.skies=new Map();this.basins=[]
  }
  // Hand all shaders to the driver at once and build the shapes while it
  // compiles. Asking for a status too early would wait for each one in turn.
  async open(art){
    const gl=this.gl,parallel=gl.getExtension('KHR_parallel_shader_compile')
    const queue=['metal','deck','shade','flags','votive','canopy','gliders','liquid','mallet','drops','fabric','matte','far','blend'].map(name=>[name,this.compile(name)])
    for(const [key,geo] of Object.entries(models())){
      const mesh=this.meshes[key]=this.upload(geo)
      if(key==='canopy'||key==='votive')mesh.boxes=windBounds(geo)
    }
    while(parallel&&!queue.every(([,p])=>gl.getProgramParameter(p,parallel.COMPLETION_STATUS_KHR)))
      await new Promise(done=>setTimeout(done,6))
    for(const [name,p] of queue)this.programs[name]=this.program(name,p)
    await this.load(art)
    return this
  }
  // The pictures are large. Let the page breathe between them.
  async load(art){
    const gl=this.gl
    let began=performance.now()
    // Unit 2 is mixed from the pictures of two hours, see blendSky. Units 16
    // and 17 hold the painted distance, 18 to 20 belong to blendSky. Units 21 and
    // 22 are the water of the bowl that is drawn now, WebGL 2 promises 32 of them.
    const maps=[hammeredMap(),art.walnut,null,art.cedar,art.craft,art.prayer,art.khaden,hillsideMap(),null,art.chorten,art.range,weatherMap(),art.spurs,art.bark,art.ficus,art.gompa]
    const aniso=gl.getExtension('EXT_texture_filter_anisotropic')
    for(const [i,source] of maps.entries()){
      // Unit 8 holds the cached floor and contact shadows.
      if(!source)continue
      if(performance.now()-began>20){
        await new Promise(done=>setTimeout(done))
        began=performance.now()
      }
      let tex=gl.createTexture()
      gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,tex)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
      for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D,axis,source.data?gl.REPEAT:gl.MIRRORED_REPEAT)
      if(source.data)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,source.width,source.height,0,gl.RGBA,gl.UNSIGNED_BYTE,source.data)
      else if(source===art.chorten||source===art.spurs){
        tex=this.cleanMatte(tex,source,i,source===art.chorten)
      }else{
        const cutout=source===art.gompa||source===art.range||source===art.ficus
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,cutout)
        this.uploadImage(source)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
      }
      // The slopes are squeezed and leaned a little when they are painted.
      if(aniso && (source===art.cedar || source===art.khaden || source===art.spurs)){
        const limit=gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)
        gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,limit))
      }
      gl.generateMipmap(gl.TEXTURE_2D);this.atlas[i]=tex
    }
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
  // Hand the water of one bowl to its two pictures: the surface with its slopes,
  // and the strength of the fine ripples. Half floats with linear filtering belong
  // to the core of WebGL 2. Still water is sent once.
  soak(place,pond){
    const gl=this.gl,own=this.basins[place]??={high:gl.createTexture(),fans:gl.createTexture()}
    const {around,rows}=charts[pond.detail],fresh=own.pond!==pond||own.version!==pond.version
    for(const [unit,name,kind,format,width,height,data] of [
      [21,'high',gl.RGBA16F,gl.RGBA,around,rows,pond.chart[pond.detail]],
      [22,'fans',gl.R16F,gl.RED,fanChart.sector,2*fanChart.rows*orders.length,pond.envelopes]]){
      gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,own[name])
      if(!fresh)continue
      const size=name+'Size'
      if(own[size]===width)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,width,height,format,gl.FLOAT,data)
      else{
        gl.texImage2D(gl.TEXTURE_2D,0,kind,width,height,0,format,gl.FLOAT,data)
        for(const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,filter,gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
        own[size]=width
      }
    }
    own.pond=pond;own.version=pond.version
  }
  // An empty picture on this unit to draw into.
  canvas(unit,width,height,wrap=this.gl.CLAMP_TO_EDGE){
    const gl=this.gl,tex=gl.createTexture()
    gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,wrap)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    return Object.assign(tex,{width,height})
  }
  // Fill a picture with a full-screen pass and derive its smaller copies.
  fill(tex,unit,name,uniforms){
    const gl=this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.background)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0)
    gl.viewport(0,0,tex.width,tex.height)
    this.draw(name,uniforms,'deck')
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex)
    gl.generateMipmap(gl.TEXTURE_2D)
  }
  // The central vista on unit 2 lies `turn` of the way between the pictures
  // of two hours. After a change of mind it departs from what was on the
  // screen, see holdSky, and `part` leads from there to the new sky.
  blendSky(from,to,turn,part=1){
    if(from===to)turn=1
    const gl=this.gl,last=this.sky
    if(last&&last.from===from&&last.to===to&&last.turn===turn&&last.part===part)return
    if(last&&last.to!==to){
      gl.deleteTexture(this.atlas[2]);this.atlas[2]=null
    }
    this.sky={from,to,turn,part}
    const used=turn<1?[from,to]:[to]
    for(const [image,tex] of this.skies)if(!used.includes(image)){
      gl.deleteTexture(tex);this.skies.delete(image)
    }
    for(const image of used)if(!this.skies.has(image)){
      const tex=gl.createTexture()
      gl.activeTexture(gl.TEXTURE18);gl.bindTexture(gl.TEXTURE_2D,tex)
      const {width,height}=this.uploadImage(image)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
      for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE)
      this.skies.set(image,Object.assign(tex,{width,height}))
    }
    const later=this.skies.get(to),earlier=this.skies.get(from)||later
    this.atlas[2]??=this.canvas(2,later.width,later.height)
    const units=[earlier,later,this.before||later]
    for(const [i,tex] of units.entries()){
      gl.activeTexture(gl.TEXTURE18+i);gl.bindTexture(gl.TEXTURE_2D,tex)
    }
    const id=this.identity??=matrix().elements
    this.fill(this.atlas[2],2,'blend',{view:id,model:id,optics:[0,0,0,0],earlier:18,later:19,before:20,turn,part})
    this.distance=null
    // On the plateau of a named hour the finished copy is all that is needed.
    if(part===1){
      if(this.before)gl.deleteTexture(this.before)
      this.before=null
      if(turn===1){
        gl.deleteTexture(later);this.skies.clear()
      }
    }
  }
  // Remember the present sky as the start of a passage to another one.
  holdSky(){
    if(this.before)this.gl.deleteTexture(this.before)
    this.before=this.atlas[2]
    this.atlas[2]=this.sky=null
  }
  // Everything beyond the lake that stands still while the light does: the
  // open sky, the range and the wooded slopes. The view and the reflection in
  // the bowls both read these two charts.
  paintFar(u){
    const {valley,day,twilight}=u,last=this.distance
    if(last&&last.valley===valley&&last.day===day&&last.twilight===twilight)return
    const gl=this.gl,width=Math.min(4096,this.textureLimit),height=width*3/16
    this.atlas[16]??=this.canvas(16,width,height,gl.REPEAT)
    this.atlas[17]??=this.canvas(17,width,height,gl.REPEAT)
    const own=Object.assign(Object.create(u),{lod:Math.log2(1080*2*Math.PI/width)})
    for(const slopes of [0,1]){
      own.slopes=slopes
      this.fill(this.atlas[16+slopes],16+slopes,'far',own)
    }
    this.distance={valley,day,twilight}
  }
  compile(name){
    const gl=this.gl,p=gl.createProgram()
    const vertex={liquid:shaders.surface,drops:shaders.particles,canopy:shaders.branches,gliders:shaders.flight,votive:shaders.pennant}[name]||shaders.vertex
    for(const [kind,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,shaders[name]]]){
      const s=gl.createShader(kind)
      gl.shaderSource(s,src);gl.compileShader(s);gl.attachShader(p,s);gl.deleteShader(s)
    }
    gl.linkProgram(p)
    return p
  }
  program(name,p){
    const gl=this.gl
    if(!gl.getProgramParameter(p,gl.LINK_STATUS)){
      const logs=gl.getAttachedShaders(p).map(s=>gl.getShaderInfoLog(s)).filter(Boolean)
      throw Error([name,gl.getProgramInfoLog(p),...logs].join('\n'))
    }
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
    for(const [i,name] of ['position','normal','uv','joint','opening'].entries()){
      const attr=geometry.attributes[name]
      if(!attr)continue
      buffer(gl.ARRAY_BUFFER,attr.array,geometry.cloth&&i<2)
      gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,attr.itemSize,gl.FLOAT,false,0,0)
    }
    buffer(gl.ELEMENT_ARRAY_BUFFER,geometry.index.array)
    return {vao,count:geometry.index.count,cloth:geometry.cloth,updates}
  }
  draw(name,u,mesh=name,copies=0){
    const gl=this.gl,{p,slots}=this.programs[name],{vao,count,cloth,updates,visible=count,offset=0}=this.meshes[mesh]
    if(!visible)return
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
    // The turned solids have consistent winding all the way round the
    // lip and back down the inside. Cloth and the stream are two-sided.
    const closed=mesh==='metal'||mesh==='fabric'||mesh==='mallet'
    if(closed)gl.enable(gl.CULL_FACE)
    if(blended){
      gl.enable(gl.BLEND)
      gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
    }
    if(copies)gl.drawElementsInstanced(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,0,copies)
    else gl.drawElements(gl.TRIANGLES,visible,gl.UNSIGNED_SHORT,offset)
    if(blended)gl.disable(gl.BLEND)
    if(closed)gl.disable(gl.CULL_FACE)
  }
  render(frame){
    const gl=this.gl
    if(frame.trees)this.paintFar(frame.deck)
    gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    // Only the wood, rug and contact shadows are baked. A transparent
    // pixel of this cache exposes the moving world in the next pass.
    gl.depthMask(false)
    if(this.lastView!==frame.layout){
      if(frame.trees)visibleSpan(this.meshes.canopy,frame.trees)
      if(frame.votive)visibleSpan(this.meshes.votive,frame.votive)
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.background)
      if(w!==this.layerW||h!==this.layerH){
        gl.activeTexture(gl.TEXTURE8);gl.bindTexture(gl.TEXTURE_2D,this.layer)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
        this.layerW=w;this.layerH=h
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.layer,0)
      this.draw('deck',frame.deck)
      gl.bindFramebuffer(gl.FRAMEBUFFER,null)
      this.lastView=frame.layout
    }
    this.draw('shade',frame.deck,'deck')
    gl.depthMask(true)
    if(frame.flight)this.draw('gliders',frame.flight)
    if(frame.votive)this.draw('votive',frame.votive)
    if(frame.trees||frame.flags){
      // Coverage is already resolved against the sky. Keep canvas alpha
      // opaque or the page beneath will show through a second time.
      gl.colorMask(true,true,true,false)
      const coverage=this.multisample?gl.SAMPLE_ALPHA_TO_COVERAGE:gl.BLEND
      if(!this.multisample)gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
      gl.enable(coverage)
      if(frame.trees)this.draw('canopy',frame.trees)
      if(frame.flags)this.draw('flags',frame.flags,frame.deck.size[0]<1.13*frame.deck.size[1]?'portraitFlags':'flags')
      gl.disable(coverage)
      gl.colorMask(true,true,true,true)
    }
    for(const bowl of frame.bowls)for(const item of bowl){
      if(item[0]==='liquid')this.soak(item[1].place,item[1].surface)
      this.draw(...item)
    }
  }
}

// One fixed perspective lens for the view, geometry and all pointer rays.
// The optical centre stays put as the neck rotates. A rigid camera must
// give the same change of angle for a stroke anywhere on the trackpad.
const vec=(...v)=>new THREE.Vector3(...v)
const matrix=()=>new THREE.Matrix4()
const distance=6.35
// A close seat opens the view to ~80°. At cinema ratios keep the
// vertical angle large enough to include the ridge above the lake.
const sceneLens=(w,h,r)=>{
  const span=Math.max(w,h)
  const film=(.73-.127*smoothstep(.125,.163,r/span))*span
  return Math.max(3.64,Math.min(film,1.15*h)/r)
}
const shiftAt=seat=>10*radians*(1-smoothstep(30,70,seat/radians))
function turnView(camera,tilt,yaw,x,y,toX,toY){
  const gain=.96/camera.focal
  return [tilt+(y-toY)*gain,yaw+(toX-x)*gain]
}
function headCamera(w,h,cx,aimY,radius,seat,tilt,yaw,zoom=1,lens=distance,offset=shiftAt(seat)){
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
    const sideways=localEye.dot(right),below=localEye.dot(down)
    function point(p,out=[0,0]){
      const k=focal/depth(p)
      out[0]=cx+(p.dot(right)-sideways)*k;out[1]=cy+(p.dot(down)-below)*k
      return out
    }
    const centre=vec(0,1,0)
    const z=depth(centre)
    const [x,y]=z>.1?point(centre):[-4*w,-4*h]
    const r=focal/Math.max(1,z)
    function locate(dx,dy){
      const dir=ray(x+dx*r,y+dy*r)
      const image={screen:Math.hypot(dx,dy),screenAngle:Math.atan2(dy,dx)}
      if(z<=.1)return {...image,x:dx*r,y:dy*r,a:image.screenAngle,r:1000}
      if(dir.y>=-.0001){
        // The hand may trace an arc above the horizon. Preserve the
        // limiting bearing there without reporting a physical contact.
        const u=(localEye.y-1)*dir.x-localEye.x*dir.y
        const v=(localEye.y-1)*dir.z-localEye.z*dir.y
        return {...image,x:dx*r,y:dy*r,a:Math.atan2(v,u),r:1000}
      }
      const t=(1-localEye.y)/dir.y
      const u=localEye.x+dir.x*t,v=localEye.z+dir.z*t
      // Differentiate the ray/plane intersection. Rounding each screen
      // coordinate by half a pixel can cover a much wider band of radii
      // along the short axis of the ellipse, especially off centre.
      const radius=Math.hypot(u,v)
      const horizontal=u*right.x+v*right.z
      const vertical=u*down.x+v*down.z-(u*dir.x+v*dir.z)*down.y/dir.y
      const tolerance=.55*t*(Math.abs(horizontal)+Math.abs(vertical))/(focal*(radius||1))
      return {...image,x:u*r,y:v*r,a:Math.atan2(v,u),r:radius,tolerance}
    }
    // Below the near lip the ray meets a wall, not the horizontal plane
    // through the opening. Take the first root in each strip, top down.
    function wall(dx,dy){
      const dir=ray(x+dx*r,y+dy*r)
      if(dir.y>=-.0001)return null
      const kx=-dir.x/dir.y,kz=-dir.z/dir.y
      let u=localEye.x+kx*(localEye.y-1),v=localEye.z+kz*(localEye.y-1)
      for(let j=1;j<shoulder.length;j++){
        const [radius,h]=shoulder[j-1],[next,y]=shoulder[j]
        const a=kx*(h-y),b=kz*(h-y),d=next-radius
        const A=a*a+b*b-d*d,B=u*a+v*b-radius*d,C=u*u+v*v-radius*radius
        const disc=B*B-A*C
        if(disc>=0){
          const f=C/(Math.sqrt(disc)-B)
          if(f>=-1e-8&&f<=1+1e-8)return Math.atan2(v+f*b,u+f*a)
        }
        u+=a;v+=b
      }
      return null
    }
    // Just outside the silhouette use the nearest visible edge in pixels.
    // The tangent plane of a conical strip goes through the eye. Its two
    // generators join the visible circular arcs of the adjacent rings.
    let outline
    function contour(){
      const eyeAngle=Math.atan2(localEye.z,localEye.x)
      const distance=Math.hypot(localEye.x,localEye.z)
      const sides=[[],[]]
      let end=Math.PI
      for(let j=0;end>0&&j<shoulder.length;j++){
        const [radius,h]=shoulder[j],[next,y0]=shoulder[j+1]||[0,h-1]
        const slope=(radius-next)/(h-y0)
        const limit=(radius+slope*(localEye.y-h))/distance
        const start=Math.min(end,Math.acos(clip(limit,-1,1)))
        const n=Math.max(1,Math.ceil((end-start)*24))
        for(let k=0;k<=n;k++)for(let i=0;i<2;i++){
          const a=eyeAngle+(2*i-1)*mix(end,start,k/n)
          const [px,py]=point(vec(radius*Math.cos(a),h,radius*Math.sin(a)))
          sides[i].push({x:(px-x)/r,y:(py-y)/r,a})
        }
        end=start
      }
      return sides[0].concat(sides[1].reverse())
    }
    function edge(dx,dy){
      outline??=contour()
      let angle=0,best=Infinity
      for(let j=1;j<outline.length;j++){
        const a=outline[j-1],b=outline[j]
        const u=b.x-a.x,v=b.y-a.y,X=dx-a.x,Y=dy-a.y
        const f=clip((X*u+Y*v)/(u*u+v*v||1))
        const d=(X-u*f)**2+(Y-v*f)**2
        if(d<best){best=d;angle=mix(a.a,b.a,f)}
      }
      return {bearing:Math.atan2(Math.sin(angle),Math.cos(angle)),edge:Math.sqrt(best)}
    }
    function slide(dx,dy,p){
      const [sx,sy]=point(p)
      return ray(sx+dx*r,sy+dy*r).multiplyScalar(depth(p)).add(localEye).sub(p)
    }
    const view={point,eye:localEye.toArray(),view:mat.elements,locate,wall,edge,depth,slide,lens,seat,focal}
    return {x,y,r,view,place}
  }
  const uniforms={camera:[cx,cy,focal],eye:eye.toArray(),right:right.toArray(),
    down:down.toArray(),forward:forward.toArray()}
  return {focal,home,lens,aimY,ray,seatAt,bowl,uniforms,optics,projection:projection.elements}
}

const finishes=[[1.06,.748,.375],[1.12,.45,.256],[.794,.882,.982]]
const ease=x=>x*x*(3-2*x)
// Support planes of the solid bounded by the outer wall and the closed
// mouth. A separating plane clears the entire stick, including its ends.
// Use the turned-over end of the pad when it bears on the bronze. On
// the opposite side enclose pad and handle with two coaxial cylinders.
const sections=Array.from({length:33},(_,i)=>{
  const angle=i*Math.PI/64,c=Math.cos(angle),s=Math.sin(angle)
  const wall=Math.max(...vessel.slice(0,19).map(([r,y])=>c*r+s*y))
  return {c,s,wall}
})
// About 0.16 mm on this bowl. Leave room for the difference between
// a tangent at the rounded lip and the adjacent faces of the lathe.
const rodMargin=.00186
function woodSupport(dot){
  const side=Math.sqrt(Math.max(0,1-dot*dot))
  if(dot>=0)return Math.min(-.072*side,.007*dot-.093*side,.022*dot-.107*side,.04*dot-.111*side)
  return Math.min(.655*dot-.111*side,1.598*dot-.089*side)
}
// Where the flank of the pad meets the far lip, the separating plane
// runs along the shaft. Sampling only the nearest tilt can leave a
// visible gap. In the radial section its equation is r + slope*y = b.
function padPlane(slope,size,radius){
  let b=0
  for(let i=0;i<19;i++)b=Math.max(b,vessel[i][0]+slope*vessel[i][1])
  return b*radius+(.111*size+rodMargin*radius)*Math.sqrt(1+slope*slope)
}
function wallClearance(height,outward,up,size,lift){
  // The radial support at the pivot is too conservative when the wood
  // lies across the front of the bowl. Ease into it as the grip rises.
  // clearance() still tests the entire shaft throughout the transition.
  if(lift<=.25||up<=.001)return 1.1
  let reach=Infinity
  if(outward<0){
    const slope=-outward/up
    reach=padPlane(slope,size,1)-slope*height
  }
  for(const {c,s,wall} of sections){
    const dot=c*outward+s*up
    const edge=wall+rodMargin-height*s-size*(woodSupport(dot)-pivot*dot)
    if(c>.001)reach=Math.min(reach,edge/c)
  }
  return mix(1.1,Math.max(1.04,reach),ease(clip((lift-.25)/.55)))
}
// Required vertical translation of the rod in its owner's coordinates.
// Every neighbour supplies a lower bound, so one pass clears them all.
function clearance(position,shaft,size,seats){
  let lift=0
  for(const [x,z,r] of seats){
    const ax=position.x-x,az=position.z-z
    const along=clip(-(ax*shaft.x+az*shaft.z)/(shaft.x**2+shaft.z**2||1),0,1.598*size)
    if(Math.hypot(ax,az)>1.006*r+1.71*size)continue
    // The pivot normal is exact at contact. A low, almost horizontal
    // handle can come closer to the vessel than the pivot does.
    let rise=Infinity
    for(const at of [pivot*size,along]){
      const dx=ax+shaft.x*at,dz=az+shaft.z*at
      const radius=Math.hypot(dx,dz)
      const outward=(dx*shaft.x+dz*shaft.z)/(radius||1)
      if(outward<0&&shaft.y>.01){
        const slope=-outward/shaft.y
        const need=padPlane(slope,size,r)-(radius-at*outward)-slope*position.y
        if(need<=1e-9){rise=0;break}
        rise=Math.min(rise,need/slope)
      }
      for(const {c,s,wall} of sections){
        const dot=c*outward+s*shaft.y
        const separation=(radius-at*outward)*c+position.y*s+size*woodSupport(dot)-r*(wall+rodMargin)
        if(separation>=-1e-9){rise=0;break}
        if(s>0)rise=Math.min(rise,-separation/s)
      }
      if(!rise)break
    }
    lift=Math.max(lift,rise)
  }
  return lift
}
// The mallet is placed on every frame. These are the intermediate steps of
// that sum, they mean nothing between two calls.
const up = vec(0, 1, 0), toward = vec(0,0,1), upright = new THREE.Quaternion()
const scratch = {radial:vec(), tangent:vec(), grip:vec(), shaft:vec(), lean:vec(), at:vec(), eye:vec(), q:new THREE.Quaternion(),
  roll:new THREE.Quaternion(), rotation:new THREE.Quaternion(), size:vec(1, 1, 1)}
const newPose = () => ({position:vec(), q:new THREE.Quaternion()})
const departure = newPose()
// A rod in the hand of one player. Whoever keeps it can fill it again.
const newRod = () => ({...newPose(), matrix:matrix(), tip:vec(), end:vec()})
function stickPose(p, s, compact, {position, q},size=1) {
  const {rest, lift, angle, wrist, gap, recoil} = p
  const {weight=.32,rubbing=0,arc=0}=p
  const radial = scratch.radial.set(Math.cos(angle), 0, Math.sin(angle))
  const tangent = scratch.tangent.set(-radial.z, 0, radial.x)
  // A right-handed grip: the elbow stays on the player's side of the
  // bowl. On the far arc the arm reaches out while the wrist tilts in.
  // The lean varies continuously with reach, even when turning around.
  const reachAcross = .5 - radial.z*.5
  const high = ease(clip((s.seat - 47) / 36))
  // Reach sets the direction of the forearm. A glancing tap keeps the
  // padded tip high, a loaded hand turns out to strike the shoulder.
  // When rubbing, raise the handle and follow the tangent with the wrist.
  const inclination=clip(19+17*reachAcross-5*radial.x+16*weight+
    6*clip(gap/.46)+3*arc+5*clip(recoil/.16)-rubbing*(8+4*reachAcross)+
    3.4*wrist*radial.x,14,62)*radians
  const grip = scratch.grip.set(.49+.16*reachAcross,1,.28+.72*reachAcross+.28*high)
    .addScaledVector(tangent,.21*wrist+.22*arc+.09*(weight-.32))
    .addScaledVector(radial,.06+.13*weight+recoil*.48+gap*.16)
  grip.x -= radial.x*.16
  if(compact){
    // Bring the hand over the rim as the pad approaches the right edge
    // of a phone. Keep the same contact angle and the same length of wood.
    const tuck=ease(clip((radial.x+.22*radial.z+.06)/1.03))
    grip.x=mix(grip.x,-.58-.10*radial.z,tuck)
    grip.z+=.24*tuck*(1-tuck)
  }
  const lean=Math.tan(inclination)/Math.hypot(grip.x,grip.z)
  grip.x*=lean
  grip.z*=lean
  // Keep the shaft broadside to the line of sight when the camera is high.
  // A gentle roll of the hand prevents the grip from vanishing behind the tip.
  const tilt = s.seat*radians
  const rise = distance*Math.sin(tilt)+.1
  const sightX = -1.11*radial.x/rise
  const sightZ = (distance*Math.cos(tilt)-1.11*radial.z)/rise
  const rollAside = Math.exp(-(((grip.z-sightZ)/.47)**2))
  grip.x += rollAside * Math.max(0,sightX + .49 - grip.x)
  if(!compact){
    // The elbow stays close to the body on a wide right-hand draw.
    // Turn the handle towards the palm, with a little of that turn
    // left at contact. This preserves the tilt and the head's reach.
    const load=ease(clip((weight-.32)/.65))*(1-rubbing)
    const fold=ease(clip((radial.x+.25)/.75))*(.62*clip(gap/.46)+.18*load)
    const c=Math.cos(fold),sn=Math.sin(fold),x=grip.x
    grip.x=c*x-sn*grip.z
    grip.z=sn*x+c*grip.z
  }
  grip.normalize()
  q.setFromUnitVectors(up, scratch.shaft.set(rest.dx, 0, rest.dz))
  q.slerp(scratch.q.setFromUnitVectors(up, grip), lift + .46 * lift * (1 - lift))
  const shaft = scratch.shaft.copy(up).applyQuaternion(q)
  // A small shared pad cannot reach as far down the larger bowl: the
  // shaft would take the support at the lip before the pad made contact.
  const contact=mix(.923-.215*weight*size,.872-.04*weight,rubbing)
  const height = size*pivot*shaft.y + mix(size*.111,contact,ease(lift)) +
    lift * (.011*radial.z+.021*wrist*radial.x+gap*.22+recoil*.51+.035*arc)
  const wall = wallClearance(height, shaft.dot(radial), shaft.y,size,lift)
  const blend = ease(lift)
  const reach = mix(rest.radius, wall + gap + recoil, blend) + .16 * lift * (1 - lift)
  position.copy(radial).multiplyScalar(Math.max(wall, reach))
  position.y = height
  position.addScaledVector(shaft, -pivot*size)
  const roll = lift * (.23*radial.x+.32*wrist+.21*gap+.1*arc)
  q.multiply(scratch.roll.setFromAxisAngle(up, roll))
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
  // The rod itself moves on, the hold keeps its first direction.
  return {point, view, along:(.103+1.407*drag.wood)*rod.size, q:rod.q.clone(),
    baseX:(x-drag.anchor[0])/r, baseY:(y-drag.anchor[1])/r,
    dx:0, dy:0, trailX:0, trailY:0, blend:0}
}
function holdRod(position,q,grip,size,seats) {
  const {view,point,along,dx,dy,blend} = grip
  const lift = ease(clip(Math.max(Math.hypot(dx,dy),grip.draw??0)/.65))
  // Let the wrist tip the wood up a little on pickup. The fingers stay
  // fixed while the heavier padded end pivots around them.
  const rotation = scratch.rotation.copy(grip.q).slerp(upright,.19*lift)
  const shaft = scratch.shaft.copy(up).applyQuaternion(rotation)
  // Only the head trails the hand. Limit the tilt on a fast reversal.
  const trail = view.slide(dx-grip.trailX,dy-grip.trailY,point).clampLength(0,.16)
  const lean = scratch.lean.copy(shaft).addScaledVector(trail,.52)
  lean.y = Math.max(0,lean.y)
  lean.normalize()
  rotation.premultiply(scratch.q.setFromUnitVectors(shaft,lean))
  const at = scratch.at.copy(point).add(view.slide(dx,dy,point))
  // Drawing down towards the player would push the pad through the mat.
  // Come closer on the same viewing ray, preserving the screen position.
  const floor = .111*size + lean.y*along + .075*lift
  const eye = scratch.eye.fromArray(view.eye)
  if (at.y < floor && eye.y > floor) at.lerp(eye,(floor-at.y)/(eye.y-at.y))
  at.addScaledVector(lean,-along)
  // Slide the fingers towards the eye on the same ray until the entire
  // rod clears bronze. The grabbed material point stays under the cursor.
  if(clearance(at,lean,size,seats)>0){
    const ray=eye.sub(at).addScaledVector(lean,-along)
    const probe=scratch.grip
    let low=0,high=1
    for(let i=0;i<18;i++){
      const k=(low+high)/2
      probe.copy(at).addScaledVector(ray,k)
      if(clearance(probe,lean,size,seats)>0)low=k
      else high=k
    }
    at.addScaledVector(ray,high)
  }
  position.lerp(at,1-blend)
  q.slerp(rotation,1-blend)
}
const soloSeat=[[0,0,1]]
function striker(p, s, compact, rod = newRod(),size=1,seats=soloSeat,arc=null) {
  const {position, q, matrix:model} = rod
  stickPose(p, s, compact, rod,size)
  if (p.flight && !arc) {
    const {from, progress} = p.flight
    // Continue a pickup into a reach across the opening when the pointer
    // moves on. Avoid changing the arc's direction at the angle seam.
    const crossing = Math.max(p.flight.crossing, ease(clip((Math.abs(wrapAngle(p.angle-from.angle))-.72)/.9)))
    if(from.position){
      departure.position.copy(from.position)
      departure.q.copy(from.q)
    }else stickPose(from, s, compact, departure,size)
    const fraction = ease(progress)
    const over = ease(clip((progress - .285) / .495))
    const height = mix(departure.position.y, position.y, fraction)
    // Nearby placements follow the outside wall. For a large change of
    // bearing, lift clear of the lip before moving across the opening.
    const a = Math.atan2(departure.position.z, departure.position.x)
    const b = Math.atan2(position.z, position.x)
    const bearing = a + wrapAngle(b - a) * fraction
    const arch = Math.sin(progress*Math.PI)**2
    const reach = mix(Math.hypot(departure.position.x, departure.position.z), Math.hypot(position.x, position.z), fraction)
      + .124 * arch
    position.x = mix(Math.cos(bearing) * reach, mix(departure.position.x, position.x, over), crossing)
    position.z = mix(Math.sin(bearing) * reach, mix(departure.position.z, position.z, over), crossing)
    const airborne = from.position ? Math.max(0,from.position.y-1) : 0
    position.y = height + arch*Math.max(0,.11 + 1.01*crossing-airborne)
    position.x += .072*arch*crossing
    // In portrait the stick lies across the near edge. Draw the wood
    // towards the player before turning left, so the handle clears the
    // shoulder without a sudden vertical correction at the lip.
    if(compact)position.z+=.16*size*arch*(1-from.lift)
    q.slerp(departure.q, 1-ease(progress+.12*progress*(1-progress)))
  }
  if (p.carry) holdRod(position,q,p.carry,size,seats)
  if(arc){
    // Rise before crossing the first wall, settle after the last one.
    const u=arc.progress,across=ease(clip((u-.07)/.80))
    const from=arc.from
    position.x=mix(from.x,position.x,across)
    const arch=Math.sin(Math.PI*u)**2
    position.z=mix(from.z,position.z,across)+.17*size*arch
    const high=arc.height+.24*size*arch
    const lift=ease(clip(u/.26)),land=ease(clip((u-.72)/.28))
    position.y=mix(mix(from.y,high,lift),position.y,land)
    // Turn the wrist ahead of the wood, then straighten for landing.
    q.slerp(arc.q,1-ease(clip(1.13*u)))
    q.premultiply(scratch.roll.setFromAxisAngle(toward,.19*arch*clip(from.x/2,-1,1)))
  }
  const shaft = scratch.shaft.copy(up).applyQuaternion(q)
  position.y+=clearance(position,shaft,size,seats)
  rod.size=size
  model.compose(position, q, scratch.size.set(size,size,size))
  rod.tip.copy(position).addScaledVector(shaft, .103*size)
  rod.end.copy(position).addScaledVector(shaft, 1.51*size)
  return rod
}
// World-space history belongs to the instrument, never the reusable Frame.
// A new destination, even in mid-flight, starts at the last rendered pose.
function transferMallet(units,owner,t,travel){
  const [x,z,r]=owner.geom.place
  const from=travel.position.clone().sub(vec(x,0,z)).multiplyScalar(1/r)
  const span=Math.hypot(from.x,from.z)
  const live=owner.pose.grip||!!owner.impact
  const duration=live?clip(72+span*14,82,158):clip(135+span*20,160,290)
  const height=Math.max(...units.map(u=>u.geom.place[2]))*1.006+.19*units.at(-1).geom.place[2]
  owner.pose.flight=null
  travel.arc={from,q:travel.q.clone(),start:t,duration,progress:0,height:height/r}
  travel.index=owner.i
}
function placeMallet(units,t,s,compact,frame){
  const owner=leadingHand(units,t),p=owner.pose
  const [x,z,r]=owner.geom.place
  const rod=frame.rod
  if(units.length===1){
    striker(p,s,compact,rod)
    return owner
  }
  const size=units.at(-1).geom.place[2]/r
  const seats=units.map(({geom:{place:[a,b,k]}})=>[(a-x)/r,(b-z)/r,k/r])
  const travel=units[0].pose.traveller??={...newPose(),index:owner.i}
  if(travel.index!==owner.i)transferMallet(units,owner,t,travel)
  if(travel.arc){
    // A second pointer sample can request another local pickup while
    // the shared rod is in transit. Only the shared arc owns that motion.
    p.flight=null
    const a=travel.arc
    // A real downswing can shorten the remaining travel. Rescale only
    // the part ahead of us so a new deadline cannot jump the wood.
    const due=p.swing?.end??p.due
    if(due-t>=16 && due<a.start+a.duration-1){
      const left=due-t
      a.duration=left/(1-a.progress)
      a.start=t-a.progress*a.duration
    }
    a.progress=clip((t-a.start)/a.duration)
    if(a.progress===1)travel.arc=null
  }
  striker(p,s,compact,rod,size,seats,travel.arc)
  travel.position.copy(rod.position).multiplyScalar(r).add(vec(x,0,z))
  travel.q.copy(rod.q)
  return owner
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
function veranda(deck,camera,out=matrix()){
  const y=1+camera.lens*Math.sin(seated*radians),z=camera.lens*Math.cos(seated*radians)
  const scale=(z+deck.rear)/15.4
  deck.side=15.4*scale
  return out.makeScale(scale,scale,scale).setPosition(0,y-2.86*scale,z-4.4*scale).elements
}
// Everything one frame hands to the shaders. Each list inherits from a wider
// one: what all of the scene shares, then a bowl, then one part of the bowl.
// The page keeps a single frame and fills it again, so nothing is left for the
// garbage collector sixty times a second. Tests ask for a fresh one each time.
const under=(base,own)=>Object.assign(Object.create(base),own)
// One piece of wool under the whole instrument. Measure in the floor
// plane including the padded head and the far end of the resting handle.
// The short axis becomes the width on a narrow, stacked arrangement.
function rugBounds(units,compact,center,span){
  if(units.length===1){
    center[0]=compact?0:.035;center[1]=compact?.045:-.046
    span[0]=compact?1.31:2.23;span[1]=compact?1.69:1.49
    return
  }
  let left=Infinity,right=-Infinity,back=Infinity,front=-Infinity
  for(const u of units){
    const [x,z,r]=u.geom.place
    left=Math.min(left,x-1.42*r)
    right=Math.max(right,x+(u===units.at(-1)?2.15:1.42)*r)
    back=Math.min(back,z-1.47*r)
    front=Math.max(front,z+1.39*r)
  }
  span[0]=(right-left)/2;span[1]=(front-back)/2
  center[0]=(left+right)/2;center[1]=(front+back)/2
}
class Frame{
  constructor(){
    const id=matrix().elements,weave=5,layer=8
    const common=this.common={chortenSpan,chortenStart,place:0,jet:0,wood:1,hammer:0,craft:4,cedar:3,rug:6,sky:2,gompa:15,chorten:9,ridge:10,weather:11,
      spurs:12,bark:13,ficus:14,lamps:7,vista:16,forest:17,pond:21,fans:22,sunDir:[0,0,0]}
    this.deck=under(common,{layer,model:id,view:id,size:[0,0],matSize:[0,0],matCenter:[0,0],optics:[0,0,0,0],
      seats:Array(12).fill(0),starts:Array(12).fill(0),ends:Array(12).fill(0)})
    const structure=this.structure=under(common)
    this.rod=newRod()
    this.cord=matrix()
    this.trees=under(structure,{layer,model:this.cord.elements})
    this.flags=under(structure,{weave,model:this.cord.elements})
    this.votive=under(structure,{layer,weave,model:id})
    this.flight=under(structure,{layer,model:id})
    this.bowls=[];this.sets=[]
  }
  // The parts of one bowl in the order they are drawn.
  set(j){
    if(this.sets[j])return this.sets[j]
    const place=()=>{const m=matrix();return [m,m.elements]}
    const [level,surface]=place(),[foot,jet]=place()
    const all=under(this.common,{model:matrix().elements,tint:finishes[j],place:j,tip:[0,0,0],handle:[0,0,0],
      pourPoint:[-.28,-.1],spray:null,fling:null,sway:[0,0,0]})
    return this.sets[j]={all,level,foot,stick:[[0,0],[0,0]],queue:[],
      wave:{swing:null,ripe:0,fill:0,flow:0,water:0,wet:0,pour:all.pourPoint},
      fabric:['fabric',all],metal:['metal',all],liquid:['liquid',under(all,{model:surface,surface:null,lace:null,meniscus:[0,0]})],
      stream:['drops',under(all,{jet:1,model:jet}),'stream'],drops:['drops',all,'drops',0],
      mallet:['mallet',under(all,{model:this.rod.matrix.elements,shown:1})]}
  }
}
function sceneFrame(units,t,s,w,h,frame=new Frame()){
  const dark=s.place===2,{common,deck,structure,bowls}=frame
  const {day,light,twilight}=dark?sunlight.night:s.daylight||sunlight[s.lightMode||currentLight(s.daytime)]
  const time=(t*.001)%4096,pixelCone=1/(s.camera.focal*(s.pixelRatio||1))
  Object.assign(common,{wind:s.wind??0,air:s.air??.5,day,light,twilight,studioLight:+dark,
    optics:s.camera.optics,valley:+(s.place===1),pixelCone,time,quality:s.quality,tool:s.tool})
  skySource(s.place,day,common.sunDir)
  Object.assign(deck,s.camera.uniforms,{lod:Math.max(0,Math.log2(1080*pixelCone)),rear:11.2})
  deck.size[0]=w;deck.size[1]=h
  for(const list of [deck.seats,deck.starts,deck.ends])list.fill(0)
  bowls.length=0
  const compact=w<h*1.13
  for(const u of units)if(!u.pose.rest)u.pose.advance(t,s.multi?ensembleRest:compact?narrowRest:wideRest)
  const owner=placeMallet(units,t,s,compact,frame)
  const rod=frame.rod,[ox,oz,ownerScale]=owner.geom.place
  for(const u of units){
    const {view,place}=u.geom
    const j=u.i,i=j*4,set=frame.set(j),{all,wave,queue}=set
    const active=u===owner
    u.geom.rod=active?rod:null
    const visible=active&&view.depth(rod.tip)>0&&view.depth(rod.end)>0
    if(visible){view.point(rod.tip,set.stick[0]);view.point(rod.end,set.stick[1])}
    u.geom.stick=visible?set.stick:null
    const [cx,cz,scale]=place
    deck.seats[i]=cx;deck.seats[i+1]=cz;deck.seats[i+2]=scale;deck.seats[i+3]=1
    deck.rear=Math.max(deck.rear,1.38*scale-cz)
    for(let end=0;end<2;end++){
      const point=end?rod.end:rod.tip,list=end?deck.ends:deck.starts
      const x=ox+point.x*ownerScale,z=oz+point.z*ownerScale
      if(active){
        // Position and scale on the deck must not change units in flight.
        list[i]=x;list[i+1]=z;list[i+2]=point.y*ownerScale;list[i+3]=rod.size*ownerScale
      }
      const local=end?all.handle:all.tip
      local[0]=(x-cx)/scale;local[1]=point.y*ownerScale/scale;local[2]=(z-cz)/scale
    }
    // The bowl is asked once for the whole state of its wave.
    const heard=u.sound?.(t)
    const energy=heard?clip(heard.level):u.level(t)
    const water=wave.water=waterY(s.fill),wet=wave.wet=wetRadius(water)
    wave.fill=s.fill;wave.flow=s.fill>.002?s.flow:0
    const pond=u.pond??=new Pond(),spray=u.spray??=new Spray(u.spraySeed)
    pond.step(t,u.sound&&(at=>at===t?heard:u.sound(at)),wave)
    wave.fans=pond.fans;wave.swing=pond.swing;wave.ripe=pond.ripe
    const airborne=set.drops[3]=spray.step(t,wave,wave.flow,s.quality,(x,z,push,late)=>pond.land(x,z,push,late))
    pond.paint(s.multi?1:0)
    // Shares of the swing: the crests of the rim stay as clear when they fade.
    for(let k=0;k<3;k++)all.sway[k]=pond.swing[k]/(pond.swing[0]+.05)
    const liquid=set.liquid[1]
    set.liquid[2]=s.multi?'pool':'liquid'
    liquid.surface=pond;liquid.lace=pond.lace();all.glow=pond.glow
    liquid.rings=pond.rings;liquid.impacts=pond.impacts
    liquid.radiating=pond.radiating;liquid.sounding=pond.sounding
    all.beadPixel=1/Math.max(1,u.geom.r*(s.pixelRatio||1))
    // The contact line climbs the actual profile. Fade on the shallow foot.
    const rise=.019*smoothstep(.226,.57,water)
    liquid.meniscus[0]=rise
    liquid.meniscus[1]=wetRadius(water+rise)-wet
    liquid.resting=+pond.still
    Object.assign(all,{eye:view.eye,view:view.view,energy,water,wetRadius:wet,flow:s.flow,
      contact:heard?.contact??0,spray:spray.drops,fling:spray.fling})
    queue.length=0
    queue.push(set.fabric,set.metal)
    if(s.fill>.002){
      set.level.makeScale(wet,1,wet).setPosition(0,water,0)
      queue.push(set.liquid)
      if(s.flow>.015){
        set.foot.makeScale(s.flow,1,s.flow).setPosition(all.pourPoint[0],water,all.pourPoint[1])
        queue.push(set.stream)
      }
      if(airborne)queue.push(set.drops)
    }
    if(active)queue.push(set.mallet)
    bowls.push(queue)
  }
  rugBounds(units,compact,deck.matCenter,deck.matSize)
  deck.rear=Math.max(deck.rear,deck.matSize[1]-deck.matCenter[1]+1.9)
  veranda(deck,s.camera,frame.cord)
  structure.view=s.camera.projection
  structure.eye=deck.eye
  frame.flags.time=s.wind??0
  // The birds go to sleep at sunset and disappear against a darker sky.
  frame.flight.shown=smoothstep(.35,.46,day)
  return {deck,trees:dark?null:frame.trees,votive:dark?null:frame.votive,
    flight:!dark&&day>.35&&s.motion?frame.flight:null,
    flags:!dark&&!s.multi&&s.seat!==overhead?frame.flags:null,bowls,layout:s}
}
