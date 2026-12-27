const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const assert = require('node:assert/strict')
const src = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8')
const api = vm.runInNewContext(
  ['vendor/geometry.js', 'gesture.js', 'water.js', 'scene.js', 'mallet.js', 'materials.js', 'modes.js', 'tape.js'].map(src).join(';\n') +
    '\n;({Motion,RimPath,handPoint,tapForce,releaseForce,strikeGap,ScrollTurn,Mallet,wideRest,narrowRest,ensembleRest,striker,restHalfWidth,wrapAngle,headCamera,turnView,panLimit,lookUp,lookDown,vec,sceneFrame,waterY,wetRadius,models,validTape,settings,shaders,localLight,currentLight,sunlight,seated,prayerFlags,hillsideMap,sceneLens,shiftAt,rugBounds,pivot,vessel})'
)
const { Motion, headCamera, vec, sceneFrame, waterY, wetRadius, models, validTape, settings } = api
const near = (a,b,eps=1e-5) => assert(Math.abs(a-b)<eps, a+' != '+b)
function circle(radius,rate,dt=16){
  const m = new Motion()
  let stroke
  for(let t=0;t<=2400;t+=dt){
    const a=rate*t/1000
    const p={a:Math.atan2(Math.sin(a),Math.cos(a)),r:radius,t,active:true,
      x:150*radius*Math.cos(a), y:150*radius*Math.sin(a)}
    if(t===0)m.reset(p)
    else stroke=m.move(p,Math.min(dt,370))
  }
  return stroke?.force||0
}
assert(circle(.93,3)>.9)
near(circle(1,3,8),circle(1,-3,32),.01)
near(circle(1,3,16),circle(1,3,300),.02)
assert.equal(circle(1,3,420),0)
const paused=new Motion()
paused.reset({r:1,a:0,t:0,x:150,y:0})
assert.equal(paused.move({r:1,a:.9,t:300,x:93,y:117},16),undefined)
assert(circle(.93,9)<circle(.93,3))
assert(circle(.2,3)<circle(.93,3))
assert(circle(1,1)<circle(1,3))
assert.equal(circle(2,3),0)
const pass=new Motion()
for(let x=-140;x<=140;x+=4){
  const result=pass.move({x,y:0,r:Math.abs(x)/140,a:x<0?Math.PI:0,t:x*4})
  assert(!result?.force)
}
// Screen rays, mesh projection, input and ground agree through the full
// turn. A neck turn moves the eye but not the seats or physical tool.
const rad=Math.PI/180
function neutral(x,y,r,tilt,w,h){
  return headCamera(w,h,x,y,r,tilt,tilt,0).bowl([0,0,1]).view
}
assert(api.panLimit>=70*rad && api.lookUp<=-30 && api.lookDown>=70)
// The enlarged solo framing and the narrower trio share the same level
// horizon, including the wrap of the environment map behind the viewer.
for(const [w,h,r] of [[1280,820,204],[1280,820,131],[360,740,120],[3440,1440,358]]){
  const t=api.seated*rad, lens=api.sceneLens(w,h,r)
  const camera=yaw=>headCamera(w,h,w/2,h*.54,r,t,t,yaw,1,lens)
  const front=camera(0),u=front.uniforms
  if(w===1280)near(2*Math.atan(w/(2*front.focal))/rad,r===204?80:70,1)
  const horizon=u.camera[1]-front.focal*u.forward[1]/u.down[1]
  if(w>2*h)assert(horizon>.10*h,'keep the ridge in view on ultrawide displays')
  for(let degree=-180;degree<=180;degree+=5){
    const view=camera(degree*rad)
    for(const x of [0,w/2,w])near(view.ray(x,horizon).y,0,1e-9)
  }
}
for(const [w,h] of [[1609,1039],[3440,1440],[390,844],[844,390]]){
  const cx=w/2, cy=h*.508, r=Math.min(w*.365,h*.262)
  for(const seat of [16*rad,api.seated*rad,21*rad,35*rad,48*rad,60*rad,68*rad,85*rad,86*rad]){
    const make=(tilt,yaw,zoom)=>headCamera(w,h,cx,cy,r,seat,tilt,yaw,zoom)
    const rest=make(seat,0,1)
    const places=[[cx,cy,r],[w*.22,h*.55,r*.64],[w*.76,h*.67,r*.55]]
    for(const [x,y,size] of places){
      const place=rest.seatAt(x,y,size)
      const home=rest.bowl(place)
      near(home.x,x);near(home.y,y);near(home.r,size)
      for(const pitch of [api.lookUp,0,21,42,api.lookDown,86]){
        for(const yaw of [-api.panLimit,-.57,0,.56,api.panLimit]){
          for(const zoom of [.72,1,1.29]){
            const camera=make(pitch*rad,yaw,zoom)
            const geom=camera.bowl(camera.seatAt(x,y,size))
            const {view}=geom
            assert.deepEqual(geom.place,place)
            const [ex,ey,ez]=camera.uniforms.eye
            if(seat<1){
              // Eyes move round the same neck joint, including on a
              // diagonal turn and at both limits of elevation.
              const py=camera.home.y-.31*Math.cos(seat)+.52*Math.sin(seat)
              const pz=camera.home.z+.52*Math.cos(seat)+.31*Math.sin(seat)
              near(Math.hypot(ex,ey-py,ez-pz),Math.hypot(.52,.31))
              if(yaw!==0)assert(ex*yaw<0)
              near(ex,(ez-pz)*Math.tan(yaw))
            }else assert.deepEqual(view.eye,home.view.eye)
            near(view.eye[0]*place[2]+place[0],ex)
            near(view.eye[1]*place[2],ey)
            near(view.eye[2]*place[2]+place[1],ez)
            // A nod cannot silently change the projection or the zoom.
            assert.deepEqual(camera.optics,make(seat,0,zoom).optics)
            near(camera.focal,zoom*rest.focal)
            // A sensor shift must not change the bearing of the gaze.
            const aim=camera.ray(cx,cy).normalize()
            near(aim.y,-Math.sin(pitch*rad))
            near(Math.atan2(-aim.x,-aim.z),yaw)
            // Rays on the horizon should stay level on every screen.
            const {forward,down,camera:[,origin,f]}=camera.uniforms
            const waterline=origin-f*forward[1]/down[1]
            for(const px of [0,cx,w])near(camera.ray(px,waterline).y,0)
            for(const [sx,sy] of [[cx,cy],[0,0],[w,h*.5],[w,h],[0,h]]){
              const direction=camera.ray(sx,sy)
              const point=vec(...view.eye).addScaledVector(direction,5)
              const [u,v]=view.point(point)
              near(u,sx);near(v,sy)
              // Reproduce the vertex shader from its actual uniforms.
              // This also catches a swapped matrix axis or viewport sign.
              const q=point.clone().applyMatrix4({elements:view.view})
              const [fx,fy,ox,oy]=camera.optics
              near((1+ox+fx*q.x/q.z)*w/2,sx)
              near((1-oy-fy*q.y/q.z)*h/2,sy)
              if(direction.y<-.001){
                const eye=vec(...camera.uniforms.eye)
                const ground=eye.clone().addScaledVector(direction,-eye.y/direction.y)
                const [a,b]=view.point(ground.sub(vec(place[0],0,place[1])).multiplyScalar(1/place[2]))
                near(a,sx);near(b,sy)
              }
            }
            if(view.depth(vec(0,1,0))<.3)continue
            for(let angle=0;angle<6.28;angle+=.16){
              const p=vec(Math.cos(angle),1,Math.sin(angle))
              if(view.depth(p)<.08)continue
              const [u,v]=view.point(p)
              const hit=view.locate((u-geom.x)/geom.r,(v-geom.y)/geom.r)
              near(hit.r,1);near(Math.cos(hit.a),p.x);near(Math.sin(hit.a),p.z)
            }
          }
        }
      }
    }
    if(seat<1){
      // Pure pans stay level. Split and diagonal drags agree and reverse.
      for(const zoom of [.72,1,1.29]){
        const camera=make(seat,.24,zoom)
        const x=w*.38,y=h*.42,u=w*.64,v=h*.27
        const [tilt,yaw]=api.turnView(camera,seat,.24,x,y,u,v)
        const target=make(tilt,yaw,zoom)
        const [level,pan]=api.turnView(camera,seat,.24,x,y,u,y)
        const [pitch,straight]=api.turnView(camera,seat,.24,x,y,x,v)
        near(level,seat);near(straight,.24);near(yaw,pan);near(tilt,pitch)
        const [tilt2,yaw2]=api.turnView(camera,seat,.24,0,0,u-x,v-y)
        near(tilt2,tilt);near(yaw2,yaw)
        assert(yaw>.24 && tilt>seat)
        const [t,a]=api.turnView(target,tilt,yaw,u,v,x,y)
        near(t,seat);near(a,.24)
      }
    }
  }
}
// The horizon stays level, and a straight board remains straight at
// every angle. Positions are measured in world space, not pixels.
for(const [w,h] of [[1440,940],[3440,1440],[390,844]]){
  const t=api.seated*rad
  const camera=headCamera(w,h,w/2,h*.53,h*.222,t,t,0,1,3.52)
  const {view}=camera.bowl([0,0,1])
  for(const z of [-8.72,-4,0,1]){
    const y=view.point(vec(0,0,z))[1]
    for(const x of [-5,-1,1,5])near(view.point(vec(x,0,z))[1],y)
  }
  for(const yaw of [-1,-.4,0,.6,1]){
    const v=headCamera(w,h,w/2,h*.53,h*.222,t,.25,yaw).bowl([0,0,1]).view
    const [x0,y0]=v.point(vec(-2,0,-7)),[x1,y1]=v.point(vec(3,0,-7))
    const [x,y]=v.point(vec(0,0,-7))
    near((x-x0)*(y1-y0),(y-y0)*(x1-x0))
  }
  // A circular stroke can just cross the horizon.
  const horizon=(camera.uniforms.camera[1]-camera.focal*camera.uniforms.forward[1]/camera.uniforms.down[1]-h*.53)/(h*.222)
  near(view.locate(.54,horizon-.001).a,view.locate(.54,horizon+.001).a,.004)
}
for(let i=1;i<=100;i++){
  const r=wetRadius(waterY(i/100))
  // The lip turns inwards above y = .864.
  assert(r>.3&&r<.97)
  if(waterY(i/100)<.864)assert(r>=wetRadius(waterY((i-1)/100)))
}
const geometry=models()
// Emission follows individual lights in the photograph. Sample across
// the upper storey, including the two piers the old light hit by mistake.
const lamps=api.hillsideMap()
const red=(x,y)=>lamps.data[((y-320)*lamps.width+x-512)*4]
assert(red(886,405)>86)
assert(red(867,405)<12)
for(const x of [723,818,838,934,950,1045])for(let y=374;y<433;y++)assert.equal(red(x,y),0)
const spill=(x,y)=>lamps.data[((y-320)*lamps.width+x-512)*4+3]
assert(spill(875,507)>spill(889,507)+60,'a recessed pair of lamps')
assert(spill(881,522)>spill(872,536)&&spill(872,536)>spill(855,567),'steps receding into shadow')
for(const x of [700,860,905,1224])assert.equal(spill(x,492),0)
// One rectangular textile contains the feet and the full resting rod.
// Test the long runner as well as the portrait arrangement of three.
for(const [compact,places] of [
  [false,[[0,0,1]]],[true,[[0,0,1]]],
  [false,[[-1.68,0,1],[1.41,0,.96]]],
  [false,[[-3.288,0,1],[-.278,-.087,.966],[2.811,-.177,.932]]],
  [true,[[0,0,1],[-.609,2.38,.351],[.468,2.368,.329]]]
]){
  const mid=[],span=[]
  api.rugBounds(places.map(place=>({geom:{place}})),compact,mid,span)
  assert.equal(span[0]>span[1],!compact)
  const inside=(x,z,r)=>assert(Math.abs(x-mid[0])+r<span[0]&&Math.abs(z-mid[1])+r<span[1],
    'off the rug '+JSON.stringify({compact,places,x,z,r,mid,span}))
  for(const [x,z,k] of places)inside(x,z,k)
  const [x,z,k]=places.at(-1)
  const rest=places.length>1?api.ensembleRest:compact?api.narrowRest:api.wideRest
  for(const t of [-api.pivot,1.598-api.pivot])
    inside(x+k*(rest.radius*Math.cos(rest.angle)+t*rest.dx),z+k*(rest.radius*Math.sin(rest.angle)+t*rest.dz),.111*k)
}
// Compare exactly the same gust as a slow idle sequence and at 60 Hz.
// No stretch in the warp, no movement along the line or at a frozen time.
const slow=api.prayerFlags(3).cloth,fast=api.prayerFlags(3).cloth
const rest=slow.points.slice()
let motion=0
for(let tick=1;tick<=120;tick++){
  fast.advance(tick/60)
  if(tick%3)continue
  slow.advance(tick/60)
  assert.deepEqual(slow.points,fast.points)
  assert(!slow.advance(tick/60))
  const p=slow.points
  for(let i=slow.start;i<p.length/3;i++){
    const k=3*i,j=k-3*slow.stride
    if((i-slow.start)%slow.panelSize<slow.stride){
      for(let c=0;c<3;c++)assert.equal(p[k+c],rest[k+c])
    }else{
      const span=a=>Math.hypot(a[k]-a[j],a[k+1]-a[j+1],a[k+2]-a[j+2])
      assert(span(p)<=span(rest)+.00001)
      motion=Math.max(motion,Math.abs(p[k+2]-rest[k+2]))
    }
  }
}
assert(motion>.17)
// Repeating a colour must not repeat the cut or seed of the hem.
for(const mesh of [geometry.flags,geometry.portraitFlags]){
  const {points:p,start,stride,panelSize,rows}=mesh.cloth
  const ids=new Set(),hems=new Set()
  for(let i=start;i<p.length/3;i+=panelSize){
    const id=Math.floor(mesh.attributes.uv.array[2*i])
    assert(!ids.has(id))
    ids.add(id)
    const heights=[]
    for(let j=i;j<i+stride;j++)heights.push(p[3*j+1]-p[3*(j+rows*stride)+1])
    hems.add(heights.map(y=>Math.round(1000*(y-heights[0]))).join())
  }
  assert.equal(hems.size,ids.size)
}
// Inclination of the segment between seam and hem centroids, at 60 Hz.
{
  const cloth=api.prayerFlags(11).cloth,p=cloth.points
  const history=[]
  let peak=0,sum=0,n=0,low=90,curve=0,simultaneous=0,delayed=0
  for(let k=1;k<=1800;k++){
    cloth.advance(k/60)
    const angles=[]
    for(let i=cloth.start;i<p.length/3;i+=cloth.panelSize){
      let x=0,y=0,z=0
      for(let j=0;j<cloth.stride;j++){
        const a=3*(i+j),b=a+3*cloth.stride*cloth.rows
        x+=p[b]-p[a];y+=p[b+1]-p[a+1];z+=p[b+2]-p[a+2]
      }
      const angle=Math.atan2(Math.hypot(x,z),-y)/rad
      low=Math.min(low,angle);peak=Math.max(peak,angle);sum+=angle;n++
      // A fold carries the free side away from the straight chord.
      const depth=row=>p[3*(i+cloth.stride*row)+2]-p[3*i+2]
      curve+=Math.abs(depth(3)-.3*depth(10))+Math.abs(depth(7)-.7*depth(10))
      // Follow the gust rather than the much faster flutter of the corners.
      const j=angles.length,mean=.94*(history.at(-1)?.[j]??angle)+.06*angle
      if(j&&k>60){
        simultaneous+=(mean-angles[j-1])**2
        delayed+=(mean-history[0][j-1])**2
      }
      angles.push(mean)
    }
    history.push(angles)
    if(history.length>11)history.shift()
  }
  console.log('Flags (degrees)',{peak,mean:sum/n,low,lagError:delayed/simultaneous})
  assert(delayed<simultaneous,'a gust reaches the next flag about 11 frames later')
  assert(curve/n>.04,'the free edge flexes along the warp')
  assert(peak<=22 && low<4 && sum/n>7 && sum/n<13)
}
assert(slow.normals.every(Number.isFinite))
// The shorter inner rings in a small water mesh must close without
// cracks. Every edge except the outer 168 joins two different triangles.
{
  const {index,attributes:{position}}=geometry.pool
  const p=position.array,edges=new Map()
  assert(index.count<geometry.liquid.index.count/2)
  let area=0
  for(let i=0;i<index.count;i+=3){
    const [a,b,c]=index.array.subarray(i,i+3)
    const x=3*a,y=3*b,z=3*c
    const twice=(p[y+2]-p[x+2])*(p[z]-p[x])-(p[y]-p[x])*(p[z+2]-p[x+2])
    assert(twice>0,'consistent winding')
    area+=twice/2
    for(const [u,v] of [[a,b],[b,c],[c,a]]){
      const k=Math.min(u,v)*position.count+Math.max(u,v)
      edges.set(k,(edges.get(k)||0)+1)
    }
  }
  let rim=0
  for(const [k,n] of edges)if(n===1){
    rim++
    for(const i of [Math.floor(k/position.count),k%position.count])near(Math.hypot(p[i*3],p[i*3+2]),1,1e-6)
  }else assert.equal(n,2)
  assert.equal(rim,168)
  near(area,84*Math.sin(Math.PI/84),1e-6)
}
assert(geometry.canopy.attributes.joint.count===geometry.canopy.attributes.position.count)
for(const mesh of Object.values(geometry)){
  assert.equal(mesh.index.array.BYTES_PER_ELEMENT,2)
  assert.equal(mesh.index.count,mesh.index.array.length)
  assert(mesh.index.array.every(i=>i<mesh.attributes.position.count))
  assert(mesh.attributes.position.count<65536)
  for(const [key,v] of Object.entries(mesh.attributes)){
    assert.equal(v.itemSize,key==='uv'?2:3)
    assert.equal(v.array.length,v.itemSize*mesh.attributes.position.count)
    assert(v.array.every(Number.isFinite))
  }
}
const {Mallet,wideRest,narrowRest,ensembleRest,striker,wrapAngle}=api
// Both a raised and a resting mallet must stay fixed when looking around.
for(const elevation of [15,api.seated,21,23,36,54,60,65,70,75,86]){
  const tilt=elevation*Math.PI/180
  for(const yaw of [-.58,0,.58]){
    const view=neutral(0,0,1,tilt,500,800)
    const hand=new Mallet()
    hand.advance(0,narrowRest)
    const state={...settings,yaw,elevation:12,seat:elevation}
    const home=striker(hand,state,true)
    near(home.tip.distanceTo(striker(hand,settings,true).tip),0)
    const edge=api.restHalfWidth(narrowRest,tilt,view.lens)
    for(const p of [home.tip,home.end])assert(Math.abs(view.point(p)[0])+.1<edge)
    hand.lift=1
    for(let angle=0;angle<Math.PI*2;angle+=.12){
      hand.angle=angle
      for(const wrist of [-1,0,1]){
        hand.wrist=wrist
        const rod=striker(hand,state,true)
        const fixed=striker(hand,{...state,yaw:0,elevation:state.seat},true)
        near(rod.tip.distanceTo(fixed.tip),0)
        near(rod.end.distanceTo(fixed.end),0)
        const a=view.point(rod.tip),b=view.point(rod.end)
        assert(Math.hypot(b[0]-a[0],b[1]-a[1])>.32)
        if(elevation===api.seated)assert(Math.max(Math.abs(a[0]),Math.abs(b[0]))<1.31)
      }
    }
  }
}
// Users draw circles in screen space, including on a tilted bowl. After
// pickup the pad must stay in contact all the way through both angle seams.
for(const elevation of [15,21,30,44,65,86]){
  const view=neutral(500,310,240,elevation*Math.PI/180,1000,700)
  for(const radius of [.21,.42,.97,1.09]){
    const path=new api.RimPath(),p=new Mallet()
    p.advance(0,wideRest)
    for(let t=0;t<=4000;t+=16){
      const a=t*Math.PI/1000, d=radius*(1+.12*Math.sin(3*a))
      const sample={...view.locate(d*Math.cos(a),d*Math.sin(a)),screen:d,t}
      if(!t)path.begin(sample,false,true)
      const step=path.follow(sample)
      assert.equal(step.impact,0)
      p.guide(step.angle,t,step.gap,step.transfer)
      p.advance(t,wideRest)
      if(t>=192){
        assert(p.touching,'lost contact at '+[elevation,radius,t])
        near(wrapAngle(p.angle-sample.a),0,.089)
      }
    }
    assert.equal(path.release(),0)
  }
}
// Changing distance to the projected ellipse is not an inward flick.
// Start at different bearings, including past the far lip at a seated angle.
const seatedView=neutral(0,0,150,api.seated*Math.PI/180,1000,700)
for(const radius of [.25,.37,.50,.65,.85,.96,1.04]){
  for(let i=0;i<=40;i++){
    const path=new api.RimPath()
    for(let t=0;t<2000;t+=16){
      const a=-3+i*.15+t*.0036
      const p={...api.handPoint(seatedView,radius*Math.cos(a),radius*Math.sin(a)),t}
      if(t===0)path.begin(p,p.r>1.14&&!p.body,true)
      else{
        const move=path.follow(p)
        assert(move && !move.impact && !move.gap && !move.transfer)
      }
    }
    assert.equal(path.release(),0)
  }
}
const frontWall={...api.handPoint(seatedView,0,.85),t:0}
assert(frontWall.body)
near(api.tapForce(frontWall,0),api.tapForce({r:1,t:0},0))
// A whole-pixel mouse tracing a foreshortened arc should get the same
// uninterrupted song as a subpixel touch. Include both outer bowls.
for(const seat of [21,35,60])for(const [w,h,r] of [[1280,820,131],[2560,850,210],[390,844,60]]){
  const tilt=seat*rad
  const camera=headCamera(w,h,w/2,h/2,r,tilt,tilt,0,1,api.sceneLens(w,h,r))
  for(const centre of [.17,.5,.78])for(const hover of [false,true]){
    const {view,x,y}=camera.bowl(camera.seatAt(w*centre,h/2,r))
    for(let k=0;k<8;k++){
      const path=new api.RimPath()
      for(let j=0;j<=90;j++){
        const a=k*Math.PI/4+j*Math.PI/45
        const [px,py]=view.point(vec(Math.cos(a),1,Math.sin(a)))
        const p={...api.handPoint(view,(Math.round(px)-x)/r,(Math.round(py)-y)/r),t:j*16}
        if(!j)path.begin(p,false,!hover)
        else {
          const step=path.follow(p,hover)
          assert(step && !step.impact && !step.gap,'rounded arc '+[w,seat,centre,hover,k,j])
        }
      }
      assert.equal(path.release(),0)
    }
  }
}
// Aim at known points of the actual mesh. A screen diagonal distorts the
// ray through the lip, but must neither steer nor cancel a loaded hand.
for(const seat of [21,35,60]){
  const tilt=seat*rad,radius=seat===60?222:204
  const camera=headCamera(1280,820,640,430,radius,tilt,tilt,0,1,api.sceneLens(1280,820,radius))
  const {view,x,y,r}=camera.bowl([0,0,1])
  for(const [degrees,ring] of [[180],[0],[-135],[-45],[135,12],[45,12],[90,10],[30,14]]){
    const a=degrees*rad,[radius,height]=api.vessel[ring]??[1,1]
    const [px,py]=view.point(vec(radius*Math.cos(a),height,radius*Math.sin(a)))
    const sx=(px-x)/r,sy=(py-y)/r
    const start={...api.handPoint(view,sx,sy),t:0}
    near(wrapAngle(start.bearing-a),0,.055)
    if(ring && seat===21)assert(start.body && start.edge===0,'wall under the ray')
    for(const diagonal of [-35,-30,0,30,35]){
      const path=new api.RimPath()
      const d=start.screenAngle+diagonal*rad
      const at=(s,t)=>({...api.handPoint(view,sx+s*Math.cos(d),sy+s*Math.sin(d)),t})
      path.begin(start,false,true)
      for(let i=1;i<=16;i++){
        const step=path.follow(at(i*.028,i*12))
        assert(!step.impact && !step.transfer)
        if(i>9)assert(path.canRelease && step.gap>0,[seat,degrees,diagonal,i].join())
      }
      const before=path.release()
      for(const t of [792,1392,8192]){
        const step=path.follow(at(.442,t))
        near(wrapAngle(step.angle-start.bearing),0)
        assert(!step.impact && step.gap>.34 && path.canRelease && before>.68,[seat,degrees,diagonal,before,step.gap].join())
        near(path.release(),before)
      }
      const hit=path.follow(at(-.05,8224))
      assert(hit.impact>.85 && !hit.transfer)
      near(wrapAngle(hit.angle-start.bearing),0)
      assert.equal(path.release(),0,'only one stroke even after a long pause')
    }
  }
}
// Dampen alternating samples, settle without oscillating and keep the
// tracking error on a steady sweep below a few pixels at a 150px radius.
const steady=new Mallet()
steady.advance(0,wideRest);steady.guide(0,0);steady.land()
for(let t=8;t<=480;t+=8){
  steady.guide(t%16?.019:-.019,t);steady.advance(t,wideRest)
  assert(Math.abs(steady.angle)<.01)
}
for(let t=488;t<=2000;t+=8){
  const a=(t-480)*.003
  steady.guide(a,t);steady.advance(t,wideRest)
  if(t>=696)near(steady.angle,a,.02)
}
for(let t=2008;t<=2320;t+=8){
  const from=steady.angle
  steady.advance(t,wideRest)
  assert(steady.angle>=from && steady.angle<=steady.target+1e-6)
}
near(steady.angle,steady.target,.0001)
function swing(dt){
  const path=new api.RimPath()
  const point=(r,t)=>path.follow({r,screen:r,a:0,t})
  point(1,0)
  assert(point(1.4,50).gap>.12)
  const hit=point(.98,50+dt)
  assert(hit.impact>0 && hit.gap===0)
  assert.equal(point(.96,60+dt),null)
  assert.equal(path.follow({centre:true,r:0,screen:0,a:0,t:80+dt}),null)
  assert.equal(path.follow({r:.95,screen:.95,a:Math.PI,t:100+dt}),null)
  // A deliberate transfer without a backswing still crosses the opening.
  path.begin({r:.95,screen:.95,a:0,t:20+dt})
  assert.equal(path.follow({centre:true,r:0,screen:0,a:0,t:80+dt}),null)
  const other=path.follow({r:.95,screen:.95,a:Math.PI,t:100+dt})
  assert(other.transfer && !other.impact)
  return hit.impact
}
assert(swing(33)>swing(190))
const strength=ms=>api.tapForce({t:0,r:1,pen:0},ms)
for(const delay of [0,1900,6500]){
  const tap={r:1,t:100,pen:0}
  near(api.releaseForce(tap,100,126.8,126.8+delay),strength(26.8))
  near(api.releaseForce(tap,100,725,725+delay),strength(625))
}
assert(strength(40)<strength(230) && strength(230)<strength(540))
assert(strength(600)>2.5*strength(40))
assert(api.strikeGap(strength(600))>api.strikeGap(strength(40)))
assert.equal(strength(600),strength(5000))
near(api.tapForce({r:.1,t:0},40),api.tapForce({r:.1,t:0},500))
assert(api.tapForce({r:1,pen:.8,t:0},0)>api.tapForce({r:1,pen:.1,t:0},500))
function drawStrike(radius,angle=0,tilt=44){
  const path=new api.RimPath()
  const view=neutral(500,310,240,tilt*Math.PI/180,1000,700)
  const at=(r,t,a=angle)=>{
    const [x,y]=view.point(vec(r*Math.cos(a),1,r*Math.sin(a)))
    return {r,t,a,screen:Math.hypot(x-500,y-310)/240}
  }
  path.begin(at(.98,0),false,true)
  const {gap}=path.follow(at(radius,120))
  // Small lateral drift at the end of the draw must not lose the strike.
  path.follow(at(radius,150,angle+.012))
  const release=path.release()
  // Compare different throws at an identical inward speed.
  const inward=path.follow(at(1,150+(radius-1)*500)).impact
  assert.equal(path.release(),0)
  assert.equal(path.follow(at(.96,600)),null)
  return {gap,release,inward}
}
for(const angle of [-Math.PI/2,0,Math.PI/2,Math.PI]){
  for(const tilt of [30,44,86]){
    const a=drawStrike(1.11,angle,tilt),b=drawStrike(1.34,angle,tilt),c=drawStrike(1.56,angle,tilt)
    assert(a.release>0 && a.release*5<c.release && c.release<=1)
    for(const key of ['gap','release','inward'])assert(a[key]<b[key] && b[key]<c[key])
  }
}
const arc=new api.RimPath()
arc.begin({a:0,r:1,screen:1,t:0},false,true)
arc.follow({a:.5,r:1,screen:1,t:100})
arc.follow({a:.5,r:1.5,screen:1.5,t:170})
assert.equal(arc.release(),0)

