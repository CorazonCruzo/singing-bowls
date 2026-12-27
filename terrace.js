// A display can refresh at a steady 30 Hz to save power. A device that
// recently delivered faster frames can be GPU bound even if JS was cheap.
const overloaded=(dt,renderMs)=>dt>42||dt>29&&renderMs>22
// Enough pixels for a sharp rim on a dense display. Slower devices step down
// from here by themselves.
const mostPixels=4500000
// How long the light takes to follow a choice in the menu, in ms, and how long
// to wait for a lost WebGL context while somebody is looking.
const lightTurn=1200,patience=4000
// Project a horizontal circle as an ellipse sheared towards the vanishing
// point. Front and rear are the exact extrema in screen y, even off axis.
function disc(view,radius,height){
  const front=vec(0,height,radius),rear=vec(0,height,-radius)
  const [x1,y1]=view.point(front),[x0,y0]=view.point(rear)
  const a=view.depth(front),b=view.depth(rear),width=view.focal*radius/Math.sqrt(a*b)
  return [(x1+x0)/2,(y1+y0)/2,width,(y1-y0)/2,(x1-x0)/2,(b-a)/(a+b)]
}
function onDisc(g,[x,y,w,h,skew]){
  g.transform(w,0,skew,h,x,y)
}

// A light map for the prepared Canvas 2D reflection. The same polar
// chart drives both renderers. The fallback approximates highlights
// and shadows, without a clock or a second source of surface waves.
class StillWater{
  constructor(detail){
    this.detail=detail
    const canvas=document.createElement('canvas')
    const n=canvas.width=canvas.height=detail?116:168
    this.g=canvas.getContext('2d')
    this.image=this.g.createImageData(n,n)
    this.lookup=new Float32Array(n*n*3)
    const {around,rows}=charts[detail]
    this.values=new Float32Array(around*rows)
    this.phase=new Float32Array(around)
    this.circle=Float32Array.from(this.phase,(_,i)=>Math.cos(i*2*Math.PI/around))
  }
  // The near half of a disc takes up more of its projected ellipse.
  // Invert that projection once per change of water level or camera.
  locate(skew,around,rows){
    const n=this.image.width,scale=Math.sqrt(1-skew*skew),map=this.lookup
    for(let j=0,k=0;j<n;j++){
      const v=(2*j+1)/n-1,f=1/(1+skew*v),z=(v+skew)*f
      for(let i=0;i<n;i++,k+=3){
        const x=((2*i+1)/n-1)*scale*f
        const a=around*(1+Math.atan2(z,x)/(2*Math.PI))
        const r=Math.min(rows-1.0001,Math.sqrt(x*x+z*z)*(rows-1))
        map[k]=Math.floor(r)*around+(Math.floor(a)&(around-1))
        map[k+1]=a-Math.floor(a);map[k+2]=r-Math.floor(r)
      }
    }
    this.skew=skew
  }
  // Use the slope and curvature of the returning packet. Its light
  // joins the other waves before projection, also when fronts cross.
  landings({rings,impacts,wet},sun,around,rows){
    const {circle,values}=this
    for(let i=0;i<4*impacts;i+=4){
      const x=rings[i],z=rings[i+1],d=rings[i+2],centre=Math.hypot(x,z)
      const size=rings[i+3]*Math.exp(-2.9*d)*(1-smoothstep(.35,.47,d))/Math.sqrt(1+6*d)
      const width=Math.max(wet/rows,1/(beadK*basin)+.027*d)
      const low=Math.max(0,d-width*4)**2,high=(d+width*4)**2
      for(let row=0;row<rows;row++){
        const r=wet*row/(rows-1)
        if(Math.abs(r-centre)>d+width*4)continue
        for(let j=0;j<around;j++){
          const dx=r*circle[j]-x,dz=r*circle[(j-around/4)&(around-1)]-z
          const q=dx*dx+dz*dz+.000049
          if(q>high||q<low)continue
          const dist=Math.sqrt(q),u=(dist-d)/width,b=u*u
          const slope=u*(3-b)*(dx*sun[0]+dz*sun[2])/dist
          values[row*around+j]+=size*Math.exp(-b/2)*(.48*(3+b*(b-6))+slope)
        }
      }
    }
  }
  draw(g,pond,skew,sun){
    const {detail,shown,wet,cross,travel}=pond,{around,rows}=charts[detail]
    if(this.skew!==skew)this.locate(skew,around,rows)
    const {values,phase,lookup,image}=this,chart=pond.chart[detail]
    for(let i=0,k=0;i<values.length;i++,k+=4){
      values[i]=5*(sun[0]*chart[k+1]+sun[2]*chart[k+2])-.13*chart[k+3]
    }
    const {sector}=fanChart,active=pond.sounding|pond.radiating
    for(let j=0;j<orders.length;j++){
      if(!(active&(1<<j)))continue
      const k=shown[4*j]*wet,h=shown[4*j+1]*wet,m=shown[4*j+2],origin=shown[4*j+3]
      const weight=steepness[j]/(1+(k/rows)**4*.12)
      const band=1/(1+(h/rows)**4*.12)
      if(weight+band<.002)continue
      const span=2*orders[j]*sector/around
      for(let i=0;i<around;i++)phase[i]=Math.cos(m*(i*2*Math.PI/around-origin))
      for(let row=0;row<rows;row++){
        const r=row/(rows-1),edge=smoothstep(.11,.55,r)
        const base=(j*fanChart.rows+Math.round(r*(fanChart.rows-1)))*sector
        const outer=weight*edge,arc=outer*Math.cos((1-r)*k)
        const beam=band*edge*Math.sin((1-r)*h)
        const turn=outer*smoothstep(m,m+5,r*k)*Math.sin((1-r)*k)
        for(let i=0;i<around;i++){
          const a=i*span,l=Math.floor(a),u=base+l%sector,v=base+(l+1)%sector
          const b=mix(cross[u],cross[v],a-l),c=mix(travel[u],travel[v],a-l)
          values[row*around+i]+=c*beam+b*(.64*arc+turn*phase[i])
        }
      }
    }
    if(pond.impacts)this.landings(pond,sun,around,rows)
    const data=image.data
    for(let p=0,i=0;p<data.length;p+=4,i+=3){
      const k=lookup[i],next=(k&(around-1))===around-1?k+1-around:k+1,x=lookup[i+1]
      const light=mix(mix(values[k],values[next],x),mix(values[k+around],values[next+around],x),lookup[i+2])
      data[p]=light>0?255:25;data[p+1]=light>0?249:31;data[p+2]=light>0?222:36
      data[p+3]=Math.min(158,Math.abs(light)*292)
    }
    this.g.putImageData(image,0,0)
    g.drawImage(this.g.canvas,-1,-1,2,2)
  }
}
class StillView{
  constructor(canvas,art){
    this.g=canvas.getContext('2d');this.art=art
  }
  render(frame,units,t,s,w,h){
    const g=this.g
    g.setTransform(g.canvas.width/w,0,0,g.canvas.height/h,0,0)
    g.clearRect(0,0,w,h)
    let front
    for(const u of units){
      const {x,y,r,view}=u.geom
      const a=frame.bowls[u.i][0][1]
      if(frame.flags&&s.edge>.15){
        g.save()
        if(a.day<.5)g.filter='brightness(.66) saturate(.8)'
        const width=Math.min(w*.43,h*s.edge*1.85)
        g.drawImage(this.art.garland,0,-width*.49,width,width*.78)
        g.restore()
      }

      const rod=frame.bowls[u.i].find(q=>q[0]==='mallet')
      const back=rod&&a.tip[2]<0&&a.tip[1]<1.05
      g.save()
      onDisc(g,disc(view,1,0))
      const sh=g.createRadialGradient(0,0,.42,0,0,1.27)
      sh.addColorStop(0,'#000f');sh.addColorStop(.34,'#000a');sh.addColorStop(1,'#0000')
      g.fillStyle=sh;g.fillRect(-1.3,-1.3,2.6,2.6);g.restore()
      if(back)this.mallet(u,a,s,t)
      const rim=disc(view,1,1)
      g.save()
      if(u.i===1)g.filter='hue-rotate(-17deg) saturate(1.36)'
      if(u.i===2)g.filter='saturate(.16) brightness(1.33)'
      if(a.day<.45)g.filter=(g.filter==='none'?'':g.filter+' ')+'brightness(.85) saturate(.8)'
      // The two baked views supply the material. Fit the side below
      // the equator and the opening separately, so the lip follows the ray.
      const [cx,cy,rx,ry]=rim
      const base=disc(view,.68,.02)
      const bottom=base[1]+base[3]
      if(bottom>cy+ry){
        g.save()
        g.transform(rx,0,base[0]-cx,bottom-cy,cx,cy)
        g.drawImage(this.art.bronze,0,286,1024,550,-1.04,0,2.08,1)
        g.restore()
      }
      g.save()
      onDisc(g,rim)
      g.drawImage(this.art.top,-1.075,-1.075,2.15,2.15)
      g.restore()
      g.restore()
      if(s.fill>.002){
        g.save()
        g.beginPath()
        g.save()
        onDisc(g,disc(view,.962,.992))
        g.arc(0,0,1,0,2*Math.PI)
        g.restore()
        g.clip()
        this.surface(s,u.i,u.pond,a.sunDir,disc(view,a.wetRadius,a.water))
        g.restore()
        this.drops(view,r,s,a,u.spray)
      }
      if(rod&&!back)front=u
    }
    if(front)this.mallet(front,frame.bowls[front.i][0][1],s,t)
  }
  surface(s,i,pond,sun,ellipse){
    const id=s.place===2?'water2':s.elevation>68?'waterTop':
      s.lightMode==='night'||s.lightMode==='dusk'?'water0':s.lightMode==='day'?'waterDay':'water1'
    const g=this.g,water=this.art[id]||this.art.water1
    g.save()
    onDisc(g,ellipse)
    g.beginPath();g.arc(0,0,1,0,2*Math.PI);g.clip()
    g.globalAlpha=clip(.55+s.fill,.51,1)
    g.save()
    if(i===1)g.scale(-1,1)
    if(i===2)g.scale(1,-1)
    g.drawImage(water,-1,-1,2,2)
    g.restore()
    if(!pond.still){
      const maps=this.maps??=[]
      if(maps[i]?.detail!==pond.detail)maps[i]=new StillWater(pond.detail)
      maps[i].draw(g,pond,ellipse[5],sun)
    }
    g.restore()
  }
  drops(view,r,s,a,spray){
    const g=this.g
    if(spray.count){
      const [cx,cy,rx,ry,shear]=disc(view,.962,.992)
      g.save()
      for(let k=0;k<4*spray.count;k+=4){
        const point=vec(a.spray[k],a.spray[k+1],a.spray[k+2])
        const [x1,y1]=view.point(point)
        const z=(y1-cy)/ry,x=(x1-cx-shear*z)/rx
        if(point.y<.992&&x*x+z*z>1)continue
        const radius=a.spray[k+3]*view.focal/view.depth(point)
        const d=Math.min(1.8*radius,Math.max(1.45,1.16*radius))
        g.fillStyle='#1b272bcb';g.beginPath();g.arc(x1,y1,d,0,Math.PI*2);g.fill()
        g.fillStyle='#d0e3e1c4';g.beginPath();g.arc(x1,y1+d*.45,d*.41,0,Math.PI*2);g.fill()
        g.fillStyle='#fffee8';g.beginPath();g.arc(x1-d*.21,y1-d*.33,d*.55,0,Math.PI*2);g.fill()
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
    if(a.tip[1]<.6){
      g.shadowColor='rgba(0,0,0,'+(1-a.tip[1]/.6)+')'
      g.shadowBlur=r*.06;g.shadowOffsetY=r*.048;g.shadowOffsetX=r*.034
    }
    g.drawImage(this.art['stick'+s.tool],-len*.103,-.133*r*u.geom.rod.size,len*1.2,r*.266*u.geom.rod.size)
    g.restore()
  }
}
class Terrace {
  constructor(){
    this.canvas=$('scene')
    this.fill=settings.amount;this.flow=0
    this.last=0;this.pressure=0;this.renderMs=0;this.quality=1;this.wind=0
    this.spare=0;this.raisedAt=-Infinity;this.retryAt=0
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
    const angle=settings.seat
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
    const rows=document.body.dataset.mode==='sessions'?document.querySelector('footer').offsetHeight+28:
      w<=760&&h>540?96:h<=540?25:34
    for(const u of units){
      const row=stack&&u.i?1:0
      const cols=stack?(row?n-1:1):n
      const slot=(u.i-row+.5)/cols
      // Reserve a strip of mat beyond the last instrument for the grip,
      // and leave ample room between bowls for outward backswings.
      const cx=w*(cols===1?slot:cols===3?.472+.922*(slot-.5):.468+.96*(slot-.5))
      let rr,cy
      if(single){
        const top=smoothstep(30,overhead,angle)
        // Reserve the whole silhouette down to the mallet or cushion.
        // The note has its own row on a phone, under the horizontal handle.
        const widthLimit=portrait?Math.min(.385,.5/restHalfWidth(narrowRest,seat,lens)):.202
        const below=portrait?1.91:1.316
        const bottom=Math.min(playBottom,h-rows-(w<=760?62:44))
        const fit=Math.max(h*.16,(bottom-h*(portrait?.477:.517))/below)
        const low=Math.min(w*widthLimit,(portrait?.18:.249)*h,fit)
        const high=Math.min(w*widthLimit,(portrait?.228:.288)*h,(bottom-upper-24)/(yMin+yMax+.7))
        rr=Math.max(16,mix(low,high,top))
        cy=mix(Math.min(h*(portrait?.516:.554),bottom-low*below),Math.min(h*.437,bottom-high*yMax),top)
      }else{
        rr=Math.max(28,Math.min(rowH/(yMin+yMax+.83),w/cols*(cols===2?.335:.355)))*(1-u.i*.064)
        cy=upper+(row+.5)*rowH-(yMax-yMin)*rr*.5-12
        if(!stack){
          const top=smoothstep(30,overhead,angle)
          const limit=n===3?w*.102:w*.154
          rr=mix(Math.min(rr,limit*(1-u.i*.046),Math.max(28,(playBottom-h*.498-28)/1.38)),rr,top)
          cy=mix(Math.min(h*.554,playBottom-rr*1.37-36),cy,top)
        }
      }
      if(!camera){
        const film=sceneLens(w,h,rr)
        camera=headCamera(w,h,w/2,cy,rr,seat,tilt,yaw,settings.zoom,film)
        this.state.camera=camera
      }
      const {x,y,r}=u.geom=camera.bowl(camera.seatAt(cx,cy,rr))
      u.btn.hidden=x+1.4*r<0||x-1.4*r>w||y+1.6*r<0||y-1.4*r>h
      const round=v=>Math.round(v*100)*.01+'px'
      if(u.i===0){
        const opening=y-r*yMin-(stack?22:h<540?23:w<601?18:27)
        document.body.style.setProperty('--invite',round(Math.max(h<540?62:89,opening)))
      }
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
      const {uniforms:{eye,forward,down,camera:[,y,focal]}}=camera
      const radius=focal/camera.lens
      plane.setProperty('--origin',y-parseFloat(plane.top)+'px')
      plane.setProperty('--r',radius+'px')
      // Project the boards on the same plane as the mat. Bound the backing
      // layer on large screens before applying the perspective transform.
      const scale=Math.max(1,radius/96)
      plane.setProperty('--scale',scale)
      plane.setProperty('--tile',5.26*radius/scale+'px')
      const depth=-eye[1]*forward[1]-eye[2]*forward[2]
      const shift=-eye[1]*down[1]-eye[2]*down[2]
      const matrix=[1,0,0,0, 0,down[2],0,forward[2]/focal, 0,0,1,0,
        0,shift*radius,0,depth/camera.lens]
      plane.setProperty('--surface','translate(-50%,-50%) matrix3d('+matrix.join(',')+')')
      const center=[],span=[]
      rugBounds(units,portrait,center,span)
      plane.setProperty('--warp',2*radius*Math.max(...span)+'px')
      plane.setProperty('--weft',2*radius*Math.min(...span)+'px')
      plane.setProperty('--cloth','translate('+center.map(x=>x*radius+'px').join(',')+')'+
        (span[0]<span[1]?' rotate(90deg)':''))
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
    if(!moved&&dt<29&&this.still&&
      !units.some(u=>u.pose.needsFrame) &&
      (this.running||units.some(u=>u.stirring(t)||u.pose.grip))){wake();return}
    // Restore full detail after a gesture. Deliberately spaced quiet
    // frames are not evidence of GPU pressure.
    const playing=moved||this.running||units.some(u=>u.pose.needsFrame||u.stirring(t))
    const turning=this.turning
    let reframe=moved||this.state.cinematic||turning
    if(this.wasPlaying&&!playing&&!this.still){
      // The next gesture gets its own timing window, even if the last
      // one stopped just short of a resolution change.
      if(this.quality<1)reframe=true
      this.quality=1;this.pressure=0;this.fastAt=null
      this.spare=0;this.raisedAt=-Infinity;this.retryAt=0
    }else if(this.wasPlaying&&playing&&dt>0&&t-this.last<500&&!this.still&&!turning){
      // Hysteresis avoids resizing the buffer on an occasional long frame.
      if(dt<29)this.fastAt=t
      const slow=overloaded(dt,this.renderMs)
      const missed=dt>20.5&&this.fastAt!=null&&t-this.fastAt<230
      // A single long frame among several near misses cannot take
      // resolution below .76. Require sustained overload at that size.
      const floor=slow&&this.quality<=.76 ? .6 : .76
      this.pressure=clip(this.pressure+((slow||missed)&&this.quality>floor?1:-.38),0,16)
      if(this.pressure>=16){
        this.quality=Math.max(floor,this.quality*(units.length===3?.79:.84))
        this.pressure=this.spare=0
        if(t-this.raisedAt<3000)this.retryAt=t+10000
        reframe=true
      }else if(this.quality<1&&t>=this.retryAt){
        // Leave WebGL on the display clock. Otherwise a temporary drop
        // in frame rate makes recovery impossible during a long song.
        this.spare=Math.max(0,this.spare+(dt<20.5?dt:-4*dt))
        if(this.spare>=2600){
          this.quality=this.quality<.76 ? .76 : 1
          this.spare=0;this.raisedAt=t
          reframe=true
        }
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
    // The labels share the level already sampled for the bronze and water.
    for(const u of units)u.resonate?.(this.frame.sets[u.i].all.energy)
    const began=performance.now()
    this.backend.render(scene,units,t,s,this.w,this.h)
    this.renderMs=mix(this.renderMs,performance.now()-began,.2)
    if(this.running||moved)wake()
  }
}
