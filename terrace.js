// A display may refresh at 30 Hz to save power. Frames are then a steady 33 ms
// apart with little work in each. Give up detail only below about 24 frames
// a second, or when drawing itself takes most of a long frame.
const overloaded=(dt,renderMs)=>dt>42||dt>29&&renderMs>22
// Enough pixels for a sharp rim on a dense display. Slower devices step down
// from here by themselves.
const mostPixels=4500000
// How long the light takes to follow a choice in the menu, in ms, and how long
// to wait for a lost WebGL context while somebody is looking.
const lightTurn=1200,patience=4000
// Static views use the same models rendered from two camera positions. A
// projected clip keeps the water behind the lip even when the level is low.
class StillView{
  constructor(canvas,art){
    this.g=canvas.getContext('2d');this.art=art
  }
  render(frame,units,t,s,w,h){
    const g=this.g
    g.setTransform(g.canvas.width/w,0,0,g.canvas.height/h,0,0)
    g.clearRect(0,0,w,h)
    for(const u of units){
      const {x,y,r,view}=u.geom
      const a=frame.bowls[u.i][0][1]
      if(frame.flags&&s.elevation<68){
        g.save()
        if(a.day<.5)g.filter='brightness(.66) saturate(.8)'
        g.drawImage(this.art.garland,x-4.8*r,y-4*r,4.8*r,3.75*r)
        g.restore()
      }
      const [sx,sy]=view.point(vec(0,0,0))
      const rod=frame.bowls[u.i].find(q=>q[0]==='mallet')
      const back=rod&&Math.sin(u.pose.angle)<0
      g.save()
      g.translate(sx,sy);g.scale(r,r*Math.sin(s.tilt))
      const sh=g.createRadialGradient(0,0,.42,0,0,1.27)
      sh.addColorStop(0,'#000f');sh.addColorStop(.34,'#000a');sh.addColorStop(1,'#0000')
      g.fillStyle=sh;g.fillRect(-1.3,-1.3,2.6,2.6);g.restore()
      if(back)this.mallet(u,a,s,t)
      const top=s.elevation>68
      g.save()
      if(u.i===1)g.filter='hue-rotate(-17deg) saturate(1.36)'
      if(u.i===2)g.filter='saturate(.16) brightness(1.33)'
      if(a.day<.45)g.filter=(g.filter==='none'?'':g.filter+' ')+'brightness(.85) saturate(.8)'
      const size=r*1024/480
      g.drawImage(top?this.art.top:this.art.bronze,x-size*.5,y-r*(top?1.05:.50),size,size)
      g.restore()
      this.interior(u,t,s,a)
      if(rod&&!back)this.mallet(u,a,s,t)
    }
  }
  interior(u,t,s,a){
    const {view,x,r}=u.geom,g=this.g
    // Project the full conic. The ellipse centre moves towards the player
    // as the camera approaches the plane of the rim.
    function ellipse(radius,height){
      const front=view.point(vec(0,height,radius))[1]
      const rear=view.point(vec(0,height,-radius))[1]
      const depth=1+(1-height)*Math.sin(s.tilt)/view.lens
      const lean=radius*Math.cos(s.tilt)/view.lens
      return [x,(front+rear)*.5,r*radius/Math.sqrt(depth*depth-lean*lean),(front-rear)*.5]
    }
    g.save();g.beginPath();g.ellipse(...ellipse(.962,.992),0,0,2*Math.PI);g.clip()
    const energy=clip(u.level(t)+s.flow*.7)
    if(s.fill>.002)this.surface(t,s,u.i,energy,a,ellipse(a.wetRadius,a.water))
    g.restore()
    if(s.fill>.002)this.drops(view,r,t,s,a,energy)
  }
  surface(t,s,i,e,{antinode,contrast},[x,cy,R,ry]){
    const id=s.place===2?'water2':s.elevation>68?'waterTop':
      s.lightMode==='night'||s.lightMode==='dusk'?'water0':s.lightMode==='day'?'waterDay':'water1'
    const g=this.g,water=this.art[id]||this.art.water1
    g.save()
    g.translate(x,cy);g.scale(R,ry)
    g.beginPath();g.arc(0,0,1,0,2*Math.PI);g.clip()
    g.globalAlpha=clip(.55+s.fill,.51,1)
    if(i===1)g.scale(-1,1)
    if(i===2)g.scale(1,-1)
    g.drawImage(water,-1,-1,2,2)
    if(e>=.015){
      const rows=Math.min(220,Math.round(ry))
      for(let j=0;j<rows;j++){
        const z=j/rows*2-1,wave=Math.sin(z*48-t*.007)*e
        const delta=wave*(.02+.026*Math.cos(z*25+t*.002))
        g.drawImage(water,0,water.height*j/rows,water.width,water.height/rows,delta-1.035,z-.001,2.07,2/rows+.004)
      }
      g.lineWidth=.004
      for(let j=0;j<18;j++){
        const v=(j/18+t*.00035)%1
        g.beginPath()
        for(let k=0;k<=96;k++){
          const ph=k*Math.PI/48
          const rr=v*(1+.064*e*contrast*Math.cos(4*(ph-antinode))*Math.cos(t*.006-v*8))
          g.lineTo(rr*Math.cos(ph),rr*Math.sin(ph))
        }
        g.strokeStyle='rgba(255,234,199,'+(e*v*.24)+')';g.stroke()
      }
    }
    g.restore()
  }
  drops(view,r,t,s,a,e){
    const g=this.g
    if(e>.55){
      g.save()
      for(let k=0;k<9;k++){
        const f=(t*(.00188+k*.00009)+k*.412)%1
        const angle=k*1.62
        const [x1,y1]=view.point(vec(Math.cos(angle)*a.wetRadius*(.9-f*.19),
          a.water+4*f*(1-f)*.23*(e-.55)*2.,Math.sin(angle)*a.wetRadius*(.9-f*.19)))
        const d=r*.011*clip((e-.55)*2)
        g.fillStyle='#192338bc';g.beginPath();g.arc(x1,y1,d,0,Math.PI*2);g.fill()
        g.fillStyle='#fff7d7aa';g.beginPath();g.arc(x1-d*.35,y1-d*.35,d*.41,0,Math.PI*2);g.fill()
      }
      g.restore()
    }
    if(s.flow>.01){
      g.save()
      const [px,py]=view.point(vec(-.28,a.water,-.1))
      g.globalAlpha=s.flow;g.beginPath();g.moveTo(px,0);g.lineTo(px,py)
      g.strokeStyle='#92c8e3aa';g.lineWidth=r*.035;g.stroke()
      g.lineWidth=r*.01;g.strokeStyle='#fff9';g.stroke()
      g.restore()
    }
  }
  mallet(u,a,s,t){
    const g=this.g,{view,r}=u.geom
    const [x,y]=view.point(vec(...a.tip)),[ex,ey]=view.point(vec(...a.handle))
    const len=Math.hypot(ex-x,ey-y)
    g.save();g.translate(x,y);g.rotate(Math.atan2(ey-y,ex-x))
    if(s.multi)g.globalAlpha=u.pose.shown
    if(u.pose.lift<.99){
      g.shadowColor='rgba(0,0,0,'+(1-u.pose.lift)+')'
      g.shadowBlur=r*.06;g.shadowOffsetY=r*.048;g.shadowOffsetX=r*.034
    }
    g.drawImage(this.art['stick'+s.tool],-len*.103,-.133*r,len*1.2,r*.266)
    g.restore()
  }
}
class Terrace {
  constructor(){
    this.canvas=$('scene')
    this.fill=settings.amount;this.flow=0
    this.last=0;this.pressure=0;this.renderMs=0;this.quality=1;this.wind=0
    this.art={}
    this.ready=false
    this.hour=null;this.losses=[];this.attempt=0
    this.frame=new Frame()
  }
  async loadArt(names){
    await Promise.all(names.map(async name=>{
      const img=this.art[name]=new Image()
      await new Promise((ok,fail)=>{
        img.onload=ok;img.onerror=()=>fail(Error(name));img.src=bowlArt[name]
      })
    }))
  }
  // The light of this moment. By the clock it changes a little every few
  // seconds. A choice in the menu, or a page that wakes up at another time of
  // the day, gets there in about a second from whatever is on the screen.
  daylight(t){
    const goal=lightAt(settings.daytime),{place,daytime}=settings,{style,dataset}=document.body
    if(dataset.light!==goal.mode){
      dataset.light=goal.mode
      for(const [i,id] of ['lake','garden'].entries())
        style.setProperty('--'+id,'url('+bowlArt[sunlight[goal.mode].sky[i]]+')')
    }
    if(!this.ready||this.still||place===2){
      this.hour=null
      return goal
    }
    const skies=[goal.from,goal.to].map(name=>sunlight[name].sky[place])
    if(!skies.every(id=>this.art[id]?.naturalWidth)){
      const missing=skies.filter((id,i)=>!this.art[id]&&skies.indexOf(id)===i)
      if(missing.length)this.loadArt(missing).then(layout).catch(()=>{for(const id of missing)delete this.art[id]})
      // The present light stays until the picture for the next one is here.
      return this.hour?.place===place?this.hour.now:goal
    }
    let h=this.hour
    if(!h||h.place!==place||reduce)h=this.hour={place,daytime,now:goal,since:null}
    else{
      const way=Math.abs(goal.day-h.now.day)+Math.abs(goal.twilight-h.now.twilight)
      if(way>(h.daytime!==daytime?.004:h.since==null?.1:Infinity)){
        this.backend.holdSky()
        h.past=h.now;h.since=t
      }
      h.daytime=daytime
    }
    // Thirty steps a second are enough for a slow change, and every other
    // frame is spared the painting of the distance.
    const part=h.since==null?1:ease(Math.floor(36*clip((t-h.since)/lightTurn))/36)
    if(part===1)h.since=null
    h.now=part<1?{...goal,...mixLight(h.past,goal,part)}:goal
    this.backend.blendSky(...skies.map(id=>this.art[id]),goal.turn,part)
    return h.now
  }
  get turning(){return this.hour?.since!=null}
  // Has the clock moved on since the last picture?
  get late(){
    const now=this.hour?.now,goal=now&&lightAt(settings.daytime)
    return !!now&&(goal.day!==now.day||goal.twilight!==now.twilight)
  }
  async init(){
    const {from,to}=lightAt(settings.daytime)
    const skies=new Set([from,to].map(name=>sunlight[name].sky[settings.place]||'lake'))
    await this.loadArt([...skies,'gompa','chorten','range','spurs','bark','ficus','walnut','craft','prayer','cedar','khaden'])
    const canvas=this.canvas
    const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
    if(gl){
      canvas.addEventListener('webglcontextlost',e=>{
        // Without this the browser would never offer the context again.
        e.preventDefault()
        if(this.canvas===canvas)this.lose()
      })
      canvas.addEventListener('webglcontextrestored',()=>{
        if(this.canvas===canvas&&!this.leaving)this.start(gl)
      })
    }
    await this.start(gl)
  }
  // Build everything from scratch for a new or a returned context.
  async start(gl){
    const attempt=++this.attempt
    clearTimeout(this.waiting)
    try{
      if(!gl)throw Error('WebGL 2 unavailable')
      const backend=await new BowlGL(gl).open(this.art)
      if(attempt!==this.attempt)return
      if(gl.isContextLost())throw Error('WebGL context lost')
      this.backend=backend
      document.body.dataset.renderer='webgl'
      this.hour=null;this.ready=true
      layout();this.paint(performance.now());wake()
    }catch(error){
      // A context that has just been lost again may still come back.
      if(attempt!==this.attempt||gl?.isContextLost())return
      console.info('Canvas 2D:',error.message)
      await this.useStill()
    }
  }
  // Sleep, a driver update or a hungry neighbour can take the context away.
  // The browser usually returns it within moments. Until then the page shows
  // its plain background and the music goes on. The prepared views take over
  // only if the context stays away or keeps breaking.
  lose(){
    const now=performance.now()
    this.losses=[...this.losses.filter(t=>now-t<60000),now]
    this.attempt++
    this.ready=false;this.backend=null
    delete document.body.dataset.renderer
    if(this.losses.length>3)this.useStill()
    else this.await()
  }
  await(){
    clearTimeout(this.waiting)
    this.waiting=setTimeout(()=>document.hidden?this.await():this.useStill(),patience)
  }
  async useStill(){
    if(this.leaving)return
    this.leaving=true;this.ready=false;this.hour=null
    clearTimeout(this.waiting)
    await this.loadArt(Object.keys(bowlArt).filter(name=>/^(bronze|top|stick|water|garland)/.test(name)))
    for(const name of ['khaden','cedar'])document.body.style.setProperty('--'+name,'url('+bowlArt[name]+')')
    const next=this.canvas.cloneNode(false)
    this.canvas.replaceWith(next);this.canvas=next
    this.backend=new StillView(next,this.art)
    this.still=true
    document.body.dataset.renderer='canvas'
    settings.elevation=settings.seat
    settings.yaw=0;settings.cinema=false;this.ready=true;this.moved=true
    layout();wake()
  }
  resize(w,h){
    const limit=this.backend?.textureLimit??Infinity
    const ratio=Math.min(devicePixelRatio||1,this.still?1.5:2,Math.sqrt(mostPixels/(w*h)),limit/Math.max(w,h))*this.quality
    if(this.canvas.width!==Math.round(w*ratio)||this.canvas.height!==Math.round(h*ratio)){
      this.canvas.width=Math.round(w*ratio);this.canvas.height=Math.round(h*ratio)
    }
  }
  compose(t){
    const w=stage.clientWidth,h=stage.clientHeight,n=units.length
    if(!w||!h)return
    const stack=n>1&&h>w*1.06
    const single=n===1,portrait=w<h*1.13
    const cinematic=!this.still&&settings.cinema&&document.body.dataset.mode==='sessions'&&!reduce
    const yaw=clip(settings.yaw+(cinematic?cinemaPan*Math.sin(t*.000157):0),-panLimit,panLimit)
    const elevation=clip(settings.elevation+(cinematic?3*Math.sin(t*.000216):0),lookUp,maxPitch(settings.seat))
    // The original 2D sprite was photographed at 21 degrees. Preserve
    // that angle for its water mask and the handle in the fallback.
    const angle=this.still&&settings.seat!==overhead?21:settings.seat
    const seat=angle*radians,tilt=this.still?seat:elevation*radians
    const edge=settings.place===2?0:tableEdge(settings.seat,single,stack)
    const daylight=this.daylight(t)
    this.state={...settings,daylight,lightMode:daylight.mode,tilt,yaw,edge,elevation,quality:this.quality,fill:this.fill,flow:this.flow,multi:!single,cinematic}
    this.resize(w,h)
    this.state.pixelRatio=this.canvas.width/w
    const bg=$('horizon'),bgW=Math.max(w*1.02,h*edge*3.03)
    const bgX=(w-bgW)*.5
    const bgY=(edge*h-bgW/3)*.42
    const key=[w,h,edge,bgX,settings.place].join()
    if(this.bgKey!==key){
      this.bgKey=key
      bg.style.width=bgW+'px';bg.style.height=bgW/3+'px'
      bg.style.transform='translate('+bgX+'px,'+bgY+'px)'
      $('table').style.top=(this.still&&elevation>68?0:h*edge-1)+'px'
    }
    const playBottom=h-(document.body.dataset.mode==='sessions'?(w<550?165:130):h<540?70:109)
    const upper=single?(h<540?46:w<600?82:84):Math.max(h<540?46:72,Math.min(h*.255,playBottom*.305))
    const rowH=(playBottom-upper)/(stack?2:1)
    const sine=Math.sin(seat),cosine=Math.cos(seat)
    const lens=distance
    const yMin=sine/(1+cosine/lens)
    const yMax=Math.max(sine/(1-cosine/lens),(.75*sine+.88*cosine)/(1-(.75*cosine-.88*sine)/lens))
    // Layout in the neutral pose, independent of gaze and zoom. A long,
    // narrow display must not force an ultra-wide-angle lens.
    let camera
    // The words under a single bowl share the lowest row with the buttons.
    // A practice needs that row and the one above it for itself.
    const rows=document.body.dataset.mode==='sessions'?document.querySelector('footer').offsetHeight+24:22
    for(const u of units){
      const row=stack&&u.i?1:0
      const cols=stack?(row?n-1:1):n
      const slot=(u.i-row+.5)/cols
      const cx=w*(cols===3?mix(.5,slot,.925):slot)
      let rr,cy
      if(single){
        const top=+(settings.seat===overhead)
        const widthLimit=portrait?Math.min(.365,.5/restHalfWidth(narrowRest,seat,lens)):.204
        if(top){
          rr=Math.max(16,Math.min(w*widthLimit,(portrait?.217:.262)*h,(playBottom-upper-24)/(yMin+yMax+.7)))
          cy=Math.min(h*.442,playBottom-rr*yMax+8)
        }else{
          // Leave space for the cushion and for the mallet lying in
          // front on a phone. The guide must not change the view on fade.
          const below=portrait?1.92:1.31
          const bottom=playBottom-(h<540?2:portrait?12:6)
          const fit=Math.max(h*.155,(bottom-h*.583)/below)
          rr=Math.max(16,Math.min(w*widthLimit,(portrait?.17:.202)*h,fit))
          cy=Math.min(h*(portrait?.562:.607),bottom-rr*below)
        }
      }else{
        rr=Math.max(28,Math.min(rowH/(yMin+yMax+.83),w/cols*.405))*(1-u.i*.064)
        cy=upper+(row+.5)*rowH-(yMax-yMin)*rr*.5-12
        if(!stack&&settings.seat!==overhead){
          const limit=n===3?w*.121:w*.18
          rr=Math.min(rr,limit*(1-u.i*.046),Math.max(28,(playBottom-h*.521-28)/1.38))
          cy=Math.min(h*.573,playBottom-rr*1.37-28)
        }
      }
      if(!camera){
        const film=!single&&!stack?
          Math.max(lens,Math.min(w*.589,h*.959)/rr,h*.742/rr):
          settings.seat===overhead ? Math.max(lens,w*.51/rr) :
          Math.max(4.28,Math.min(w*.562,h*.93)/rr,h*.77/rr)
        camera=headCamera(w,h,w/2,cy,rr,seat,tilt,yaw,settings.zoom,film)
        this.state.camera=camera
      }
      // Canvas uses two pre-rendered poses, each with its own central crop.
      const lensView=this.still?headCamera(w,h,cx,cy,rr,seat,seat,0,settings.zoom,lens,0):camera
      const {x,y,r}=u.geom=lensView.bowl(lensView.seatAt(cx,cy,rr))
      u.btn.hidden=x+1.4*r<0||x-1.4*r>w||y+1.6*r<0||y-1.4*r>h
      const round=v=>Math.round(v*100)*.01+'px'
      const style=u.el.style
      style.left=round(x);style.top=round(y)
      style.setProperty('--d',round(2*r));style.setProperty('--up',round(r*yMin))
      style.setProperty('--down',round(r*yMax))
      style.setProperty('--caption-x',single?round(w*.5-x):'0px')
      const labelDepth=!single&&settings.seat!==overhead?
        Math.max(r*yMax,u.geom.view.point(vec(0,.017,.658))[1]-y):r*yMax
      style.setProperty('--caption',single?'calc('+round(h-y-rows)+' - var(--bottom))':round(labelDepth+(h<540?20:30)))
    }
    if(this.still){
      const plane=$('table').style
      const {r,y}=units[0].geom
      const radius=single?r:Math.min(h*.285,w*.37)
      plane.setProperty('--origin',y-parseFloat(plane.top)+'px')
      plane.setProperty('--r',radius+'px')
      // Project the boards on the same plane as the mat. Bound the backing
      // layer on large screens before applying the perspective transform.
      const scale=Math.max(1,radius/96)
      plane.setProperty('--scale',scale)
      plane.setProperty('--tile',5.26*radius/scale+'px')
      plane.setProperty('--surface','translate(-50%,-50%) perspective('+lens*radius+'px) '+
        'translate3d(0,'+radius*cosine+'px,'+(-radius*sine)+'px) rotateX('+(90-angle)+'deg)')
    }
    this.w=w;this.h=h
  }
  animateLandscape(t,visible,playing){
    clearTimeout(this.idle)
    const s=this.state
    const live=s.motion&&!this.still&&!document.hidden&&s.place!==2
    if(live){
      const elapsed=this.tick==null?0:clip(t-this.tick,0,150)
      this.wind+=elapsed*.001
    }
    this.tick=live?t:null
    s.wind=this.wind
    // A common gust envelope, with faster local flutter on the cloth.
    s.air=breezeAt(s.wind)
    // In an undisturbed scene let the display sleep between ambient
    // frames. Input and a moving mallet always wake the next frame.
    if(!live||playing||!visible)return
    const pause=(this.w<700?50:42)-(performance.now()-t)
    this.idle=setTimeout(wake,Math.max(0,pause-8))
  }
  paint(t){
    if(!this.ready||!this.state)return
    this.updateView?.(t)
    const moved=this.moved
    this.moved=false
    const dt=clip(t-this.last,0,70)
    // Never skip the contact frame or throttle a live stroke during a decay.
    if(!moved&&dt<29&&(this.still||this.quality<.71)&&
      !units.some(u=>u.pose.needsFrame) &&
      (this.running||units.some(u=>u.ringing(t)||u.pose.grip))){wake();return}
    // Restore full detail after a gesture. Deliberately spaced quiet
    // frames are not evidence of GPU pressure.
    const playing=moved||this.running||units.some(u=>u.pose.needsFrame||u.ringing(t))
    const turning=this.turning
    let reframe=moved||this.state.cinematic||turning
    if(this.wasPlaying&&!playing&&this.quality<1&&!this.still){
      this.quality=1;this.pressure=0
      reframe=true
    }else if(this.wasPlaying&&playing&&dt>0&&t-this.last<500&&!this.still&&!turning){
      // Hysteresis avoids resizing the buffer on an occasional long frame.
      this.pressure=clip(this.pressure+(overloaded(dt,this.renderMs)?1:-.38),0,16)
      if(this.pressure>=16&&this.quality>.61){
        this.quality=Math.max(.6,this.quality*.84);this.pressure=0
        reframe=true
      }
    }
    this.wasPlaying=playing
    this.last=t
    this.running=false
    const delta=settings.amount-this.fill
    if(Math.abs(delta)>.0001||this.flow>0){
      this.fill+=clip(delta,-dt*.00061,dt*.00061)
      this.flow=clip(this.flow+dt*(delta>.004?.008:-.009))
      this.running=true
    }
    if(reframe)this.compose(t)
    if(this.state.cinematic||turning)this.running=true
    const s=this.state
    const horizon=s.camera.ray(this.w*.5,0)
    const outside=horizon.y>-.4*Math.hypot(horizon.x,horizon.z)
    this.animateLandscape(t,outside,this.running||moved||!!frame)
    s.fill=this.fill;s.flow=this.flow
    const scene=sceneFrame(units,t,s,this.w,this.h,this.frame)
    const began=performance.now()
    this.backend.render(scene,units,t,s,this.w,this.h)
    this.renderMs=mix(this.renderMs,performance.now()-began,.2)
    if(this.running||moved)wake()
  }
}