// A single trackpad sample can cover a whole diameter. Catch the incoming
// side, including a diagonal approach, even when release is outside.
const sample=(x,y,t)=>({r:Math.hypot(x,y),screen:Math.hypot(x,y),a:Math.atan2(y,x),t,centre:Math.hypot(x,y)<.06})
for(const end of [0,-.6,-1.7]){
  for(const y of [0,.42]){
    const path=new api.RimPath()
    path.begin(sample(1,0,0),false,true)
    path.follow(sample(1.55,0,80))
    const hit=path.follow(sample(end,y,124))
    assert(hit.impact>.9 && !hit.transfer)
    const k=(1.55-1.06*Math.cos(hit.angle))/(1.55-end)
    near(1.06*Math.sin(hit.angle),y*k)
    assert(Math.abs(hit.angle)<.25)
    assert.equal(path.release(),0)
    assert.equal(path.follow(sample(-1.6,0,170)),null)
    assert(path.follow(sample(1.44,0,280)).gap>.2)
    assert(path.follow(sample(.93,0,340)).impact>.8)
  }
}
const held=new api.RimPath()
// Picking up the middle of the handle on a portrait screen swings the
// padded end sideways by roughly 25 degrees before the inward movement.
held.begin({r:1.26,screen:1,a:1.95,t:0},true)
for(const [r,a,t] of [[1.19,1.92,16],[1.22,1.77,32],[1.3,1.61,48],[1.34,1.52,64]]){
  assert(held.follow({r,screen:1,a,t},false,true).gap>0)
}
assert(held.follow({r:.98,screen:.7,a:1.50,t:115}).impact>.7)
held.begin(sample(.96,0,0),false,true)
for(let i=1;i<=5;i++)held.follow(sample(.96+i*.03,0,80+180*(i-1)))
assert(held.release()<.28,'a slow short draw is not a held full strike')
held.begin(sample(.99,0,0),false,true)
assert(held.follow(sample(-1.45,0,680)).impact>.97)
held.begin(sample(.99,0,0),false,true)
held.follow(sample(1.52,0,128))
held.follow(sample(1.09,0,213))
assert(held.release()>.96)
const hover=new api.RimPath()
hover.begin(sample(1,0,0))
hover.follow(sample(1.44,0,150),true)
assert(hover.follow(sample(-.7,0,194),true).impact>.86)
assert.equal(hover.follow(sample(-1,0,215),true),null,'follow-through stops on entry')
assert(hover.follow(sample(-1.46,0,850),true).gap>.3,'a fresh draw on the other side')
const back=hover.follow(sample(-.97,0,900),true)
assert(back.impact>.8 && Math.abs(back.angle)>3,'no stuck stop after the cursor crossed the bowl')
hover.begin(sample(1.6,0,0))
assert(!hover.follow(sample(.95,0,48),true).impact)
hover.begin(sample(1,0,0))
hover.follow(sample(1.51,0,128),true)
assert(hover.follow(sample(.94,0,1400),true).impact>.8,'a quiet pause does not cancel the return')
hover.begin(sample(1,0,0))
hover.follow(sample(1.51,0,128),true)
for(let i=1;i<=12;i++)assert(!hover.follow(sample(1.51-.05*i,0,128+i*105),true)?.impact,
  'setting the mallet down slowly is still silent')
const wheel=new api.ScrollTurn()
let delta=0
for(let t=0;t<440;t+=10){
  if(t<200)wheel.push(-.2,3,0,t)
  delta+=wheel.take(t)
}
near(delta,.84,.002)
assert.equal(wheel.take(2000),0)
wheel.push(-8,.1,0,2100)
assert(wheel.take(2100)<0)
const tap=new Mallet()
tap.advance(0,wideRest)
tap.guide(-2.4,0,.11)
tap.advance(64,wideRest)
tap.windUp(64)
assert(!tap.touching)
const impactAt=tap.swing.end
tap.advance(impactAt-1,wideRest)
assert(!tap.touching)
tap.advance(impactAt,wideRest)
assert(tap.touching)
near(tap.angle,-2.4)
near(tap.gap,0)
const stalled=new Mallet()
stalled.advance(0,wideRest)
stalled.guide(2.6,10,.24)
stalled.windUp(40)
stalled.advance(4240,wideRest)
assert(stalled.touching && stalled.moving && !stalled.swing)
near(stalled.angle,2.6)
near(stalled.gap,0)
function trace(dt){
  const p=new Mallet()
  p.advance(0,wideRest)
  for(let t=0;t<=2400;t+=dt){
    p.aim(wrapAngle(t*.003),t)
    const prev=p.angle
    p.advance(t,wideRest)
    assert(Math.abs(p.angle-prev)<=dt*.00951)
  }
  assert(p.touching && p.angle<7.2 && p.angle>6.9 && p.wrist>.4)
  const end=p.angle
  p.aim(7.1,2408)
  p.advance(2408,wideRest)
  assert(p.speed>0 && p.wrist>0)
  for(let t=2424;t<=2800;t+=16){
    p.aim(7.1-.003*(t-2408),t)
    p.advance(t,wideRest)
  }
  assert(p.speed<0 && p.wrist<0)
  return end
}
near(trace(8),trace(32),.004)
near(trace(16),trace(50),.004)
for(const rest of [wideRest,narrowRest,ensembleRest]){
  const p=new Mallet()
  p.advance(0,rest)
  const rod=()=>striker(p,settings,rest===narrowRest)
  const home=rod()
  p.grip=true
  p.pickup=0
  p.aim(rest.angle,0,.24)
  for(let t=10;t<=300;t+=10)p.advance(t,rest)
  near(rod().end.distanceTo(home.end),0)
  p.pickup=1
  p.aim(rest.angle+2.8,300)
  const start=rod()
  near(start.tip.distanceTo(home.tip),0)
  p.advance(360,rest)
  assert(rod().end.distanceTo(start.end)>rod().tip.distanceTo(start.tip))
  for(let t=370;t<=2200;t+=10){
    p.advance(t,rest)
    near(rod().tip.distanceTo(rod().end),1.407)
  }
  assert(p.touching)
  assert(!p.needsFrame)
  p.strike(.9)
  p.advance(2260,rest)
  assert(p.recoil>.04 && !p.touching)
  for(let t=2270;t<=2600;t+=10)p.advance(t,rest)
  assert(p.touching)
  p.aim(p.angle,2600,.25)
  for(let t=2610;t<=2920;t+=10)p.advance(t,rest)
  assert(!p.touching)
  p.grip=false
  for(let t=2930;t<=6150;t+=10)p.advance(t,rest)
  assert(!p.moving)
  near(rod().tip.distanceTo(home.tip),0)
  near(rod().end.distanceTo(home.end),0)
}
const hovering=new Mallet()
// The direct bearing is still current when motion samples arrive at the
// same timestamp as infrequent frames. Only the spring step is capped.
const slowHand=new Mallet()
slowHand.advance(0,wideRest)
for(let t=0;t<=1800;t+=300){
  slowHand.guide(.003*t,t)
  slowHand.advance(t,wideRest)
  near(wrapAngle(slowHand.angle-.003*t),0)
  if(t)assert(slowHand.touching)
}
hovering.hover=true
hovering.aim(2.7,0)
for(let t=0;t<=3500;t+=20)hovering.advance(t,wideRest)
assert(hovering.touching && !hovering.needsFrame)
hovering.aim(2.8,4000)
assert(hovering.needsFrame)
const camera=headCamera(380,820,190,355,151,.74,.28,-.3)
const unit={i:0,geom:camera.bowl([0,0,1]),
  level:()=>.89,pose:new Mallet()}
assert.equal(api.seated,21)
near(api.shiftAt(api.seated*rad)/rad,10)
const landscape=api.shaders.shade.split('vec3 landscape(vec3 direction')[1]
assert.match(landscape,/float altitude=atan\(d.y,length\(d.xz\)\);/)
assert.equal(landscape.match(/altitude\s*[-+*/]?=/g).length,1)
for(let yaw=-180;yaw<=180;yaw+=5){
  const t=api.seated*rad
  const cam=headCamera(1280,820,640,494,155,t,t,yaw*rad,1,api.sceneLens(1280,820,155))
  const fov=2*Math.atan(640/cam.focal)/rad
  assert(fov>64&&fov<71)
  const {forward,down,camera:[,y,f]}=cam.uniforms
  for(let x=0;x<=1280;x+=10)near(cam.ray(x,y-f*forward[1]/down[1]).y,0,1e-10)
}
assert.equal(settings.daytime,'auto')
for(const [hour,mode] of [[0,'night'],[5,'dawn'],[7,'dawn'],[8,'day'],[16,'day'],[17,'sunset'],[19,'dusk'],[20,'night'],[23,'night']]){
  assert.equal(api.localLight(hour),mode)
  assert.equal(api.currentLight(mode),mode)
  assert.equal(api.sunlight[mode].sky.length,2)
}
unit.pose.aim(1.3,0)
for(let t=0;t<=600;t+=10)unit.pose.advance(t,narrowRest)
for(const fill of [0,.15,1]){
  const s={...settings,place:fill===1?1:0,edge:.4,fill,flow:fill,quality:1,camera,tilt:.28,lightMode:'day'}
  const frame=sceneFrame([unit],600,s,380,820)
  assert(frame.trees)
  assert(frame.flight)
  assert.equal(sceneFrame([unit],600,{...s,motion:false},380,820).flight,null)
  assert.equal(sceneFrame([unit],600,{...s,lightMode:'night'},380,820).flight,null)
  if(frame.flags)assert.deepEqual(frame.trees.model,frame.flags.model)
  // Wind changes in idle frames independently from the mallet clock.
  const breeze=sceneFrame([unit],600,{...s,wind:5,air:.78},380,820)
  assert.equal(breeze.deck.wind,5)
  assert.equal(breeze.trees.air,.78)
  assert.deepEqual(breeze.trees.model,frame.trees.model)
  assert.deepEqual(breeze.deck.seats,frame.deck.seats)
  assert(frame.deck.rear>frame.deck.matSize[1])
  const commands=frame.bowls[0]
  assert.equal(commands.some(([cmd])=>cmd==='liquid'),!!fill)
  if(fill){
    const {water,wetRadius:r,meniscus:[rise,run]}=commands.find(([cmd])=>cmd==='liquid')[1]
    assert(rise>0&&water+rise<1)
    near(r+run,wetRadius(water+rise))
  }
  assert.equal(commands.some(([,u])=>u.jet===1),!!fill)
  assert(commands.some(([cmd])=>cmd==='mallet'))
  assert.equal(!!frame.flags,s.place!==2)
  const turn=headCamera(380,820,190,410,137,.35,.15,-1.29)
  const turned=sceneFrame([unit],600,{...s,camera:turn,wind:4},380,820)
  assert.deepEqual(turned.deck.sunDir,frame.deck.sunDir)
  assert.deepEqual(turned.deck.seats,frame.deck.seats)
  assert.deepEqual(turned.trees.model,frame.trees.model)
  assert.deepEqual(turned.votive.model,frame.votive.model)
  assert.equal(turned.votive.wind,4)
  for(const [name,uniforms] of [['deck',frame.deck],['shade',frame.deck],['canopy',frame.trees],['votive',frame.votive],['gliders',frame.flight],['flags',frame.flags], ...commands]){
    if(name==='flags'&&!frame.flags)continue
    for(const match of api.shaders[name].matchAll(/uniform \w+ ([^;]+);/g)){
      for(const key of match[1].split(',')){
        const field=key.split('[')[0]
        // Shared material constants are removed by the GLSL linker when unused.
        const body=api.shaders[name].replace(/\/\/[^\n]*|uniform [^;]+;/g,'')
        if(!new RegExp('\\b'+field+'\\b').test(body))continue
        const value=uniforms[field]
        assert((ArrayBuffer.isView(value)?[...value]:[value].flat()).every(Number.isFinite),name+' '+key)
      }
    }
  }
}
// Smooth small outward steps from the rim at 21° must open the backswing
// without self-cancelling on the initiating frame (contactRadius < p.r).
for(let k=0;k<12;k++){
  const a=-Math.PI+k*Math.PI/6
  const path=new api.RimPath()
  const sx=Math.cos(a), sy=Math.sin(a)*Math.sin(api.seated*Math.PI/180)
  const start={...api.handPoint(seatedView,sx,sy),t:0}
  path.begin(start,false,true)
  let opened=false
  for(let step=1;step<=18;step++){
    const d=1+step*.035
    const p={...api.handPoint(seatedView,sx*d,sy*d),t:step*16}
    const move=path.follow(p)
    if(path.free){
      opened=true
      assert(move && move.gap>0,'gap opened at angle '+a)
      break
    }
  }
  assert(opened && path.canRelease,'outward draw opened at angle '+a)
}
const tape={notes:[144],shape:{rich:1,pulse:1},ms:1234,events:[[0,0,0,144,.83,.91]]}
assert(validTape(tape))
tape.events[0].push(2.31,.62,1,0)
assert(validTape(tape))
for(const [field,bad] of [[6,4],[7,-.1],[7,1.01],[8,3],[9,NaN]]){
  const invalid=structuredClone(tape)
  invalid.events[0][field]=bad
  assert(!validTape(invalid))
}
console.log('OK: circles, trackpad, impact, draw, hold, pickup, inertia, reversal, contact, return, neck pivot, projection, landscape, meshes, uniforms, water, old and new tapes')
