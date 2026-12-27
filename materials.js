// GLSL ES 3.0. Object space is measured in bowl radii. The lighting rig is
// fixed to the terrace, while the observer, the striker and the surface move.
const shaders = (() => {
// Numbers that water.js and the shaders share are written into the source.
const num=v=>/[.e]/.test(v=String(+v.toFixed(6)))?v:v+'.'
const nums=list=>`vec${list.length}(${list.map(num).join()})`
// Exponential capillary profile in bowl radii. The cross section follows
// (r + run * exp(-d/l), h + rise * exp(-d/l)) towards the inner wall.
const capillary=`
uniform vec2 meniscus;
const float capLength=${num(Math.sqrt(tension/earth)/basin)};
float cling(float d){return exp(-max(d,0.)/capLength);}
`
// The slow surface of the water, see Pond in water.js: height, slopes along x and
// z, curvature. A place p is measured from the middle in bowl radii.
const swell=`
uniform sampler2D pond;
vec4 pondAt(vec2 p){
  vec2 size=vec2(textureSize(pond,0));
  float r=min(1.,length(p)/wetRadius);
  float u=(r>0.?atan(p.y,p.x):0.)/6.2831853+.5/size.x,row=r*(size.y-1.);
#ifdef SURFACE
  // On the coarser ensemble chart use the radial derivatives already stored
  // at both ends of the interval for cubic Hermite interpolation of height.
  if(size.y<${num(charts[0].rows)}){
    float t=fract(row),v=(floor(row)+.5)/size.y;
    vec4 a=textureLod(pond,vec2(u,v),0.),b=textureLod(pond,vec2(u,v+1./size.y),0.);
    vec4 value=mix(a,b,t);
    vec2 dr=p/max(.000001,r)/(size.y-1.);
    value.x=mix(a.x,b.x,t*t*(3.-2.*t))+t*(1.-t)*dot(dr,(1.-t)*a.yz-t*b.yz);
    return value;
  }
#endif
  return textureLod(pond,vec2(u,(row+.5)/size.y),0.);
}
`
// For each moment keep the slope and two quadratures of the same Hessian.
// Spatial phases are relative to the round wall, never to a screen axis.
const ripples=`
uniform sampler2D fans;
uniform float resting;
uniform vec4 lace[${orders.length}];
uniform vec4 rings[${beadCount}];
uniform float impacts,radiating,sounding;
struct Ripples{
  vec4 x,z,xx,zz,xz,qxx,qzz,qxz;
  float rough,power;
  vec2 impactSlope;
  vec3 impactHessian;
};
void wave(vec2 e,float k,float size,float turn,vec4 foot,vec4 pace,vec4 shift,inout Ripples w){
  vec2 step=k*vec2(dot(e,foot.xy),dot(e,foot.zw));
  float seen=exp(-.18*dot(step,step));
  float c=cos(turn),s=sin(turn);
  vec4 slope=-size*seen*(s*pace+c*shift),bend=-k*size*seen*(c*pace-s*shift);
  vec4 other=-k*slope;
  w.x+=e.x*slope;w.z+=e.y*slope;
  w.xx+=e.x*e.x*bend;w.zz+=e.y*e.y*bend;w.xz+=e.x*e.y*bend;
  w.qxx+=e.x*e.x*other;w.qzz+=e.y*e.y*other;w.qxz+=e.x*e.y*other;
  w.rough+=.25*size*size*(1.-seen*seen);
  w.power+=sq(k*size*seen);
}
// Follow each oblique ray to the point where it left the wall. A
// chord is longer than the radial path. Read its retarded envelope
// at that distance, on either side of the local bearing. The same
// geometry gives the WKB action ∫ sqrt(k²-m²/r²) dr for the carrier.
vec2 crossing(float wall,float kr,float m,vec2 uv,vec2 law,out float run){
  float angle=acos(min(1.,m/wall))-acos(min(1.,m/kr));
  float path=sqrt(max(0.,wall*wall-m*m))-sqrt(max(0.,kr*kr-m*m));
  run=m*angle-path;
  float extra=max(0.,path+kr-wall)/wall;
  uv.y-=extra*${num((fanChart.rows-1)/(2*fanChart.rows*orders.length))};
  vec2 bearing=vec2(angle*law.x,0.);
  return law.y*vec2(textureLod(fans,uv+bearing,0.).r,textureLod(fans,uv-bearing,0.).r);
}
void train(vec4 spec,bool crossingRays,float a,float r,vec2 radial,vec4 foot,vec2 uv,vec2 law,vec4 pace,inout Ripples w){
  float size=crossingRays?law.y*textureLod(fans,uv,0.).r:0.;
  float incoming=textureLod(fans,uv+vec2(0.,.5),0.).r;
  if(!crossingRays&&max(size,incoming)<.00025)return;
  float k=spec.x,depth=(1.-r)*wetRadius;
  // Incoming arcs only meet in a small focal zone. There the incident
  // fronts from opposite sectors pass through one another. Two different
  // wavelengths, not a triad of equally spaced plane waves in a disc.
  float outer=smoothstep(.045,.30,r);
  vec4 co=vec4(1.,0.,-1.,0.),si=vec4(0.,1.,0.,-1.);
  vec4 zero=vec4(0.);
  if(outer<1.){
    vec2 u=vec2(cos(spec.w),sin(spec.w)),v=vec2(-u.y,u.x);
    vec2 f=.7071*sqrt(1.-outer*outer)*vec2(incoming,size);
    vec2 pos=wetRadius*r*radial;
    wave( u,spec.y,f.x,dot(u,pos)*spec.y,foot,co,si,w);
    wave(-v,spec.y,f.x,-dot(v,pos)*spec.y+1.57,foot,co,si,w);
    vec2 diag=.707107*(u+v);
    wave(diag,k,f.y,dot(diag,pos)*k,foot,pace,zero,w);
    wave(.707107*(u-v),k,f.y,.707107*dot(u-v,pos)*k+1.2,foot,pace,zero,w);
  }
  if(outer<=0.)return;
  if(incoming>.00025){
    wave(-radial,spec.y,incoming*outer,spec.y*depth,foot,co,si,w);
  }
  if(!crossingRays)return;
  float wall=k*wetRadius,kr=wall*r,m=spec.z;
  float across=m/max(.001,kr),inward=sqrt(max(0.,1.-across*across));
  float crossShare=smoothstep(m,m+5.,kr);
  // The two incident directions and their reflected partners stand together.
  // m is integral, so there is no seam. The radial family continues inside.
  wave(-radial,k,.83*outer*size*sqrt(1.-.74*crossShare*crossShare),k*depth,foot,pace,zero,w);
  if(crossShare>0.){
    vec2 tangent=vec2(-radial.y,radial.x)*across;
    float run,arc=m*(a-spec.w);
    vec2 weight=.76*crossShare*crossing(wall,kr,m,uv,law,run);
    wave(inward*radial+tangent,k,weight.x,run+arc,foot,pace,zero,w);
    wave(inward*radial-tangent,k,weight.y,run-arc+.78,foot,pace,zero,w);
    // More nearly tangential crests exist only next to the vibrating
    // boundary. Their turning circle is outside that of the first pair.
    if(kr>2.*m){
      across*=2.;
      inward=sqrt(max(0.,1.-across*across));
      weight=.78*smoothstep(2.*m,2.*m+2.4,kr)*crossing(wall,kr,2.*m,uv,law,run);
      wave(inward*radial+2.*tangent,k,weight.x,run+2.*arc+.52,foot,pace,zero,w);
      wave(inward*radial-2.*tangent,k,weight.y,run-2.*arc,foot,pace,zero,w);
    }
  }
}
Ripples ripplesAt(vec2 p,vec4 foot){
  vec4 z=vec4(0.);
  Ripples w=Ripples(z,z,z,z,z,z,z,z,0.,0.,vec2(0.),vec3(0.));
  if(resting>.5)return w;
  float rho=length(p),r=min(1.,rho/wetRadius),a=rho>0.?atan(p.y,p.x):0.;
  vec2 radial=p/max(.00001,rho);
  vec2 uv;
  int activeOrders=int(radiating)|int(sounding);
${orders.map((n,j)=>`  if((activeOrders&${1<<j})!=0){
    uv=vec2(${num(n/Math.PI)}*a+${num(.5/fanChart.sector)},(${num(j*fanChart.rows+.5)}+r*${num(fanChart.rows-1)})/${num(2*fanChart.rows*orders.length)});
    train(lace[${j}],(int(radiating)&${1<<j})!=0,a,r,radial,foot,uv,${nums([n/Math.PI,steepness[j]])},${nums(moments()[j])},w);
  }`).join('\n')}
  // A landing is a single dispersing pulse, shared by all four
  // exposures. The radial section (u²-1) exp(-u²/2) has zero integral.
  // Differentiate it twice, including the azimuthal curvature g'/r.
  for(int i=0;i<${beadCount};i++){
    if(float(i)>=impacts)break;
    vec4 hit=rings[i];
    vec2 rel=p-hit.xy;
    float dist=sqrt(dot(rel,rel)+.000049);
    float width=${num(1/(beadK*basin))}+.027*hit.z;
    if(abs(dist-hit.z)>5.*width)continue;
    vec2 dir=rel/dist;
    float pixel=sq(dot(dir,foot.xy))+sq(dot(dir,foot.zw));
    float spread=sqrt(width*width+pixel/9.);
    float u=(dist-hit.z)/spread,b=u*u;
    float size=.78*hit.w*sq(width/spread)*exp(-.5*b-2.9*hit.z)*
      inversesqrt(1.+6.*hit.z)*(1.-smoothstep(.35,.47,hit.z));
    float slope=size*u*(3.-b),bend=size*(3.+b*(b-6.))/spread;
    w.impactSlope+=slope*dir;
    w.impactHessian+=(bend-slope/dist)*vec3(dir.x*dir.x,dir.y*dir.y,dir.x*dir.y)+vec3(slope/dist,slope/dist,0.);
  }
  return w;
}
// Average a local family of lenses over one common wavelength. Every
// offset sees the same denominator, including mixed waves and thin films.
const vec2 turns[8]=vec2[8](${offsets.map(nums).join()});
float lens(Ripples w,vec3 slow,float focus){
  // A sharp transient crosses several millimetres in one exposure.
  // Limit only its contribution to focus, keeping its signed curvature
  // and both principal directions. A point caustic would form white hoops.
  vec3 pulse=focus*w.impactHessian;
  slow+=pulse*inversesqrt(1.+7.5*(dot(pulse,pulse)+pulse.z*pulse.z));
  float swell=(1.+slow.x)*(1.+slow.y)-slow.z*slow.z;
  float base=inversesqrt(swell*swell+${num(sharp*sharp)});
  if(w.power==0.)return base;
  float sum=0.,here=0.;
  for(int i=0;i<8;i++){
    vec2 t=turns[i]*focus;
    vec4 x=t.x*w.xx+t.y*w.qxx,z=t.x*w.zz+t.y*w.qzz,y=slow.z+t.x*w.xz+t.y*w.qxz;
    vec4 det=(1.+slow.x+x)*(1.+slow.y+z)-y*y;
    vec4 speed=x+z;
    float flux=dot(vec4(.25),inversesqrt(det*det+${num(sharp*sharp)}+${num(sweep*sweep)}*speed*speed));
    if(i==0)here=flux;
    sum+=flux;
  }
  return 8.*here/sum*base;
}
`
const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
uniform mat4 view, model;
uniform vec4 optics;
#ifdef PARTICLES
uniform float time, jet, beadPixel;
uniform vec4 spray[${swarm}];
uniform vec3 fling[${swarm}];
#endif
#ifdef SURFACE
uniform float wetRadius;
${swell}
${capillary}
#endif
#ifdef LEAVES
layout(location=3) in vec3 joint;
layout(location=4) in vec3 opening;
out vec3 windowLight;
flat out float foliage;
vec3 bend(vec3 p,vec3 axis,float theta){
  float c=cos(theta);
  return p*c+cross(axis,p)*sin(theta)+axis*dot(axis,p)*(1.-c);
}
#endif
#if defined(LEAVES) || defined(FLIGHT) || defined(PENNANT)
uniform float wind,air;
#endif
out vec3 P,N,L;
out vec2 UV;
void main(){
  L=position;
  P=(model*vec4(position,1.)).xyz;
  N=mat3(model)*normal;
#ifdef PENNANT
  // The much smaller flags across the hillside have a pinned upper
  // edge. Angular motion about the line preserves each hanging length.
  float hem=normal.y,seed=normal.z;
  float edge=2.*fract(5.*uv.x)-1.;
  float gust=wind-.147*seed;
  float swing=.068+air*(.164+.081*sin(1.23*gust-.48*hem)+.029*sin(2.39*gust+.81*seed));
  swing+=.036*sin(3.28*gust-5.4*hem)+.029*edge*sin(4.83*gust-3.1*hem+seed);
  swing+=.024*hem*hem*sin(8.59*gust-5.*hem+seed*.4+3.*edge);
  swing=min(swing,.27)+.105*tanh(max(0.,swing-.27)/.105);
  vec3 away=normalize(vec3(L.x,0.,L.z));
  vec3 across=vec3(-away.z,0.,away.x);
  vec3 slope=vec3(0.,-cos(swing),0.)+normalize(away-(.24+.24*sin(1.53*gust))*across)*sin(swing);
  P+=normal.x*hem*normalize(slope);
  N=cross(across,slope);
#endif
#ifdef FLIGHT
  float t=wind*.152-uv.y*.192-.91;
  vec3 hub=vec3(1.+uv.y*23.,72.+13.*sin(2.*t+uv.y),-548.-uv.y*76.);
  vec3 path=vec3(276.*sin(t),0.,152.*cos(t));
  vec3 ahead=normalize(vec3(276.*cos(t),26.*cos(2.*t+uv.y),-152.*sin(t)));
  float bank=.28+.32*cos(2.*t)+.074*sin(1.29*wind+uv.y);
  vec3 side=normalize(cross(ahead,vec3(0.,1.,0.)));
  side=side*cos(bank)+cross(side,ahead)*sin(bank);
  vec3 vertical=cross(side,ahead);
  float beat=smoothstep(.55,.92,sin(.92*wind-uv.y))*sin(wind*16.8+uv.y*2.3);
  float sweep=abs(L.x);
  float flex=beat*(.42*sweep+.26*max(0.,sweep-.61));
  vec3 wing=vec3(L.x*(1.-.12*beat*beat),L.y+flex,L.z+.1*abs(flex));
  P=hub+path+4.1*(wing.x*side+wing.y*vertical-wing.z*ahead);
#endif
#ifdef LEAVES
  // Every ring of bark bends about its centre. A sprig inherits the
  // displacement at its stem and pivots there instead of stretching.
  float flex=max(0.,length(normal)-1.);
  float wave=.42*wind-.106*joint.x+.07*joint.z-.19*flex;
  float pulse=sin(1.71*wave)+.42*sin(2.84*wave-.14*joint.y);
  float pressure=.45*(air*(.76+.53*pulse)+.137*pulse);
  vec3 shift=vec3(.175,.032,-.253)*flex*pressure;
  shift.y+=.019*flex*sin(wave*2.14+.29*joint.z);
  vec3 point=L;
  windowLight=opening;
  foliage=step(0.,uv.y)+step(1.5,uv.y);
  if(foliage>.5){
    float tip=foliage>1.5?uv.y-2.:1.-uv.y;
    float curl=wave-.19*tip;
    float phase=dot(joint,vec3(1.32,2.455,.624));
    float tremor=sin(6.2*curl+phase)+.41*sin(9.48*curl+.6*phase);
    float angle=.114*pressure+(.005+.025*air)*tremor;
    if(foliage>1.5)angle+=tip*(.014+.037*air)*sin(12.*curl+phase);
    vec3 axis=normalize(vec3(.824,.38*sin(phase),.568));
    point=joint+bend(L-joint,axis,angle);
    N=mat3(model)*bend(normal,axis,angle);
  }
  P=(model*vec4(point+shift,1.)).xyz;
#endif
#ifdef SURFACE
  P.y+=pondAt(P.xz).x;
  float lift=cling(wetRadius-length(P.xz));
  P.y+=meniscus.x*lift;
  P.xz+=meniscus.y*lift*L.xz/max(.001,length(L.xz));
#endif
#ifdef PARTICLES
  if(jet>.5){
    float x=position.y;
    float fall=x+time*2.2;
    P.x-=(.12+.063*x)*x+.0035*sin(26.*fall);
    P.z+=.003*cos(13.*fall);
    P.xz+=position.xz*.084*sin(29.*fall);
  }else{
    vec4 drop=spray[gl_InstanceID];
    // Preserve a narrow glint even on the smaller bowls. A short
    // exposure keeps the bead round at the apex of the flight.
    float radius=max(1.10*drop.w,min(1.45*beadPixel,1.8*drop.w));
    vec3 along=fling[gl_InstanceID];
    P=drop.xyz+radius*position+.5*along*dot(position,normalize(along+1e-5));
  }
#endif
  UV=uv;
  gl_Position=view*vec4(P,1.);
  if(optics.x>0.){
    vec3 q=gl_Position.xyz;
    float depth=q.z;
    gl_Position=vec4(optics.xy*q.xy+optics.zw*depth,depth-.24,depth);
  }
}`
const shared=`#version 300 es
precision highp float;
in vec3 P,N,L;
in vec2 UV;
out vec4 frag;
uniform sampler2D hammer,wood,sky,craft,cedar;
uniform vec3 light,sunDir;
uniform float twilight,valley,wind,air,pixelCone;
uniform vec3 eye,handle,tip,tint;
uniform float day,studioLight,time,energy,water,wetRadius,flow,quality,place;
// The swing along the rim, 1+b·cos 4θ+c·sin 4θ, and the pad on it.
uniform vec3 sway;
uniform float contact;
const float PI=3.14159265;
const vec3 honey=vec3(1.,.72,.45);
const vec3 pearl=vec3(.66,.8,1.);
float sat(float x){return clamp(x,0.,1.);}
float sq(float x){return x*x;}
float lobe(vec3 v,vec3 l,float e){return pow(max(dot(v,normalize(l)),.0),e);}
float line(float x,float w){return 1.-smoothstep(w*.37,w+fwidth(x)*.55,abs(x));}
float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
float grain(){return hash(gl_FragCoord.xy)-.5;}
float segment(vec3 p,vec3 a,vec3 b){
  vec3 ab=b-a;
  return length(p-a-ab*sat(dot(p-a,ab)/max(dot(ab,ab),.00001)));
}
float luminance(vec3 c){return dot(c,vec3(.24,.68,.08));}
vec3 pigment(vec4 s){return s.rgb/max(s.a,.004);}
// The hours flow into each other. A clear night can have both moonlight
// and starlight, each with its own weight.
float atDusk(){return smoothstep(.5,1.,twilight);}
float atSunset(){return smoothstep(0.,.5,twilight)-atDusk();}
// Stars and the cold light on the snow begin after sunset. The deep night,
// with the moon behind the lake, comes only after dusk.
float starlight(){return 1.-smoothstep(.23,.46,day);}
float moonlit(){return (1.-smoothstep(0.,.23,day))*(1.-studioLight);}
// Cloth and wood next to the bowl lose the lamp together with it.
// A broad cool opening above the boards and a smaller, warmer source
// on the skyline. All nearby materials share these two colours.
vec3 skylight(){
  vec3 open=mix(vec3(.59,.72,.95),vec3(.86,.94,1.),day);
  return mix(open+atDusk()*vec3(.14,.03,.04),vec3(.86,.65,.49),studioLight);
}
vec3 sunlightOnRim(){
  float gold=1.-smoothstep(.13,.31,abs(day-.57));
  vec3 source=light*mix(vec3(1.,.97,.89),vec3(1.17,.81,.58),gold);
  return mix(source,vec3(1.26,.827,.463),studioLight);
}
// Fade the cut of the lathe into satin when one groove is smaller than a pixel.
float turning(float x){
  return sin(x)*exp(-.16*sq(fwidth(x)));
}
vec3 skyLight(vec2 uv,float bias){
  vec3 c=textureLod(sky,uv,bias).rgb,grey=vec3(luminance(c));
  float late=atDusk(),low=atSunset(),high=(1.-late-low)*smoothstep(.3,.69,day);
  float haze=exp(-sq((uv.y-.39)*4.));
  vec3 violet=c*vec3(1.15,1.07,1.05)+vec3(.14,.05,.082)*(.38+1.25*haze);
  violet+=vec3(.19,.079,.018)*haze*smoothstep(.35,.73,violet.b);
  // Soft peach highlights over cool shadows. Preserve the lightness of
  // the mist instead of driving just the red channel into clipping.
  vec3 peach=mix(grey,c,.69)*vec3(.966,.912,.913)+vec3(.016,.011,.028);
  vec3 clear=mix(grey,c,mix(.82,.75,valley));
  return c+late*(violet-c)+low*(peach-c)+high*(clear-c);
}
float knotPattern(vec2 p){
  // Endless knot (Srivatsa) on a 45° lattice with crisp 90° bends and over/under weave.
  vec2 q=vec2(p.x+p.y,p.y-p.x)*(.70710678/.092);
  vec2 a=abs(q);
  float w=.21,bw=.052;
  float ix=clamp(floor(q.x+2.),0.,3.),iy=clamp(floor(q.y+2.),0.,3.);
  float cx=ix-1.5,cy=iy-1.5;
  float dx=abs(q.x-cx),dy=abs(q.y-cy);
  float vyMax=abs(cx)<1.?2.15:1.5,hxMax=abs(cy)<1.?2.15:1.5;
  float dV=min(max(dx,max(0.,a.y-vyMax)),max(abs(a.x-2.15),max(0.,a.y-.5)));
  float dH=min(max(max(0.,a.x-hxMax),dy),max(max(0.,a.x-.5),abs(a.y-2.15)));
  bool inGrid=a.x<1.75&&a.y<1.75,corner=a.x>1.22&&a.y>1.22;
  float end=line(abs(min(dH,dV)-w),bw);
  float eH=line(abs(dH-w),bw),eV=line(abs(dV-w),bw);
  if(corner||!inGrid)return end;
  float maskH=smoothstep(w+.02,w+.065,dH),maskV=smoothstep(w+.02,w+.065,dV);
  return mod(ix+iy,2.)<.5?max(eH,eV*maskH):max(eV,eH*maskV);
}
float moonPattern(vec2 p){
  // Crescent moon with a four-pointed star and tiny companion stars.
  float dOut=length(p-vec2(.006,.004))-.235;
  float dIn=.194-length(p-vec2(.080,-.042));
  float dMoon=max(dOut,dIn);
  float crescent=line(dMoon,.0045);
  crescent=max(crescent,(1.-smoothstep(-.004,.003,dMoon))*line(dMoon+.018,.0023));
  vec2 s=p-vec2(.088,-.044);
  float dStar=max(.104-length(abs(s)-.104),max(abs(s.x),abs(s.y))-.104);
  float star=line(dStar,.0042);
  float dots=max(line(length(p-vec2(-.024,-.096))-.007,.004),
    max(line(length(p-vec2(.166,-.112))-.007,.004),
        line(length(p-vec2(.172,.048))-.007,.004)));
  return max(crescent,max(star,dots));
}
float engraving(vec2 p){
  float r=length(p);
  float ring=max(line(r-.326,.004),line(r-.336,.002));
  if(place>.5&&place<1.5)return max(knotPattern(p)*(1.-smoothstep(.298,.318,r)),ring);
  if(place>=1.5)return max(moonPattern(p)*(1.-smoothstep(.298,.318,r)),ring);
  float t=atan(p.y,p.x);
  float a=mod(t+PI/8.,PI/4.)-PI/8.;
  vec2 q=vec2(cos(a),abs(sin(a)))*r;
  float petals=line(length((q-vec2(.15,-.139)))-.18,.004);
  petals*=smoothstep(.011,.035,r)*(1.-smoothstep(.28,.299,r));
  return max(petals,max(line(r-.029,.004),ring));
}
vec3 finish(vec3 col){
  return min(col,vec3(.91))+.09*(1.-exp(-max(col-.91,vec3(0.))*9.));
}
// Mirrored tiles leave a small inset to keep the two materials separate
// in the lower-resolution levels of the texture atlas.
vec3 materialTile(vec2 uv,float halfIndex){
  vec2 q=abs(fract(uv*.5)*2.-1.);
  vec2 st=vec2(halfIndex*.5+.012,.016)+q*vec2(.476,.968);
  // The tiles repeat after 2. A bearing that jumps from 180° to -180° is no seam.
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  dx-=2.*round(dx*.5);dy-=2.*round(dy*.5);
  return textureGrad(craft,st,dx*vec2(.476,.968),dy*vec2(.476,.968)).rgb;
}
`
const reflection=`
// Coverage of a thin lathe cut within one pixel. At grazing angles the
// three cuts merge into one faint band, also in the water's reflection.
float cut(float d,float radius){
  float w=max(.0001,fwidth(d));
  return clamp(.5+(radius-abs(d))/w,0.,min(1.,2.*radius/w));
}
float incisions(float h){
  return cut(h-.865,.0026)+cut(h-.884,.004)+cut(h-.902,.0026);
}
// The reflection of a finite rod changes length as it lifts away. Find
// the nearest point on its projection normal to the reflected ray.
float rodImage(vec3 p,vec3 ray){
  vec3 a=tip-p,b=handle-tip;
  vec3 across=b-ray*dot(ray,b);
  float t=sat(-dot(a,across)/max(dot(across,across),.00001));
  vec3 to=a+t*b;
  float depth=dot(to,ray),r=length(b)/1.407*mix(.111,.078,smoothstep(.35,.43,t));
  float blur=.014+.052*max(0.,depth);
  return smoothstep(0.,.09,depth)*(1.-smoothstep(r-blur,r+blur,length(to-ray*depth)));
}
`
const metal=shared+reflection+`
void main(){
  vec3 v=normalize(eye-P),n=normalize(N);
  float inside=step(.49,UV.y);
  float z=P.y, r=length(P.xz), rim=smoothstep(.967,.998,z);
  vec3 horiz=normalize(vec3(P.z,.0001,-P.x));
  vec3 slope=cross(n,horiz);
  // On the shoulder the blows follow the circumference. Across the foot
  // they keep their size instead of closing to a point on the lathe axis.
  float shoulder=smoothstep(.38,.71,r);
  float rise=z+.54*r;
  vec2 belt=vec2(UV.x*3.+place*.231,rise*.72);
  vec4 pit=mix(texture(hammer,P.xz*.55),texture(hammer,belt),shoulder);
  vec4 marks=texture(hammer,belt*2.+.17);
  vec3 detail=texture(hammer,belt*5.).rgb;
  vec3 alloy=mix(materialTile(P.xz*.64,0.),materialTile(vec2(4.*UV.x+place*.26,1.02*z+.45*r),0.),shoulder);
  float stain=texture(hammer,P.xz*.21+z*.17).b;
  float dapples=dot(alloy,vec3(.4,.5,.1))-.5;
  // Traces of the graver: dark cuts and the burnished burr next to each.
  float h=z+.00068*(pit.a-.4);
  float stripe=incisions(h)+cut(h-.408,.0024);
  float burr=cut(h-.89,.0022)+cut(h-.908,.0018);
  float grooves=.44*turning(345.*(z+r*.25))+.37*turning(614.*z);
  float etch=engraving(P.xz)*(1.-smoothstep(.33,.41,r))*inside;
  float polished=smoothstep(.85,.97,z);
  float surf=mix(.174,.063,polished)*(1.-.68*rim)*mix(.47,1.,shoulder);
  vec2 wear=(pit.xy-.5)+.52*(marks.xy-.5)+.21*(detail.xy-.5);
  n=normalize(n+surf*(horiz*wear.x+slope*wear.y)+slope*(.012*grooves+.033*stripe));
  vec3 refl=reflect(-v,n);
  float fres=pow(1.-sat(dot(n,v)),3.);
  float patina=.81+.29*(pit.b-.5)+.13*(marks.b-.5)+.28*(stain-.46)+.89*dapples+.032*grooves;
  patina+=.11*(.37-pit.a)+.05*polished;
  float oxide=(1.-smoothstep(.44,.75,patina))*(1.-polished);
  float ao=mix(.36+.64*smoothstep(.19,.61,z),.52+.48*smoothstep(.28,.98,z),inside);
  vec3 bronze=tint*mix(vec3(.85,.61,.46),vec3(1.,.92,.85),sat(patina+.25*rim));
  bronze=mix(bronze,vec3(.45,.52,.45),.67*oxide);

  // A wide open side of the veranda reflected across the hammer facets.
  // Occlusion by the lip darkens the inside. The underside picks up the
  // madder of the carpet and the pool of light on the boards.
  float moon=moonlit(),lit=1.-moon;
  vec3 key=normalize(vec3(-.87,.92,.48));
  vec3 accent=normalize(mix(sunDir,vec3(.84,.52,-.48),studioLight));
  vec3 skyFill=skylight(),sunColor=sunlightOnRim();
  float sun=sat(dot(accent,n)),fill=sat(dot(key,n));
  float flash=lobe(refl,key,5.)+.34*lobe(refl,vec3(-.74,.12,.55),7.);
  float rib=lobe(refl,vec3(.85,.45,.38),7.);
  float back=lobe(refl,vec3(.55,.85,-.75),5.);
  float gap=lobe(refl,vec3(-.72,.78,-.62),8.);
  float slit=exp(-sq((refl.y-.055)*8.));
  float lower=exp(-sq((refl.y+.55)*4.2));
  float facing=lobe(refl,vec3(-.49,-.67,.53),10.)+.36*lobe(refl,vec3(.69,-.55,.41),21.);
  float hot=lobe(refl,accent,76.);
  // A blurred sky only. At night the lamps in the village would otherwise
  // look like scratches on the wall.
  vec3 env=skyLight(clamp(vec2(.50+refl.x*.47,.56-refl.y*.78),.01,.99),3.25+2.*moon);
  vec3 reflectedSky=skyFill*(.13+.076*n.y+.21*fill+.056*day+.53*flash+.29*rib+.29*back+.43*gap+.20*slit);
  vec3 boards=mix(vec3(.65,.42,.33),vec3(.97,.73,.52),day);
  vec3 shade=bronze*(reflectedSky+boards*(.18*lower+.11*sat(-refl.y)));
  shade+=env*mix(vec3(.38,.33,.26),vec3(.49,.43,.38),inside)*(1.-studioLight)*(.6+.4*sat(1.+refl.y));
  shade+=bronze*sunColor*(.18*sun+.23*lobe(refl,accent,7.)+.26*inside*sat(-n.z)*z);
  // A reflection in the underside changes colour with the light grazing
  // the boards. Only broad blue skylight reaches it in moonlight.
  shade+=bronze*facing*mix(skyFill*.49,sunColor*(.49+.34*z),smoothstep(.04,.71,day)+studioLight);
  shade+=honey*(.09+.065*day)*sq(facing)*lit;
  float polish=mix(.75,1.,polished);
  vec3 c=shade*ao*patina;
  c+=sunColor*(hot*(.91+.40*rim)+.28*lobe(refl,accent,19.))*polish;
  c+=skyFill*(.14*fres+.36*lit*lobe(refl,key,31.)+.20*lobe(refl,vec3(-.2,.65,-1.),18.))*polish;
  // The burnished lip turns through the sky. Let its dark lengths show
  // between the two bright returns.
  float glancing=sat(.5+dot(n,accent));
  c=mix(c,c*vec3(.86,.80,.70),rim*day);
  c+=rim*(bronze*(.065+.15*fill+.14*flash)+sunColor*(.21*glancing+.32*lobe(refl,accent,9.)));
  c+=moon*mix(skyFill,bronze,.38)*(.44*fres*glancing*(1.-inside)+.13*rim);
  c*=mix(vec3(1.),light,.28)*mix(1.,.85,moon);
  c=c*(1.-stripe*.53-etch*.60)+burr*bronze*(.11+.14*flash);
  c*=mix(1.,.56+.24*day,inside*(1.-smoothstep(water-.01,water+.015,z)));
  // A fire-gilded border. Two arcs and a small punched seed on
  // a dark, lightly burnished ground. The repeat closes on the lathe.
  float course=UV.x*44.;
  float width=fwidth(course);
  float u=abs(fract(course)-.5);
  float y=h-.786;
  float leaf=abs(y)+.050*pow(2.*u,1.57);
  float jewel=length(vec2((u-.5)*.144,y));
  float punched=max(cut(leaf-.046,.0036),max(cut(leaf-.030,.0022),cut(jewel-.011,.003)));
  float raised=max(cut(abs(y)-.058,.004),cut(abs(y)-.068,.0023));
  float channel=1.-smoothstep(.058,.066,abs(y));
  float gold=max(raised,punched*(1.-smoothstep(.24,.54,width)));
  vec3 gilded=mix(honey,pearl,step(1.5,place))*(.28+.81*patina)*(.33+.62*flash+.54*fres+.39*facing+.47*fill);
  gilded*=mix(sunColor,skyFill,.36);
  float outside=1.-inside;
  c*=mix(vec3(1.),vec3(.692,.653,.587),outside*channel);
  c=mix(c,gilded,.88*outside*gold);
  // Cool reflections in the shadow below the chased band, warm at
  // the open left side. Broad gradients survive the hammered normals.
  float gate=exp(-sq((refl.x+.69)*4.2))*(.41+.59*sat(1.+refl.y));
  c+=sunColor*bronze*gate*outside*(.19+.24*day+.24*studioLight)*ao;
  c*=1.-outside*.23*smoothstep(.04,.69,P.x)*smoothstep(.0,.58,-refl.y);
  c+=skyFill*outside*exp(-sq((refl.x-.83)*4.7))*(.12+.17*moon+.1*energy)*z;
  float shadow=segment(P,tip,handle);
  c*=1.-.55*(1.-smoothstep(.089,.24,shadow));
  c*=1.-.39*rodImage(P,refl);
  c+=skyFill*fres*(.09+.06*moon);
  // The lip shimmers at the crests of the standing wave and under the pad.
  vec2 radial=P.xz/max(.0001,r);
  vec2 pair=vec2(sq(radial.x)-sq(radial.y),2.*radial.x*radial.y);
  float crest=dot(sway,vec3(.2,sq(pair.x)-sq(pair.y),2.*pair.x*pair.y));
  float pad=contact*exp(-14.*(1.-dot(radial,tip.xz/max(.0001,length(tip.xz)))));
  float bright=sat(.54*crest+.74*pad);
  c+=sqrt(energy)*bright*mix(skyFill,sunColor,glancing)*
    (.56*rim+.27*outside*gold+.18*gate*polished);
  c*=1.-.12*energy*max(0.,-crest)*polished;
  frag=vec4(finish(c)+.014*grain(),1.);
}`
// Unmix the pale backing between branches, not the whitewashed stone.
// This pass runs once per cutout. Filtering at draw time must never
// interpolate a sky colour into the branches of the next smaller mip.
const matte=shared+`
uniform sampler2D source,lamps;
uniform float stupa;
void main(){
  vec4 raw=textureLod(source,UV,0.);
  if(stupa>.5){
    vec2 zone=(UV*vec2(2172.,724.)-vec2(512.,320.))/vec2(768.,256.);
    if(all(lessThan(abs(zone-.5),vec2(.5)))){
      float cover=textureLod(lamps,zone,0.).b;
      vec2 foliage=UV-vec2(.0,.044);
      raw.rgb=mix(raw.rgb,textureLod(source,foliage,1.35).rgb*.76,cover);
    }
  }
  vec3 c=raw.rgb;
  float edge=min(c.b,min(c.r,c.g));
  float stone=smoothstep(.335,.365,UV.x)*(1.-smoothstep(.457,.49,UV.x))*smoothstep(.371,.438,UV.y);
  float hanging=smoothstep(.515,.55,UV.y)*(1.-smoothstep(.58,.636,UV.x));
  float crown=1.-stupa*max(stone,hanging);
  float pale=mix(.353,.145,stupa);
  float white=mix(.76,.46,stupa);
  float spill=crown*smoothstep(pale,white,edge);
  float opacity=smoothstep(.065,.96,raw.a)*(1.-spill);
  c=mix(c,vec3(.126,.168,.095),crown*smoothstep(pale,white,edge));
  frag=vec4(c*opacity,opacity);
}`
// The far side of the landscape is painted once for every light into two wide
// charts, see BowlGL.paintFar. `vista` holds the open sky with the range on
// both sides, its alpha tells where the sky is open. `forest` holds the wooded
// slopes. Mist, stars and the lake pass between the two on every frame.
const chart=`
uniform sampler2D weather;
vec3 groveLight(vec4 fine,vec4 clump,float gold){
  vec3 leaf=pigment(fine);
  float value=luminance(leaf),relief=clamp(value-luminance(pigment(clump)),-.12,.23);
  float rim=max(0.,fine.a-clump.a);
  float sprout=smoothstep(.12,.59,value+.54*relief);
  vec3 cool=mix(vec3(.137,.255,.38),vec3(.81,.982,1.03),day);
  vec3 c=(leaf+.33*relief)*cool+vec3(.009,.021,.044);
  c+=skylight()*(.038+.087*sprout+.12*rim)*(.27+.73*moonlit());
  c+=sunlightOnRim()*(.234*gold+.118*day)*(sprout+.51*rim)*vec3(1.,.82,.45);
  return c;
}
vec2 vistaUV(float az,float alt){
  // Most of the rows go to the range. The dome above it is smooth.
  return vec2(az/(2.*PI)+.5,alt<.56?(alt+.36)*.9565:.88+(alt-.56)*.1187);
}
vec2 forestUV(float az,float alt){
  // Include the open interval between the two banks. Packing it out
  // folds the foot of the valley onto the *opposite* bank below .25 rad.
  return vec2(.5+az/3.2,(alt+.24)/.8);
}
// Feather the upper and lateral margins separately. Lowering the upper
// margin with azimuth draws an arc through the moon's scattered light.
float skyMargin(vec2 uv,float angle){
  float high=smoothstep(0.,.184,uv.y);
  float wings=valley*smoothstep(.356,.462,angle)*(1.-smoothstep(.243,.372,uv.y));
  return high*(1.-wings);
}
// Bearing from the tip of the wooded promontory, and how far below the
// horizon its shore lies there. The near end of the shore is lower.
float inland(float az){
  return abs(az)-mix(az>0.?.484:.396,az>0.?.068:.166,valley);
}
float shore(float side){
  return .007+.113*smoothstep(.0,.53,side)+.26*smoothstep(.59,1.01,side);
}
// The little coves and gravel bars are fixed to the bearing. Lay them
// down once in the wooded slope and meet the same bank in its reflection.
vec2 shingle(float az,float side){
  vec2 point=textureLod(weather,vec2(.214*az,.217),0.).rg-.5;
  vec2 bar=textureLod(weather,vec2(.78*az,.72),0.).gb-.5;
  vec2 stone=textureLod(weather,vec2(2.83*az,.45),0.).rb-.5;
  float nearBank=smoothstep(.0,.23,side);
  float cut=dot(vec3(point.x,bar.x,stone.x),vec3(.016,.0046,.0021))*(.31+.69*nearBank);
  return vec2(cut,sat(.55+.91*point.y+.73*bar.y+.55*stone.y));
}
`
const far=shared+chart+`
uniform sampler2D ridge,spurs;
uniform float slopes,lod;
vec3 skyDome(vec3 d,float altitude){
  vec3 top=skyLight(vec2(.51,.036),6.);
  float low=exp(-max(.0,altitude+.027)*5.4);
  vec3 mist=mix(vec3(.18,.25,.36),vec3(.82,.887,.95),day);
  float gold=1.-smoothstep(.11,.33,abs(day-.576));
  float glow=gold*.85;
  if(valley>.5)glow*=1.-.62*smoothstep(-.47,.84,d.x);
  mist=mix(mist,vec3(.943,.743,.613),glow);
  float noon=smoothstep(.71,1.,day);
  float forward=pow(sat(dot(d,sunDir)),6.);
  vec3 dome=mix(top,top*vec3(.29,.51,.789),smoothstep(.12,1.32,altitude));
  dome=mix(dome,vec3(.036,.205,.448),.33*noon*smoothstep(.21,1.2,altitude));
  dome*=1.-.28*moonlit();
  dome=mix(dome,mist,low);
  dome+=vec3(.121,.144,.16)*noon*forward;
  dome+=vec3(.152,.061,.036)*gold*forward*(1.-low);
  // The last light on the horizon continues beyond the central vista.
  float blush=atDusk()*exp(-sq((altitude-.162)*6.7))*(.58+.42*sat(dot(d,sunDir)));
  dome+=vec3(.206,.068,.077)*blush;
  return dome;
}
// A second range with an irregular alpha silhouette closes the horizon.
vec4 mountains(float az,float altitude){
  vec3 d=vec3(sin(az)*cos(altitude),sin(altitude),-cos(az)*cos(altitude));
  float angle=abs(az),gold=1.-smoothstep(.10,.33,abs(day-.57));
  vec3 dome=skyDome(d,altitude);
  if(angle<=.469 || altitude>=.55)return vec4(dome,1.);
  // Use almost the entire breadth of the lateral photograph on each
  // side. Its summit heights still use the same angular coordinates.
  float s=(angle-.469)/2.72;
  vec2 coord=vec2(az>0.?s:1.-s,.634-altitude/.72);
  float detail=max(0.,lod-.63);
  coord=clamp(coord,.001,.999);
  vec4 range=textureLod(ridge,coord,detail);
  vec4 coarse=textureLod(ridge,coord,detail+2.56);
  if(angle>2.74&&az<0.){
    float seam=smoothstep(2.74,PI,angle);
    range=mix(range,textureLod(ridge,vec2(s,coord.y),detail),seam);
    coarse=mix(coarse,textureLod(ridge,vec2(s,coord.y),detail+2.56),seam);
  }
  vec3 rock=pigment(range);
  // Local contrast separates the lit faces of the rock from blue
  // gullies. All neighbours are read at the original angular scale.
  float value=luminance(rock),facet=value-luminance(pigment(coarse));
  float snow=smoothstep(.42,.81,value);
  // Retain snow ribs one or two source texels wide in the cylindrical
  // cache. Work in premultiplied colour to leave the skyline untouched.
  vec2 stepUV=1./vec2(textureSize(ridge,0));
  vec4 surround=textureLod(ridge,coord+stepUV,detail)+textureLod(ridge,coord-stepUV,detail)
    +textureLod(ridge,coord+vec2(stepUV.x,-stepUV.y),detail)
    +textureLod(ridge,coord+vec2(-stepUV.x,stepUV.y),detail);
  float ribs=(value-luminance(pigment(surround)))*(1.-smoothstep(2.77,PI,angle));
  rock+=clamp(.30*facet+.42*ribs,-.093,.109)*coarse.a;
  float lip=smoothstep(.075,.246,altitude)*smoothstep(.24,.786,value+facet*.55);
  vec3 tone=mix(vec3(.099,.207,.384),vec3(1.,1.052,1.087),day);
  vec3 hills=rock*tone;
  hills+=rock*gold*vec3(.67,.244,.095)*(.36+lip);
  hills+=vec3(.067,.043,.081)*gold;
  hills+=vec3(.136,.042,.014)*lip*gold;
  hills+=vec3(.029,.058,.086)*(.96-lip)*(.48+.43*day);
  if(valley>.5){
    hills*=mix(vec3(1.),vec3(.89,.89,.835),gold);
    hills=mix(hills,dome,.11);
  }
  // The same afterglow reaches the lateral snowfields. Retain
  // blue light on the shadowed side of the valley.
  float glow=smoothstep(.065,.22,altitude);
  hills+=starlight()*rock*vec3(.416,.417,.408)*(.35+.65*glow)*(.34+.66*snow);
  hills+=atDusk()*(vec3(.155,.052,.077)*(.56+glow*.43)+vec3(.212,.06,.008)*snow*glow);
  float cover=range.a*smoothstep(.469,.57,angle);
  // A saddle where the side ridge meets the valley. Cut only the
  // leading edge of the silhouette. The photograph and the horizon
  // keep their original angular coordinates on either side of it.
  if(valley>.5&&angle<.96){
    vec2 grain=textureLod(weather,vec2(az*.31,altitude*.72),.4).rg-.5;
    float edge=.428+.86*altitude+.027*smoothstep(.135,.165,altitude);
    float pass=smoothstep(edge-.0025,edge+.0025,angle+.015*grain.x+.007*grain.y);
    cover=mix(cover,range.a*pass,smoothstep(.077,.106,altitude));
  }
  float depth=.075+.218*(1.-smoothstep(-.04,.28,altitude));
  return vec4(mix(dome,mix(hills,dome,depth),cover),1.-cover);
}
// A wooded promontory in front of the snow line. The slopes keep upright
// trees of natural proportions. Most of the fall of the crest comes from the
// picture itself, only a slight lean is added. Its derivatives choose the detail.
vec4 woods(float az,float alt){
  float side=inland(az);
  if(side<0.||side>1.08||alt>.35)return vec4(0.);
  // Let the promontory descend behind the near forest before it ends.
  // Fading out upright trees in the open sky produces ghost silhouettes.
  float height=alt+shore(side);
  vec2 uv=vec2(.5+sign(az)*side*.49,1.-(alt+max(.012+.3*side,shore(side)))/.41);
  if(valley>.5){
    // The path around the stupa passes in front of the village. Each
    // tree occurs once along the crest. Lower the far end behind the
    // monastery without folding the crowns back onto their neighbours.
    uv.x=.5+sign(az)*(.536*side+.002);
    uv.y=.634-alt/.608-.161*(1.-smoothstep(.17,.628,side));
  }
  vec4 land=textureGrad(spurs,clamp(uv,.001,.999),dFdx(uv),dFdy(uv));
  vec4 canopy=textureLod(spurs,clamp(uv,.001,.999),3.3);
  if(valley>.5){
    // Intersect the two naturally inclined silhouettes in premultiplied
    // colour. A shear here would bend the outer branches downhill.
    vec2 back=vec2(.5-sign(az)*(.363-.545*(side-.697)),
      .618-alt/.608-.05*smoothstep(.71,.99,side));
    vec4 lee=textureGrad(spurs,clamp(back,.001,.999),dFdx(back),dFdy(back));
    vec4 bough=textureLod(spurs,clamp(back,.001,.999),3.3);
    float join=smoothstep(.64,.714,side);
    land=mix(land*lee.a,lee*land.a,join);
    canopy=mix(canopy*bough.a,bough*canopy.a,join);
  }
  float mask=land.a;
  float sun=1.-smoothstep(.11,.33,abs(day-.576));
  vec3 c=pigment(land);
  vec3 neighbourhood=pigment(canopy);
  float needles=clamp(luminance(c-neighbourhood),-.104,.169);
  c+=.57*needles;
  float skylit=smoothstep(.06,.43,luminance(c)-.64*luminance(pigment(canopy)));
  float edge=land.a*(1.-canopy.a);
  float shadow=smoothstep(.02,.44,alt+.15*side);
  c*=.874+.168*shadow+.217*skylit;
  vec3 dusky=vec3(.064,.051,.094)+luminance(c)*vec3(.39,.382,.40);
  c=c*mix(vec3(.114,.195,.27),vec3(.86,.97,.934),day);
  c+=mix(vec3(.02,.034,.059),vec3(.032,.066,.08),day);
  c=mix(c,dusky,(.88-.58*valley)*sun);
  c+=valley*vec3(.102,.054,.025)*sun;
  c+=vec3(.159,.134,.067)*(.37*skylit+edge)*(.66*sun+.64*day);
  c+=skylight()*moonlit()*(.066*edge+.34*max(0.,needles));
  c=mix(c,mix(vec3(.083,.118,.18),vec3(.44,.575,.67),day),.067+.14*max(0.,1.-side*2.3));
  if(valley<.5&&abs(height)<.024){
    vec2 gravel=shingle(az,side);
    float bank=height+gravel.x;
    float fringe=1.-smoothstep(.0005,.004+.007*gravel.y,abs(bank));
    float exposed=smoothstep(.22,.78,gravel.y)*exp(-sq((bank-.0015)/.0019));
    c*=1.-.30*fringe;
    c+=mix(vec3(.033,.046,.061),vec3(.207,.163,.119),day)*exposed;
  }
  if(valley>.5)mask*=smoothstep(.228,.305,side)*(1.-smoothstep(.93,1.01,side));
  else mask*=smoothstep(.0,.034,side)*(1.-smoothstep(.87,1.02,side));
  return vec4(c*mask,mask);
}
// A low bank of rhododendrons continues the small foreground below
// the panoramas. Sample around a circle, including behind the seat.
// Never stretch a final scanline or fade the grass into the sky dome.
vec4 undergrowth(float az,float alt,float bias){
  vec2 bearing=vec2(sin(az),-cos(az));
  float gold=1.-smoothstep(.10,.33,abs(day-.57));
  vec3 field=textureLod(weather,.36*bearing-.24*alt,1.1).rgb-.5;
  float turn=smoothstep(.61,1.71,abs(az));
  float depth=-alt+.024*field.r+.013*field.b+turn*(.021*sin(11.*az)+.014*cos(7.*az)+.035*field.g);
  float bank=abs(az)-.18-.163*smoothstep(-.1,.17,az)+.069*field.r+.39*(depth-.23);
  float land=max(valley,smoothstep(0.,.056,bank));
  float weight=land*smoothstep(.179,.213,depth);
  if(weight<=0.)return vec4(0.);
  // Cross-fade two overlapping strips between the paths. Integer
  // turns close the ring. The other strip fully owns each wrap.
  float s=az*(6./(2.*PI))+.57+.041*sin(5.*az)+.053*turn*sin(3.*az);
  float w=smoothstep(.09,.39,abs(fract(s)-.5)+.16*field.g);
  float v=.682-.74*(alt+.177)+.027*sin(3.*az)+turn*(.021*cos(5.*az)+.016*field.b);
  vec2 a=vec2(.005+.323*fract(s),v);
  vec2 b=vec2(.677+.318*fract(s+.5),v+.024*cos(7.*az));
  vec4 leaves=mix(textureLod(spurs,a,bias),textureLod(spurs,b,bias),w);
  vec4 bough=mix(textureLod(spurs,a,bias+2.45),textureLod(spurs,b,bias+2.45),w);
  vec3 c=groveLight(leaves,bough,gold)*(.92+.43*field.g);
  return vec4(c,1.)*(weight*leaves.a);
}
void main(){
  if(slopes>.5){
    // The lower three quarters cover the two banks, the rest holds
    // a continuous ring. Leave transparent rows between them for mips.
    if(UV.y<.75)frag=woods((UV.x-.5)*3.2,UV.y*.8-.24);
    else frag=undergrowth((UV.x-.5)*2.*PI,-.102-(UV.y-.75)*1.6,max(0.,lod-.41));
  }else frag=mountains((UV.x-.5)*2.*PI,UV.y<.88?UV.y/.9565-.36:.56+(UV.y-.88)/.1187);
  // Break up the bands of a smooth sky in eight bits.
  frag.rgb+=.004*grain()*(slopes>.5?frag.a:1.);
}`
// Two neighbouring skies and what was shown before a change of mind.
const blend=shared+`
uniform sampler2D earlier,later,before;
uniform float turn,part;
void main(){
  frag=mix(texture(before,UV),mix(texture(earlier,UV),texture(later,UV),turn),part);
}`
const atmosphere=chart+`
uniform sampler2D gompa,chorten,lamps,vista,forest,spurs;
// Two drifting fields of density at different heights. The sampling point
// follows a world ray, so a head turn cannot drag a cloud across the sky.
float veil(vec2 p,float t){
  vec2 a=p-vec2(t,.18*t);
  vec2 b=mat2(1.86,.72,-.72,1.86)*a;
  float v=textureLod(weather,a,0.).r*.52+textureLod(weather,b,0.).g*.26;
  v+=textureLod(weather,b*2.17+.24*t,0.).b*.145;
  v+=textureLod(weather,b*4.34+.32*t,0.).r*.075;
  return smoothstep(.34,.78,v);
}
// A sparse sky on two stereographic grids. Angular star positions
// cross the azimuth seam and the zenith continuously. Integrate the
// bright cores over the pixel cone instead of blinking single pixels.
vec3 starGrid(vec2 p,float scale,float px,float density){
  vec2 cell=p*scale,id=floor(cell);
  vec3 key=fract(vec3(id.xyx)*vec3(.1031,.103,.0973));
  key+=dot(key,key.yzx+33.33);
  vec3 seed=fract((key.xxy+key.yzz)*key.zyx);
  if(seed.z>density)return vec3(0.);
  float size=pow(1.-seed.z/density,5.);
  vec2 off=fract(cell)-.14-.72*seed.xy;
  float extent=clamp(px*scale,.009,.128);
  float r=dot(off,off)/sq(extent);
  float halo=.134*size*exp(-r*.155);
  float pin=(.21+.68*size)*exp(-r/(.47+.63*size));
  float flutter=.937+.063*sin(wind*(1.48+2.19*seed.x)+86.*seed.y);
  vec3 hue=mix(vec3(.69,.802,1.),vec3(1.,.829,.64),smoothstep(.64,.96,seed.x));
  return (pin+halo)*hue*flutter;
}
vec3 stars(vec3 d,float altitude){
  float night=starlight();
  if(night<=0.||altitude<.15)return vec3(0.);
  float scale=1./(1.+d.y);
  vec2 at=d.xz*scale;
  float px=pixelCone*scale;
  float dust=exp(-sq(dot(d,vec3(.764,.316,.563))*5.2));
  vec3 pin=starGrid(at,69.,px,.168+.099*dust);
  pin+=.49*starGrid(at+.572,147.,px,.097+.107*dust);
  float milk=veil(at*.146+.172,0.)*dust;
  float clear=1.-.86*pow(sat(dot(d,sunDir)),28.);
  float low=mix(.216,.17,valley);
  return (pin+milk*vec3(.036,.043,.056))*clear*night*smoothstep(low,low+.158,altitude);
}
// Optical depth of high wind-stretched ice and the lower banks of
// vapour. Both layers are sampled along a world ray at different heights.
vec3 cloudLight(vec3 color,vec3 d,float altitude,float lastLight,float cover){
  if(altitude<=.137)return color;
  vec2 plane=d.xz/(d.y+.061);
  vec2 slab=mat2(.932,.36,-.36,.932)*plane*vec2(.017,.045);
  float wisps=veil(slab+.33,wind*.00052);
  vec2 lower=plane*.025+vec2(.17,.82);
  vec2 move=vec2(-.00084,.00036)*wind;
  vec3 curls=textureLod(weather,lower*1.42+move,0.).rgb;
  float mass=veil(lower+.0021*(curls.rg-.5)+move,.00017*wind);
  float edge=smoothstep(.14,.45,mass)*(1.-smoothstep(.4,.76,mass));
  float side=pow(sat(dot(d,sunDir)),6.);
  vec3 sky=mix(vec3(.198,.27,.382),vec3(1.,.979,.924),day);
  vec3 warm=lastLight*vec3(.288,.095,.056);
  vec3 top=sky+warm+side*sunlightOnRim()*.079;
  vec3 base=sky*vec3(.81,.846,.91)+warm*(.56+side);
  base+=sunlightOnRim()*edge*(.041+.079*side);
  color=mix(color,top,.29*wisps*smoothstep(.166,.42,altitude)*cover);
  float column=smoothstep(.151,.289,altitude)*(1.-smoothstep(.408,.83,altitude));
  return mix(color,base,.497*column*mass*(.36+.64*cover));
}
// Two additional ridges with irregular alpha silhouettes. The near slopes
// are on finite cylinders. Evaluate the intersection from the actual eye,
// not from the neck or the optical axis.
uniform float chortenSpan,chortenStart;
vec3 hillside(vec3 col,vec3 d,float az,float bias){
  float start=az>0.?.41:chortenStart;
  if(abs(az)<start-.02 || d.y>.55)return col;
  float radius=az>0.?410.:173.;
  vec2 dir=normalize(d.xz);
  float along=dot(eye.xz,dir);
  float t=sqrt(radius*radius-dot(eye.xz,eye.xz)+along*along)-along;
  vec3 p=eye+d*t/max(.0001,length(d.xz));
  float bearing=abs(atan(p.x,-p.z));
  float span=az>0.?2.02:chortenSpan;
  float u=(bearing-start)/span;
  float v=.638-(p.y-3.)/(radius*(span/3.));
  if(u<=0.||v<=0.)return col;
  float edgeMask=smoothstep(0.,.034,u);
  // The outermost texels of the cutouts still contain some pigment.
  // End the matte *inside* its bounds, before the wind can fold it back.
  edgeMask*=smoothstep(.002,.016,v);
  // Registered features in the two original panoramas. Hold all
  // masonry, cloth anchors and the roof still as nearby leaves flex.
  bool shrine=az<0.;
  vec2 uv=clamp(vec2(shrine?1.-u:u,v),.001,.999);
  vec2 pixel=uv*vec2(2172.,724.);
  vec2 q=pixel-vec2(900.,460.);
  float bx=abs(q.x),side=sign(q.x);
  float stoneWidth=mix(21.,38.,smoothstep(310.,392.,pixel.y));
  stoneWidth=mix(stoneWidth,78.,smoothstep(370.,393.,pixel.y));
  stoneWidth=mix(stoneWidth,121.,smoothstep(469.,529.,pixel.y));
  float solid=shrine?1.-smoothstep(stoneWidth,stoneWidth+18.,bx):
    1.-smoothstep(473.,565.,abs(pixel.x-896.));
  solid*=smoothstep(shrine?254.:156.,shrine?276.:191.,pixel.y);
  // The terrace, carved steps, flagpoles and temple compound are fixed.
  if(shrine){
    solid=max(solid,(1.-smoothstep(204.,249.,bx))*smoothstep(481.,542.,pixel.y));
    solid=max(solid,(1.-smoothstep(274.,311.,abs(pixel.x-827.)))*
      smoothstep(352.,372.,pixel.y)*(1.-smoothstep(519.,552.,pixel.y)));
  }
  float free=(1.-solid)*(1.-smoothstep(.67,.986,v));
  if(free>.003){
    vec2 clump=pixel*.034;
    float phase=dot(clump,vec2(.161,.117))+az*11.6;
    vec2 airFlow=textureLod(weather,uv*vec2(2.46,.75)+vec2(-.013,.004)*wind,1.).rg-.5;
    float gust=sin(wind*1.17+phase)+.32*sin(wind*2.57+phase*.57);
    uv+=free*air*(vec2(.00032,.00027)*gust+vec2(.00084,.00119)*airFlow);
  }
  float lod=max(0.,bias-.38);
  vec4 bank=shrine?textureLod(chorten,uv,lod):textureLod(gompa,uv,lod);
  // Carry the forest down towards the rear on two different spurs.
  // The last complete trees take over before the image runs out.
  if(u>.756){
    float top=start+.756*span;
    float run=(bearing-top)/(PI-top);
    float x=.015+.485*run;
    float height=mix(.70*v+.215,v-.153,smoothstep(.12,.987,run));
    vec2 slope=vec2(shrine?1.-x:x,clamp(height,.002,.998));
    vec4 trees=textureLod(spurs,slope,lod);
    // Change silhouettes in the gap between the tall pines. Lower
    // down there is opaque foliage on both sides of a wider overlap.
    float crown=1.-smoothstep(.18,.47,v);
    bank=mix(bank,trees,smoothstep(.756+.054*crown,.963-.119*crown,u));
    edgeMask*=1.-smoothstep(.902,.995,run);
  }
  if(bank.a<.002)return col;
  vec3 base=pigment(bank);
  float brightness=luminance(base);
  float gold=1.-smoothstep(.09,.33,abs(day-.57));
  vec3 shade=mix(vec3(.129,.223,.349),vec3(.944,1.,1.018),day);
  vec3 c=mix(base,vec3(brightness),.089+gold*.213)*shade;
  c+=base*gold*vec3(.33,.112,.055)*(.19+brightness);
  c+=mix(vec3(.011,.02,.046),vec3(.032,.044,.063),day);
  c+=gold*vec3(.045,.014,.014);
  // Tree crowns receive cool skylight underneath and a broken layer
  // of transmitted light where young foliage reaches above them.
  float leaf=smoothstep(-.015,.103,base.g-base.r+.033)*(1.-.72*solid);
  float sunlit=smoothstep(.127,.58,brightness);
  float canopy=textureLod(weather,uv*vec2(.53,.248),.86).g;
  c*=1.+leaf*((canopy-.56)*.246+.13*(sunlit-.51));
  c+=leaf*sunlit*vec3(.138,.117,.052)*(.74*day+.24*gold);
  float flower=smoothstep(.079,.33,base.r-base.g)*smoothstep(.026,.158,base.b-base.g);
  c+=vec3(.084,.022,.033)*flower*(.49+.51*day);
  vec3 key=sunlightOnRim();
  float sunward=dot(sunDir.xz,vec2(cos(az),sin(az)));
  float metal=smoothstep(.086,.33,base.r-base.b)*smoothstep(.28,.53,base.g);
  if(shrine){
    // Elliptical plaster drum and square harmika. Recessed niches stay
    // dark. Limit the gilding to the original spire and its stepped rings.
    float plaster=1.-smoothstep(.94,1.05,length(vec2(q.x/71.,min(0.,q.y-3.)/41.)));
    plaster=max(plaster,(1.-smoothstep(44.,49.,bx))*smoothstep(405.,420.,pixel.y));
    plaster=max(plaster,smoothstep(486.,497.,pixel.y)*(1.-smoothstep(82.,97.,bx)));
    plaster*=1.-smoothstep(515.,522.,pixel.y);
    plaster*=smoothstep(.32,.66,min(base.b,base.r));
    float roundness=clamp(q.x/71.,-1.,1.);
    float wall=mix(roundness,side,.73*(1.-smoothstep(416.,441.,pixel.y)));
    float up=sat((463.-pixel.y)/34.);
    float catchLight=sat(.47+.58*wall*sunward+.38*sunDir.y*up);
    float shadeEdge=exp(-sq((pixel.y-416.+.116*bx)*.109));
    vec3 lime=base*(skylight()*(.344+.351*day+.15*moonlit())+
       key*(.224+.28*day+.19*gold)*catchLight);
    lime*=1.-.23*shadeEdge;
    lime+=key*.152*smoothstep(.73,.998,abs(roundness))*catchLight;
    c=mix(c,lime,plaster);
    float finial=(1.-smoothstep(19.,27.,bx))*smoothstep(273.,286.,pixel.y)*
      (1.-smoothstep(374.,384.,pixel.y))*metal;
    float flash=exp(-sq((q.x-9.6*sunward)/4.7));
    c+=finial*(key*vec3(.193,.102,.022)+flash*key*vec3(.204,.136,.047))*(.31+.58*day+.34*gold);
  }else{
    // Pick out the old gilt roof at grazing incidence. The shadow of
    // the eaves tapers across the main facade.
    float gilt=metal*smoothstep(596.,693.,pixel.x)*(1.-smoothstep(1191.,1266.,pixel.x))*
      (1.-smoothstep(329.,386.,pixel.y));
    c+=gilt*(key*vec3(.156,.09,.014)*(.33+.54*day+.49*gold)+.107*skylight()*moonlit());
    float eave=388.-.062*(pixel.x-740.);
    c*=1.-.193*exp(-sq((pixel.y-eave)/21.))*(1.-smoothstep(167.,226.,abs(pixel.x-891.)));
    float heat=1.-smoothstep(.14,.65,day);
    vec2 pane=(pixel-vec2(512.,320.))/vec2(768.,256.);
    if(heat>0.&&all(lessThan(abs(pane-.5),vec2(.5)))){
      vec4 lamp=textureLod(lamps,pane,bias);
      vec4 scatter=textureLod(lamps,pane,max(4.85,bias));
      float phase=pixel.x*.017+pixel.y*.011;
      float flame=.965+.023*sin(1.72*wind+phase)+.012*sin(3.84*wind+phase*1.8);
      vec3 wick=vec3(1.,.587,.239)*lamp.r+.12*vec3(1.,.441,.134)*lamp.g;
      wick+=vec3(.35,.125,.042)*scatter.g;
      wick+=vec3(1.,.519,.193)*(lamp.a+.21*scatter.a);
      c+=heat*flame*wick;
    }
  }
  float depth=(shrine?.035:.083)+.067*(1.-smoothstep(.49,.88,v));
  vec3 mist=skylight()*(.157+.506*day)+gold*vec3(.22,.062,.013);
  c=mix(c,mist,depth*(.54+.46*day));
  return mix(col,c,bank.a*edgeMask);
}
// A nearer stand on the right. The two ends of the temple panoramas
// contain intact crowns, with their own silhouettes and no buildings.
// Light the fine sprays against a coarser sample of the same bough.
vec3 grove(vec3 col,vec3 d,float az,float alt,float bias,float gold){
  if(az<.24||az>.95||alt>.16)return col;
  // Intersect an upright cylinder. Keep the trunks vertical, even when
  // the eye rises. Only the crowns and fine twigs move with the air.
  vec2 dir=normalize(d.xz);
  float radius=mix(96.,132.,valley);
  float along=dot(eye.xz,dir);
  float t=sqrt(radius*radius-dot(eye.xz,eye.xz)+along*along)-along;
  vec3 p=eye+d*t/length(d.xz);
  float a=atan(p.x,-p.z),h=(p.y-3.)/radius;
  float edge,scale;
  vec2 px;
  if(valley>.5){
    scale=1680.;
    px=vec2(1704.+(a-.568)*scale,(.084-h)*scale);
    edge=smoothstep(1485.,1620.,px.x)*(1.-smoothstep(1950.,2164.,px.x));
  }else{
    scale=1290.;
    float rise=.043-.048*(1.-smoothstep(.36,.541,a));
    px=vec2(420.+(.527-a)*scale,(rise-h)*scale);
    // End the stand in the gap between the pines. Erode the outer
    // foliage rather than bending a whole trunk down to the water.
    float outline=465.+63.*smoothstep(.07,.206,-h);
    outline+=12.*sin(.065*px.y)+5.*sin(.161*px.y+2.4)+2.*cos(.53*px.y);
    edge=smoothstep(4.,162.,px.x)*(1.-smoothstep(outline-12.,outline+12.,px.x));
  }
  edge*=smoothstep(2.,13.,px.y)*(1.-smoothstep(531.,715.,px.y));
  if(edge<=0.)return col;
  vec2 leafWind=textureLod(weather,px*.0017-vec2(wind*.016,0.),.8).rg-.5;
  float gust=sin(wind*1.57-17.*a+6.*h);
  px+=air*(vec2(.62,.26)*gust+1.84*leafWind)*(1.-smoothstep(240.,570.,px.y));
  vec2 uv=px/vec2(2172.,724.);
  float lod=max(0.,bias+log2(scale/1500.));
  vec4 leaf=valley>.5?textureLod(gompa,uv,lod):textureLod(chorten,uv,lod);
  if(leaf.a<.002)return col;
  vec4 clump=valley>.5?textureLod(gompa,uv,lod+2.34):textureLod(chorten,uv,lod+2.34);
  vec3 airlight=mix(vec3(.057,.126,.211),vec3(.417,.573,.65),day);
  vec3 c=mix(groveLight(leaf,clump,gold),airlight,.116+.064*valley);
  return mix(col,c,leaf.a*edge);
}
// The lake sits below the veranda. Derivatives of intersecting gravity
// waves give a normal in world space. Suppress short wavelengths as the
// pixel footprint grows towards the far shore.
vec3 lakeSurface(vec3 d,float az,float dep,float bias){
  float reach=(eye.y+26.)/max(.002,-d.y);
  vec2 p=(eye.xz+reach*d.xz)*.17;
  float nearWater=smoothstep(.007,.09,dep);
  // Distance swept on the lake by one screen pixel. Attenuate unresolved
  // wave crests before evaluating the specular term at grazing angles.
  float footprint=reach*.17*pixelCone/max(dep,.002);
  vec3 blur=footprint*vec3(.31,.56,1.01);
  vec3 visible=exp(-blur*blur);
  vec2 drift=vec2(-wind*.00053,wind*.00011);
  float mip=log2(max(1.,footprint));
  vec2 swell=textureLod(weather,p*vec2(.0016,.005)+drift,max(mip-.44,1.6-1.55*nearWater)).xy-.5;
  vec2 chop=textureLod(weather,p*vec2(.005,.013)-drift*1.67,max(mip+.52,2.5-2.27*nearWater)).yz-.5;
  vec2 a=vec2(.42,.91), b=vec2(-.26,.966), c=vec2(.83,.56);
  vec2 slope=a*cos(dot(a,p)*1.52-3.86*wind+swell.x*4.)*visible.x;
  slope+=b*cos(dot(b,p)*2.74-5.18*wind+swell.y*5.)*.65*visible.y;
  slope+=c*cos(dot(c,p)*4.93-6.95*wind+chop.y*3.)*.38*visible.z;
  slope=(slope*nearWater+2.2*swell+3.7*chop)*(.006+.008*air);
  vec3 normal=normalize(vec3(slope.x,1.,slope.y));
  vec3 reflected=reflect(d,normal);
  float u=.5+az/1.54;
  vec2 source=vec2(u,.704+1.55*min(.174,dep))+nearWater*vec2(.13,.62)*slope;
  vec3 bed=skyLight(source,bias+.95);
  vec2 mirror=vec2(.5+atan(reflected.x,-reflected.z)/1.54,.701-max(.0,reflected.y)*1.74);
  vec3 reflection=skyLight(clamp(mirror,.002,.998),bias+2.45);
  vec3 waterTint=mix(vec3(.045,.103,.185),vec3(.039,.281,.306),day);
  vec3 lakeColor=mix(bed,waterTint,mix(.21,.94,smoothstep(.13,.193,dep)));
  float fres=pow(1.-sat(dot(-d,normal)),5.);
  lakeColor=mix(lakeColor,reflection,(.24+.24*fres)*nearWater);
  lakeColor*=1.+clamp(slope.y*8.5+swell.y*.126,-.196,.25);
  // The half vector is the facet that reflects this particular sun
  // or moon into the eye. The unresolved slope spread broadens its path.
  vec3 halfRay=normalize(sunDir-d);
  float miss=1.-sat(dot(normal,halfRay));
  float variance=sq(.018+.016*air+.057*dep);
  float glint=exp(-miss/variance);
  float glitter=smoothstep(.001,.035,slope.y+.013*chop.x);
  vec3 shine=mix(vec3(.64,.792,1.),vec3(1.,.724,.404),smoothstep(.28,.44,day));
  lakeColor+=shine*(.145+glitter*.617)*glint*nearWater;
  lakeColor+=skylight()*(.071*glitter+.081*glitter*glitter*day)*nearWater;
  return lakeColor;
}
// The wooded slopes over the distance and, upside down with small ripples,
// in the lake at their foot.
vec3 headland(vec3 col,float az,float alt,float bias){
  float side=inland(az);
  if(side<0.||side>1.08||alt>.35)return col;
  float detail=bias+log2(float(textureSize(forest,0).x)/(1080.*3.2));
  float seen=1.,glint=0.;
  vec2 at=vec2(az,alt);
  if(valley<.5){
    float height=alt+shore(side);
    if(height<-.112)return col;
    vec2 gravel=abs(height)<.11?shingle(az,side):vec2(0.);
    height+=gravel.x;
    seen=mix(.58,1.,smoothstep(-.0015,.0015,height));
    if(height<0.){
      vec2 waves=textureLod(weather,vec2(az*.22,alt*5.)+wind*vec2(.006,.02),.5).xy-.5;
      waves*=smoothstep(0.,.025,-height);
      at+=vec2(sign(az)*.067*waves.x,.0135*waves.y-2.*height);
      seen*=exp(28.*height)*smoothstep(-.11,-.08,height);
      detail+=2.*(1.-seen)*smoothstep(.0,.004,-height);
    }
    glint=(.013+.116*gravel.y)*exp(-sq((height+.0008)/.0011));
  }
  vec2 uv=forestUV(at.x,at.y);
  float tremor=sin(wind*1.16+at.x*48.+at.y*16.);
  uv.x+=.000105*tremor*air*smoothstep(-.06,.16,alt);
  vec4 land=textureLod(forest,uv,detail)*seen;
  return col*(1.-land.a)+land.rgb+glint*land.a*light;
}
vec3 landscape(vec3 direction,float bias){
  vec3 d=normalize(direction);
  float az=atan(d.x,-d.z),angle=abs(az);
  float altitude=atan(d.y,length(d.xz));
  float gold=1.-smoothstep(.10,.33,abs(day-.57));
  vec4 distant=textureLod(vista,vistaUV(az,altitude),bias+log2(float(textureSize(vista,0).x)/6786.));
  vec3 col=distant.rgb;
  float cover=distant.a;
  if(angle<.77){
    const float extent=1.54;
    vec2 uv=vec2(.5+az/extent,mix(.701,.552,valley)-altitude*(3./extent));
    vec2 st=clamp(uv,.003,.997);
    vec3 middle=skyLight(st,max(0.,bias-.29));
    if(altitude>.005){
      // Preserve the scale of the central panorama. Light catches the
      // sharp faces of the high ridge, with cool skylight in its folds.
      float value=luminance(middle);
      vec3 backdrop=skyLight(st,bias+2.64);
      float relief=value-luminance(backdrop);
      float ridge=smoothstep(.078,.15,altitude)*(1.-smoothstep(.195,.277,altitude));
      float snow=smoothstep(.51,.81,value+.61*relief)*ridge;
      middle+=clamp(relief,-.155,.17)*(.088+.265*ridge)*(.66+.34*day)*smoothstep(.005,.02,altitude);
      middle+=vec3(.131,.041,.011)*gold*snow;
      middle+=vec3(.021,.043,.078)*(.36+.64*moonlit())*ridge*(1.-snow);
      middle*=1.-.24*moonlit()*smoothstep(.176,.385,altitude);
    }
    middle=mix(col,middle,skyMargin(uv,angle));
    if(valley<.5 && altitude<-.006){
      vec3 lake=lakeSurface(d,az,-altitude,bias);
      middle=mix(middle,lake,smoothstep(.006,.027,-altitude));
    }
    float transition=mix(.645,.53,smoothstep(.02,.204,altitude));
    // The lake picture ends with a few tall pines on the right. Leave it
    // before them, or their tops would float above the wooded slope.
    transition-=.075*(1.-valley)*step(0.,az)*smoothstep(-.004,.016,altitude)*(1.-smoothstep(.06,.125,altitude));
    float seam=smoothstep(transition,transition+.123,angle);
    // On the open side the foothill must descend into the morning mist
    // before fading. On the other side the monastery is in front of it.
    seam=max(seam,valley*(1.-distant.a)*smoothstep(.465,.574,az)*smoothstep(-.009,.101,altitude));
    col=mix(middle,col,seam);
    cover=mix(smoothstep(.146,.265,altitude),cover,seam);
  }
  float lastLight=max(gold,twilight*.63);
  float low=atSunset(),blue=atDusk(),noon=smoothstep(.69,1.,day);
  float east=gold*(1.-low);
  col+=cover*stars(d,altitude)*(1.-smoothstep(1.3,2.4,bias));
  col=cloudLight(col,d,altitude,lastLight,cover);
  vec3 haze=mix(vec3(.251,.319,.45),vec3(.796,.873,.945),day)+vec3(.149,.044,.026)*lastLight;
  // Morning and evening share the same topography. Before the valley
  // warms, cool low fog persists in shadow while only the snow catches
  // the early light. Evening brings out the russet faces of the ridges.
  float ambient=1.-smoothstep(.39,.84,luminance(col));
  float shadow=smoothstep(-.25,-.074,altitude)*(1.-smoothstep(.19,.49,altitude));
  col=mix(col,col*vec3(.827,.974,1.063)+vec3(.019,.056,.124),east*ambient*shadow);
  col*=1.+low*shadow*vec3(.049,-.026,-.067);
  haze=mix(haze,vec3(.827,.865,.984),east*.79);
  // A horizontal circle instead of two unrelated noise coordinates at
  // the back seam. The altitude of the horizon remains exactly zero.
  vec2 bearing=d.xz/max(.001,length(d.xz));
  if(abs(altitude-.109)<.132){
    float height=altitude-.093-.022*sin(4.*az+.73)-.008*cos(14.*az);
    float mist=veil(bearing*vec2(.089,.042)+vec2(.0,height*.92),wind*.00073);
    float belt=exp(-sq((height-.016)/.020));
    float pool=exp(-sq((height+.039)/.044));
    float skirt=1.-smoothstep(.093,.132,abs(altitude-.109));
    col=mix(col,haze,(mist*(.289*pool+.25*belt+.086)+.054*pool)*skirt);
  }
  if(valley>.5&&east>0.&&abs(altitude)<.21){
    float dip=altitude+.053+.027*sin(az*5.7+.3)*(1.-smoothstep(.3,1.,angle));
    float pooled=exp(-sq(dip/.079))*smoothstep(.0,.16,.21-abs(altitude));
    float vapour=veil(bearing*vec2(.073,.049)+vec2(.31,.31+dip*.76),wind*.00034);
    col=mix(col,haze,pooled*(.09+.41*vapour)*east*valley*(.36+.64*ambient));
  }
  col=headland(col,az,altitude,bias);
  if(angle>.39&&abs(altitude-.05)<.114){
    // A second, closer bank of wisps passes between the forest and the
    // two hillside landmarks. Low contrast keeps the far shore visible.
    float h=altitude-.041-.018*sin(az*6.)-.008*sin(12.*az+.64);
    // Turbulence on the lee side breaks up the bank into drifting
    // pockets. A low frequency bend keeps wisps from lining up in rows.
    vec2 eddy=textureLod(weather,bearing*vec2(.107,.087)+vec2(.16-.00061*wind,h*.163),.51).xy-.5;
    vec2 plane=bearing*vec2(.217,.15)+vec2(.34,h*.405+.12)+.009*eddy;
    float wisp=veil(plane,wind*.00073);
    col=mix(col,haze,.268*wisp*exp(-sq((h+.022*eddy.x)/.036))*smoothstep(.39,.75,angle)*
        (1.-smoothstep(.088,.114,abs(altitude-.05))));
  }
  col=hillside(col,d,az,bias);
  col=grove(col,d,az,altitude,bias,gold);
  if(altitude<-.135){
    vec2 uv=vec2(az/(2.*PI)+.5,.75+(-altitude-.102)/1.6);
    vec4 shrubs=textureLod(forest,uv,bias+log2(float(textureSize(forest,0).x)/6786.));
    col=col*(1.-shrubs.a)+shrubs.rgb;
  }
  // Light scattered by the valley. In the morning the mist holds the
  // light wide. At sundown, narrow shafts open between the ridges.
  float angleToLight=length(d-sunDir);
  float wash=exp(-sq(angleToLight*3.3));
  vec3 milk=vec3(1.,.62,.314)*low+vec3(.89,.704,.643)*east+vec3(.38,.586,1.)*moonlit();
  float reach=exp(-sq((az+.4-.48*altitude)*3.));
  float fracture=textureLod(weather,vec2((az+.53*altitude)*.22,.63),2.2).r;
  float ray=reach*(.19+1.61*fracture*fracture)*exp(-sq((altitude-.036)*4.));
  col=mix(col,vec3(.289,.477,.61),.10*noon*(1.-smoothstep(.0,.48,abs(altitude))));
  col+=ray*vec3(1.,.901,.637)*(.255*noon+.45*low+.114*east);
  col+=milk*((.26+.09*east)*wash+.46*exp(-sq(angleToLight*11.)));
  col+=blue*vec3(.18,.057,.09)*exp(-sq(altitude*8.));
  col=mix(col,col*vec3(.91,.974,1.069),noon);
  col+=sat(luminance(col)-.53)*vec3(.33,.281,.17)*(.86*noon+gold);
  return finish(col);

}
`
const liquid=shared+reflection+atmosphere+swell+capillary+ripples+`
uniform float tool;
// The same angular tables as the landscape, sampled by each actual ray.
// The reflected aperture only sees the upper hemisphere. The central sky
// photo ends above the peaks, where it fades into the high dome.
vec3 openSky(vec3 d,float blur){
  if(studioLight>.5)return vec3(.16,.133,.123);
  float az=atan(d.x,-d.z),alt=atan(d.y,length(d.xz));
  vec3 c=textureLod(vista,vistaUV(az,alt),blur+log2(float(textureSize(vista,0).x)/6786.)).rgb;
  vec2 uv=vec2(.5+az/1.54,mix(.701,.552,valley)-alt*(3./1.54));
  float photo=(1.-smoothstep(.53,.69,abs(az)))*skyMargin(uv,abs(az));
  if(photo>0.)c=mix(c,skyLight(clamp(uv,.003,.997),blur),photo);
  float side=inland(az);
  if(side>=0.&&side<1.08&&alt<.35){
    vec4 land=textureLod(forest,forestUV(az,alt),blur);
    c=c*(1.-land.a)+land.rgb;
  }
  float sun=sat(dot(d,sunDir));
  return c+sunlightOnRim()*(.28+.42*day)*pow(sun,26.);
}
// Does light from the direction l pass over the lip to a place in the bowl?
float overLip(vec3 at,vec3 l){
  vec2 to=normalize(l.xz);
  float past=dot(at.xz,to),reach=sqrt(max(0.,past*past+.966*.966-dot(at.xz,at.xz)))-past;
  return smoothstep(.96,1.05,at.y+reach*l.y/length(l.xz));
}
// A lamp in a mirror that swings. The slope of the water runs from -g to g and back,
// and the image of the lamp flashes whenever the slope passes the only right one.
// For the eye these flashes are a steady thin line. This is the share of time spent
// there: thinner lines are brighter, and the turning points most of all.
float glint(vec3 l,vec3 v,vec2 slow,vec2 g,float wide){
  vec3 h=normalize(v+l);
  vec2 want=-h.xz/max(.05,h.y)-slow;
  float size=dot(g,g)+1e-9,off=want.x*g.y-want.y*g.x,turn=abs(dot(want,g))/size,big=sqrt(size);
  float beyond=max(0.,turn-1.)*big/wide;
  return (.02+.98*pow(1.-sat(dot(v,h)),5.))*smoothstep(.01,.06,big)
    *exp(-off*off/(size*wide*wide)-beyond*beyond)/(wide*big*sqrt(max(0.,1.-turn*turn)+.3));
}
void main(){
  vec2 p=P.xz,dir=p/(length(p)+.0001),px=dFdx(p),py=dFdy(p);
  float edge=max(0.,(1.-length(L.xz))*wetRadius);
  float bend=cling(edge);
  Ripples now=ripplesAt(p,vec4(px,py));
  // The contact angle is from the same curve as the vertices, including
  // its horizontal extension on a flared wall.
  vec2 tide=pondAt(p).yz,slow=tide+now.impactSlope+dir*(meniscus.x*bend/(capLength+meniscus.y*bend));
  vec3 v=normalize(eye-P),n=normalize(vec3(-slow.x,1.,-slow.y));
  // Snell's law through the free surface. Trace a second ray against a
  // shallow ellipsoid fitted to the turned inner wall and its flat foot.
  vec3 ray=refract(-v,n,.7502);
  vec3 invSize=vec3(1./.968,1./.661,1./.968);
  vec3 origin=(P-vec3(0.,.838,0.))*invSize;
  vec3 slopeRay=ray*invSize;
  float b=dot(origin,slopeRay),aa=dot(slopeRay,slopeRay);
  float depth=(sqrt(max(0.,b*b+aa*max(0.,1.-dot(origin,origin))))-b)/aa;
  depth=min(depth,max(0.,(P.y-.221)/max(.01,-ray.y)));
  vec3 bed=P+ray*depth;
  float radius=length(bed.xz),down=max(0.,P.y-bed.y);
  vec2 metalUV=vec2(atan(bed.x,bed.z)/PI*2.,bed.y+.45*radius);
  vec3 bronze=mix(materialTile(bed.xz*.64,0.),materialTile(metalUV,0.),smoothstep(.38,.71,radius));
  vec3 patina=texture(hammer,bed.xz*.72).rgb;
  float polish=.018*turning(291.*radius+patina.b)+.009*turning(367.*bed.y);
  float path=exp(-depth*1.45);
  // A ray can leave the immersed bronze for the sky only inside
  // Snell's window. The critical cosine is sqrt(1 - (1/1.333)^2).
  // The imperfect bronze softens that boundary. For each exposure trace
  // the refracted ray to a new spot, including on the steep inner wall.
  vec3 fall=refract(-sunDir,vec3(0.,1.,0.),.7502);
  int samples=resting>.5?1:4;
  float share=1./float(samples);
  vec3 bottom=vec3(0.);
  float polishLight=smoothstep(.25,.74,sunDir.y);
  vec3 alloy=mix(tint,bronze,.50);
  float baseDepth=max(0.,P.y-.221);
  for(int i=0;i<samples;i++){
    vec3 m=normalize(vec3(-slow.x-now.x[i],1.,-slow.y-now.z[i]));
    vec3 through=refract(-v,m,.7502);
    vec3 r=through*invSize;
    float dotRay=dot(origin,r),len=dot(r,r);
    float depthToSide=(sqrt(max(0.,dotRay*dotRay+len*max(0.,1.-dot(origin,origin))))-dotRay)/len;
    vec3 hit=P+through*min(depthToSide,baseDepth/max(.01,-through.y));
    float dist=length(hit.xz),inWall=smoothstep(.32,.57,dist);
    vec3 wall=normalize((vec3(0.,.838,0.)-hit)*invSize*invSize);
    wall=mix(vec3(0.,1.,0.),wall,inWall);
    wall.xz+=.046*(patina.xy-.5);
    vec3 back=reflect(through,normalize(wall));
    float sky=.5+.5*back.y;
    float window=smoothstep(.545,.774,back.y);
    float glow=pow(sat(dot(back,-fall)),19.)*polishLight;
    // The line filter uses derivatives. All four fragments of a pixel
    // quad must evaluate it, even where the engraving fades into the wall.
    float mark=engraving(hit.xz)*(1.-inWall);
    vec3 bronzeLight=alloy*(.176+.077*day+.212*path+.234*sky*sky+.119*window+polish);
    bronzeLight*=.9+.17*patina.b-.42*mark;
    bronzeLight+=sunlightOnRim()*(.212*glow+.055*sky*sky)*(.35+.65*day);
    bottom+=share*bronzeLight*(1.-.41*smoothstep(.66,.974,dist));
  }
  // Long paths through the water cool the gold. The shadow under the
  // curved wall stays warm, darker than the sky's reflection in front.
  bottom*=mix(light,skylight(),.4)*mix(vec3(.68,.88,.96),vec3(1.),path);
  bottom*=mix(vec3(.601,.795,1.09),vec3(1.),smoothstep(.14,.84,radius));
  bottom=mix(bottom,bottom*vec3(1.38,.774,.44),studioLight);
  // The sun draws the waves on the floor. Its light has to pass over the lip
  // first, so the low sun and the moon never reach the lotus. The wide sky and
  // the shade of the wall are too soft for any line.
  float direct=smoothstep(.12,.7,sunDir.y)*smoothstep(.69,1.,day);
  if(direct>0.){
    vec2 entry=bed.xz+down*fall.xz/fall.y;
    float focus=.25*down/-fall.y;
    vec3 source=vec3(entry.x,P.y,entry.y);
    float lit=direct*overLip(source,sunDir)*(1.-smoothstep(.97,1.,length(entry)/wetRadius));
    lit*=1.-.88*rodImage(source,sunDir);
    float shine=1.;
    // Derivatives belong to the whole pixel quad. In the shadow of the
    // wall the second set of wave trains cannot contribute to the bed.
    vec4 footprint=vec4(dFdx(bed.xz),dFdy(bed.xz));
    if(resting<.5&&lit>0.){
      // Where did this light come in? The slow swell has moved it a little.
      vec2 at=entry-focus*pondAt(entry).yz;
      at=entry-focus*pondAt(at).yz;
      const float h=.022;
      vec2 gx=pondAt(at+vec2(h,0.)).yz-pondAt(at-vec2(h,0.)).yz,gz=pondAt(at+vec2(0.,h)).yz-pondAt(at-vec2(0.,h)).yz;
      vec3 curvature=focus/(2.*h)*vec3(gx.x,gz.y,.5*(gx.y+gz.x));
      shine=lens(ripplesAt(at,footprint),curvature,focus);
    }
    // The lens redistributes irradiance. Apply it before encoding the
    // display colour, otherwise the floor can outshine the moving rim.
    bottom*=sqrt(1.+lit*(.864*shine+.058));
  }
  // Four short exposures. At grazing incidence a ray reflected below
  // horizontal hits water or bronze. Folding it up would invent a second sky.
  float footprint=max(dot(px,px),dot(py,py));
  float slope2=.25*(dot(now.x,now.x)+dot(now.z,now.z));
  // Shorter capillaries break first on a steep wave. Their unresolved
  // normals soften the sharp reflected profile of the turned rim.
  float scatter=now.rough+.172*max(0.,slope2-.017);
  float blur=1.2+.5*log2(1.+900.*scatter+44.*now.power*footprint);
  float roughness=sqrt(.0005+scatter+.033*now.power*footprint);
  vec3 mirror=vec3(0.);
  float reflected=0.;
  for(int i=0;i<samples;i++){
    vec3 m=normalize(vec3(-slow.x-now.x[i],1.,-slow.y-now.z[i])),ref=reflect(-v,m);
    float facing=dot(m,v);
    float fres=(.0204+.9796*pow(1.-sat(facing),5.))*smoothstep(0.,.095,facing);
    vec2 az=ref.xz/max(.0001,length(ref.xz));
    float proj=dot(p,az);
    float run=sqrt(max(.0001,proj*proj+.966*.966-dot(p,p)))-proj;
    float rimY=P.y+ref.y*run/max(.0001,length(ref.xz));
    vec2 lipDir=normalize(p+az*run);
    float mottling=textureLod(hammer,lipDir*.91+clamp(rimY,.3,1.03)*.42,blur).b;
    float lamp=sat(dot(-lipDir,normalize(sunDir.xz)));
    float band=rimY+.006*(mottling-.5);
    float turned=incisions(band);
    float width=clamp(.015+.33*fwidth(rimY)+.39*roughness,.015,.24);
    // A second reflection on the curved bronze. The reflected ray
    // looks through the mouth again, or into its own shadow below it.
    float bevel=clamp((.864-rimY)*1.83,-.103,.27)+.07*(mottling-.5);
    vec3 inward=normalize(vec3(-lipDir.x,bevel,-lipDir.y));
    vec3 returning=reflect(ref,inward);
    float opening=smoothstep(-.18,.34,returning.y);
    float fire=lobe(returning,sunDir,14.)*(.47+.53*day);
    vec3 wall=tint*(.21+(.49+.62*lamp+.25*mottling)*opening)*(.98-.47*turned)*light;
    wall+=sunlightOnRim()*fire*1.72;
    wall*=.47+.53*smoothstep(-.14,.07,ref.y);
    // The bright top edge is narrow. Preserve its area as the footprint
    // grows. Divide all its contributions by the number of exposures.
    float rimLight=1.42+1.84*lamp+1.78*sat(dot(lipDir,normalize(sunDir.xz)));
    wall+=sunlightOnRim()*rimLight*exp(-sq((rimY-.988)/width))*sqrt(.018/width);
    float clear=smoothstep(1.006-width,1.006+width,rimY);
    vec3 lightRay=wall;
    if(clear>0.){
      vec3 sky=openSky(ref,blur);
      vec3 skyColor=sky*(1.25+.68*day)+skylight()*(.08+.25*day);
      // The mallet is a finite segment beyond the rim, never a sliding
      // band laid over the whole mirror.
      float cover=rodImage(P,ref);
      vec3 hide=mix(vec3(.19,.062,.04),vec3(.239,.158,.095),sat(tool));
      skyColor=mix(skyColor,hide*light,cover);
      lightRay=mix(wall,skyColor,clear);
    }
    // These textures contain display values. Add light in an approximate
    // linear space so that a brief bright reflection survives averaging.
    mirror+=share*fres*lightRay*lightRay;
    reflected+=share*fres;
  }
  // A glint is only possible along an unoccluded source ray, and only
  // for the part of the slope distribution that really faces that source.
  if(studioLight<.5){
    float wide=min(.24,roughness),sun=0.;
    for(int i=0;i<4;i++)sun+=.25*glint(sunDir,v,slow,vec2(now.x[i],now.z[i]),wide);
    float restGlint=pow(sat(dot(reflect(-v,n),sunDir)),1100.)*exp(-now.power*.12);
    sun=(sun*mix(.042,.17,day)+restGlint*1.3)*overLip(P,sunDir)*(1.-rodImage(P,sunDir));
    mirror+=sunlightOnRim()*sun/(1.+sun);
  }
  // Unresolved slopes broaden the reflection. Do not paint a second
  // highlight from the absolute angle or the magnitude of the slope.
  vec3 c=sqrt(bottom*bottom*(1.-reflected)+mirror+
    skylight()*(.12+.11*day)*(1.-exp(-29.*scatter)));
  c=mix(c,c*vec3(1.06,.81,.57),studioLight);
  // A thin catchlight on the concave slope. Filter over the footprint
  // along the wall, especially on the far side in a small ellipse.
  float shore=sq(.30+.7*abs(dot(dir,normalize(sunDir.xz))));
  float span=.005+.46*fwidth(edge);
  c*=1.-.55*bend;
  c+=skylight()*(.29+.81*shore)*exp(-sq((edge-.016)/span))*(.005/span);
  frag=vec4(finish(c)+.009*grain(),1.);
}`
const fabric=shared+`
void main(){
  vec3 n=normalize(N),v=normalize(eye-P);
  float a=UV.x*2.*PI,b=UV.y*2.*PI;
  float tucks=cos(a*32.+.8*sin(a*7.)+.65*sin(b));
  float gather=sin(11.*a)+.61*tucks;
  vec3 silk=materialTile(vec2(UV.x*4.+place*.29,UV.y+.013*gather),1.);
  // Change the ground of the brocade, leaving its old gold thread.
  float thread=smoothstep(.14,.44,silk.g);
  vec3 ground=mix(vec3(1.51,.199,.153),vec3(.16,.783,.702),step(.5,place));
  ground=mix(ground,vec3(.375,.373,.996),step(1.5,place));
  silk=mix(ground*luminance(silk),silk*vec3(1.16,1.1,.96),thread);
  float facing=sat(dot(n,v));
  float gleam=pow(1.-facing,2.)+.35*lobe(reflect(-v,n),sunDir,9.);
  float radius=length(P.xz);
  // One twisted silk cord held in the outer seam, with a valley on each side.
  float seam=abs(sin(b))+.009*gather;
  float stitch=.79+.21*turning(176.*a+sin(b)*37.);
  float piping=(1.-smoothstep(.037,.086,seam))*smoothstep(.67,.71,radius);
  silk*=1.-.37*exp(-sq((seam-.08)/.054));
  silk=mix(silk,honey*stitch,piping*.72);
  float shadow=smoothstep(.002,.074,P.y)*(.16+.84*smoothstep(.51,.741,radius-.034*n.y));
  vec3 col=silk*(skylight()*(.39+.22*day+.17*facing+.36*sat(dot(n,normalize(vec3(-1.,1.,.54)))))
    +sunlightOnRim()*(.11+.4*day)*sat(dot(n,sunDir)));
  col+=sunlightOnRim()*(.065+.24*thread)*gleam;
  col*=shadow*(.96+.055*tucks+.035*gather+.08*grain());
  frag=vec4(finish(col),1.);
}`
const mallet=shared+`
uniform float tool,shown;
uniform sampler2D weather;
void main(){
  vec3 n=normalize(N),v=normalize(eye-P),refl=reflect(-v,n);
  float t=L.y,a=UV.x*2.*PI;
  float shine=lobe(refl,vec3(-1.,1.,.8),19.);
  float top=lobe(refl,sunDir,27.);
  float fres=pow(1.-sat(dot(n,v)),2.4);
  float diffuse=sat(dot(n,normalize(vec3(-1.,1.2,.72))));
  float edge=sat(dot(n,sunDir));
  vec3 sun=sunlightOnRim(),sky=skylight();
  vec3 lightOnStick=sky*(.36+.67*diffuse)+sun*(.13+.48*day)*edge;
  // The grain follows the turned handle. The end face cuts across it.
  vec2 st=vec2(.163+.39*t+.26*L.x,.39+.45*L.z+.11*L.x);
  vec3 woodTone=texture(wood,st).rgb;
  float rings=max(line(t-.79,.006),line(t-.811,.004));
  vec3 col=woodTone*vec3(1.21,1.2,1.13)*lightOnStick;
  col+=vec3(.29,.19,.11)*(shine*sky+top*sun)+sun*.062*line(t-.819,.003);
  col*=1.-.56*rings;
  // Vary the nap on the pad itself. No screen-space noise sliding over it
  // when the hand goes round the bowl.
  vec2 pad=vec2(t+L.x*.42,L.z+L.x*.31);
  float tufts=texture(hammer,pad*.8).b-.5;
  // The fine nap wraps around the shaft and closes over its end. Use a
  // different projection there, where a cylinder's UVs meet at one point.
  float side=smoothstep(.007,.037,t);
  vec2 endUV=L.xz/.7,sideUV=vec2(UV.x,t/.7);
  float fibre=mix(texture(hammer,endUV*3.).b,texture(hammer,sideUV*3.).b,side)-.5;
  float fleck=mix(texture(weather,endUV).r,texture(weather,sideUV).r,side)-.5;
  float stitch=line(t-.621+.0015*tufts,.005)*smoothstep(-.48,.08,sin(a*36.+t*88.));
  float crease=line(t-.635,.006);
  if(t<.654&&tool!=1.){
    float felt=step(1.5,tool);
    vec3 wrap=mix(vec3(.366,.089,.064),vec3(.75,.65,.54),felt);
    float nap=pow(1.-sat(dot(n,v)),2.)*(.16+.29*edge);
    col=wrap*(lightOnStick+.035)*(.97+.18*tufts+.22*fibre);
    col+=sun*(.055*shine+.065*top+nap)*mix(vec3(.69,.46,.32),vec3(.8,.77,.72),felt);
    col+=sky*(.14+.075*felt)*fleck;
    col=col*(1.-.38*crease)+honey*stitch*.42;
  }
  float trim=max(line(t-.73,.009),max(line(t-.755,.004),line(t-1.426,.023)));
  col=mix(col,honey*(lightOnStick+.55*shine+.52*top),trim);
  if(t>.654&&t<.692)col=honey*(lightOnStick*.88+1.18*shine+.84*top+.42*fres);
  col+=sky*fres*.105;
  float contactShade=mix(.3,1.,smoothstep(.001,.115,P.y));
  frag=vec4(finish(col)*contactShade,shown);
}`
const drops=shared+`
uniform float jet;
void main(){
  vec3 n=normalize(N),v=normalize(eye-P);
  vec3 refl=reflect(-v,n);
  float edge=pow(1.-sat(dot(n,v)),1.7);
  // The dark underside refracts the bronze. A droplet also carries a
  // bright image of the opening and a smaller, inverted one below it.
  float window=smoothstep(-.04,.38,refl.y);
  float sparkle=lobe(refl,sunDir,10.);
  float foot=sat(dot(n,normalize(vec3(-sunDir.x,-1.,-sunDir.z))));
  vec3 glassLight=mix(skylight(),vec3(1.),.44);
  vec3 c=mix(vec3(.052,.082,.092),tint*.182,day);
  c+=glassLight*(window*.97+sparkle*.92+edge*.64);
  c+=sunlightOnRim()*.84*pow(foot,7.);
  if(jet>.5){
    float fall=L.y+time*2.2;
    float side=dot(n,normalize(vec3(-v.z,0.,v.x)));
    float band=side+.13*sin(17.*fall+6.*side)+.062*sin(39.*fall);
    float light=line(band-.43,.13)+line(band+.69,.09)+.3*line(band+.28,.26);
    float glass=.08+.32*edge+.49*light+.08*sin(42.*fall);
    vec3 stream=mix(vec3(.23,.38,.51),vec3(.51,.44,.34),day);
    stream+=vec3(.68,.72,.81)*light+.62*edge;
    frag=vec4(finish(stream),sat(glass));
    return;
  }
  frag=vec4(finish(c),1.);
}`
const gliders=shared+`
uniform sampler2D layer;
uniform float shown;
void main(){
  if(texelFetch(layer,ivec2(gl_FragCoord.xy),0).a>.5)discard;
  frag=vec4(vec3(.105,.111,.145)+light*(.028+.10*day)*UV.x,shown);
}`
const canopy=shared+`
uniform sampler2D layer,bark,ficus;
in vec3 windowLight;
flat in float foliage;
void main(){
  // The roots are beyond the edge. The cached opaque terrace occludes them.
  if(texelFetch(layer,ivec2(gl_FragCoord.xy),0).a>.5)discard;
  vec3 n=normalize(N);
  vec3 view=normalize(eye-P);
  float direct=mix(windowLight.y,windowLight.z,smoothstep(.29,.82,sunDir.y));
  float open=windowLight.x;
  float moon=moonlit();
  float forward=pow(sat(-dot(view,sunDir)),6.);
  vec3 sky=skylight()*(.337+.59*day+.087*moon)*(.43+.64*open);
  vec3 key=mix(sunlightOnRim(),vec3(.416,.683,1.),moon)*(.18+.82*direct);
  vec3 color;
  float alpha=1.;
  if(foliage<.5){
    vec3 timber=texture(bark,UV).rgb;
    float bright=sat(dot(n,sunDir)+.19*(timber.r-.33));
    color=timber*(sky*(.31+.22*sat(n.y))+key*bright*(.22+.49*day));
    color+=key*.139*bright*sq(1.-abs(dot(n,view)));
  }else{
    vec3 albedo;
    float edge;
    if(foliage>1.5){
      float rib=abs(UV.x-.5),t=UV.y-2.;
      float veins=line(rib,.025)+.31*line(fract(6.*t-rib*1.6)-.5,.035);
      edge=smoothstep(.35,.5,rib);
      albedo=mix(vec3(.139,.279,.067),vec3(.443,.583,.128),t);
      albedo+=vec3(.119,.097,.044)*veins;
    }else{
      // Reject extrapolated coordinates at the very edge of an MSAA patch.
      vec4 leaves=texture(ficus,UV,-.38);
      vec4 neighbours=texture(ficus,UV,1.36);
      if(any(greaterThan(abs(UV-.5),vec2(.5))))discard;
      alpha=smoothstep(.23,.73,leaves.a);
      if(alpha<.06)discard;
      albedo=pigment(leaves);
      edge=sat(leaves.a-neighbours.a+.41*(1.-leaves.a));
    }
    float face=dot(n,view);
    float diffuse=dot(n,sunDir)*sign(face);
    float thin=smoothstep(.104,.61,luminance(albedo));
    float transmittance=(.19+.81*thin)*(.35+.65*forward)*sat(.43-.62*diffuse);
    float wax=pow(sat(dot(reflect(-sunDir,n),view)),14.);
    vec3 green=mix(albedo,vec3(luminance(albedo)),.237);
    green*=mix(vec3(.49,.73,1.18),vec3(1.,1.,.97),day);
    color=green*(sky*(.56+.214*abs(n.y))+key*(.113+.51*day)*sat(diffuse));
    color+=key*(mix(vec3(.311,.268,.064),vec3(.186,.248,.294),moon)*transmittance+
      (.067+.24*forward)*edge+.093*wax);
    color+=sky*(.12*sq(1.-abs(face))+.066*thin);
  }
  frag=vec4(color+vec3(.009,.013,.029),alpha);
}`
// Hand-printed panels. Fibres and the break in the ink stay attached
// to cloth coordinates even when the camera turns through the line.
const cotton=shared+`
uniform sampler2D weave;
vec3 blockPrint(vec2 uv,vec3 normal,vec2 footprint,float distant,out float alpha){
  alpha=1.;
  if(uv.y<0.)return vec3(.307,.214,.149)*(.48+.47*day)*skylight();
  float id=floor(uv.x);
  uv.x=fract(uv.x);
  vec2 q=vec2((fract(5.*uv.x)-.014)/.972,(uv.y-.01)/.98);
  float seed=hash(vec2(id,1.47))*6.283;
  float mip=log2(max(230.*footprint.x,385.*footprint.y));
  vec3 dye=textureLod(weave,uv,mip-.46).rgb;
  vec3 wash=textureLod(weave,uv,mip+1.36).rgb;
  vec3 n=normalize(normal+vec3(0.,0.,.00001));
  float direct=abs(dot(n,sunDir));
  float crease=17.*q.x+sin(4.*q.y+seed)+seed;
  float fold=sin(crease)*exp(-.16*sq(17.*footprint.x));
  vec2 cycles=vec2(173.,282.);
  float thread=sin(cycles.x*q.x)*sin(cycles.y*q.y)*exp(-.16*dot(cycles*footprint,cycles*footprint));
  // A shallow scallop and a local worn patch, with a few individual
  // warp threads. Keep the weave stable in material space at every scale.
  float edge=min(q.x,1.-q.x);
  float fibre=floor(q.x*71.);
  float wear=hash(vec2(fibre,id*17.71));
  float worn=exp(-sq((q.x-hash(vec2(id,8.6)))*12.));
  float trim=.979+.006*sin((8.+seed)*q.x+seed)+.004*sin(22.*q.x-3.*seed);
  trim-=(.004+.017*hash(vec2(2.7,id)))*worn;
  trim+=.008*(wear-.5)+.026*smoothstep(.94,1.,wear);
  float aa=clamp(.62*footprint.y,.001,.019);
  alpha=1.-smoothstep(trim-aa,trim+aa,q.y);
  if(alpha<.012)discard;
  float faded=smoothstep(.61,1.,q.y)+.6*(1.-smoothstep(.01,.069,edge));
  float ink=max(.0,luminance(wash-dye));
  vec3 flax=vec3(.85,.759,.603);
  vec3 pale=mix(dye,vec3(luminance(dye)),.22+.06*distant);
  vec3 fabric=mix(pale,flax,.062+.076*faded)-.78*ink;
  float top=smoothstep(0.,.105,q.y);
  float seam=.91+.09*smoothstep(.006,.026,edge);
  fabric*=seam*(.72+.28*top+.053*fold+.085*thread-.157*exp(-sq((q.y-.051)*100.)));
  fabric+=flax*.161*smoothstep(trim-.025,trim,q.y);
  // Warm transmitted light on the open weave and cooler light in folds.
  vec3 sky=skylight()*(.32+.43*day+.14*moonlit());
  vec3 sun=sunlightOnRim()*(.094+.38*day+.14*atSunset())*direct;
  sun+=skylight()*(.051+.117*day)*sq(n.x)+vec3(.06,.118,.184)*moonlit()*direct;
  return fabric*(sky+sun+skylight()*.112*abs(n.y))+.018*skylight();
}
`
const flags=cotton+`
void main(){
  float alpha;
  // Measure the continuous coordinates before wrapping the five prints.
  vec2 footprint=fwidth(UV)*vec2(5.,1.);
  vec3 dye=blockPrint(UV,N,footprint,0.,alpha);
  frag=vec4(dye,alpha);
}`
const votive=cotton+`
uniform sampler2D layer;
void main(){
  if(texelFetch(layer,ivec2(gl_FragCoord.xy),0).a>.5)discard;
  float alpha;
  // Subpixel triangles at the stupa. Use angular size instead of
  // derivatives after the terrace discard.
  vec3 pigment=blockPrint(UV,N,pixelCone*vec2(100.,66.),1.,alpha);
  if(alpha<.5)discard;
  frag=vec4(mix(pigment,skylight()*(.19+.55*day),.106),1.);
}`
const plane=shared+`
uniform vec4 seats[3];
uniform vec2 size;
uniform vec3 camera,right,down,forward;
// A low sun casts a longer, fainter shadow. Diffuse light from the sky
// keeps a compact contact shadow even if the ridge hides the sun.
vec2 castDirection(){
  return mix(-sunDir.xz/(.22+sunDir.y),vec2(.43,.28),studioLight);
}
`
const projectGround=`
  vec2 px=vec2(UV.x,1.-UV.y)*size;
  vec2 film=(px-camera.xy)/camera.z;
  vec3 ray=forward+film.x*right+film.y*down;
  float k=eye.y/max(.0001,-ray.y);
  vec2 p=eye.xz+k*ray.xz;
`
const shade=plane+atmosphere+`
uniform vec4 starts[3],ends[3];
uniform sampler2D layer;
uniform float lod;
void main(){
  vec4 surface=texture(layer,UV);
  ${projectGround}
  vec3 world=vec3(0.);
  if(surface.a<1.){
    world=landscape(ray,lod);
    if(surface.a==0.){frag=vec4(world,1.);return;}
  }
  float shadow=1.;
  for(int j=0;j<3;j++){
    vec4 a=starts[j],b=ends[j];
    if(a.w<=0.)continue;
    vec2 start=a.xy+castDirection()*a.z;
    vec2 end=b.xy+castDirection()*b.z;
    vec2 tangent=end-start;
    float u=sat(dot(tangent,p-start)/max(dot(tangent,tangent),.001));
    float ht=mix(a.z,b.z,u)/a.w;
    float dst=length(p-start-tangent*u)/a.w;
    vec2 axis=b.xy-a.xy;
    float at=sat(dot(axis,p-a.xy)/max(dot(axis,axis),.001));
    float beneath=length(p-mix(a.xy,b.xy,at))/a.w;
    float radius=mix(.111,.078,smoothstep(.36,.43,at));
    float gap=max(0.,mix(a.z,b.z,at)/a.w-radius);
    shadow*=1.-.83*exp(-gap*5.-sq(beneath/(radius*.88+gap*.44)));
    shadow*=1.-(.33+.29*day)*exp(-ht-sq(dst/(.116+ht*.32)));
  }
  // Dust caught in the shaft. An angular grid in world space keeps
  // it attached to the air as the eye turns. Only wind advances it.
  vec3 col=mix(world,surface.rgb*shadow,surface.a);
  float shaft=exp(-sq((ray.x-.39*ray.y+.546)*5.6));
  float strength=shaft*(day+.46*atSunset())*(1.-studioLight);
  if(strength>.012){
    vec2 field=vec2(ray.x+.014*sin(.42*wind+ray.y*11.),ray.y-.013*wind)*vec2(15.,12.);
    vec2 cell=floor(field);
    float id=hash(cell),drift=.25+.18*sin(2.*wind*id+cell.x);
    vec2 pos=vec2(.18+.61*hash(cell+8.)+.12*sin(wind*id+cell.x),.2+.61*id);
    float grain=exp(-dot(fract(field)-pos,fract(field)-pos)*(730.+4200.*id));
    col+=sunlightOnRim()*strength*(.011+grain*drift*smoothstep(.34,.89,id));
  }
  frag=vec4(col,1.);
}`
const deck=plane+`
uniform vec2 matSize,matCenter;
uniform float rear,side;
uniform sampler2D rug,weather;
float inset(vec2 p){
  // Quarter-circle joins between the back and sides of the sill.
  vec2 q=vec2(abs(p.x)-side,-p.y-rear)+4.;
  q.y+=3.54*(1.-smoothstep(0.,side-4.,abs(p.x)));
  return 4.-length(max(q,0.))-min(0.,max(q.x,q.y));
}
// A break in the canopy. Broad penumbras from overlapping branches move
// only with the direction of the light. Bake them with the static boards.
float clearing(vec2 p){
  vec2 axis=normalize(sunDir.xz);
  vec2 q=vec2(dot(p,vec2(-axis.y,axis.x)),dot(p,axis));
  vec2 st=q*vec2(1.,.58);
  float limbs=textureLod(weather,st*.008+vec2(.65,.3),.65).r;
  float leaves=textureLod(weather,st*.023+.41,.55).b;
  float gaps=textureLod(weather,st*.049,.5).g;
  float crown=smoothstep(.64,4.3,abs(q.x+.36)+.17*abs(q.y));
  float shade=smoothstep(.18,.79,limbs*.61+leaves*.43+gaps*.26+crown*.31-.17);
  return 1.-shade*(.17+.75*crown);
}
// Weathered deodar. The two samples straddle a fibre in the scan.
// Splits start at a knot or fastener and taper along the growth lines.
vec3 board(vec2 p,vec2 dx,vec2 dy,float sun,float glare){
  float row=(p.y+rear)*.83;
  row+=.034*sin(row*1.76)+.003*sin(2.82*p.x+row);
  float i=floor(row),t=fract(row);
  float variation=hash(vec2(i,4.));
  vec2 st=vec2(p.x*.142+5.3*variation,t*.217+hash(vec2(1.,i))*.78);
  vec2 du=dx*vec2(.142,.18),dv=dy*vec2(.142,.18);
  vec3 sampleA=textureGrad(cedar,st,du,dv).rgb;
  vec3 sampleB=textureGrad(cedar,st+vec2(.00053,.0018),du,dv).rgb;
  float brushed=luminance(sampleA)-luminance(sampleB);
  float width=clamp(.46*(abs(dx.y)+abs(dy.y)),.001,.085);
  float dist=min(t,1.-t);
  float gap=1.-smoothstep(.001-width,.006+width,dist);
  float edge=exp(-abs(t-.017)*95.)/(1.+32.*width);
  float bevel=1.+(.146+.13*sun)*edge-.24*exp(-dist*52./(1.+18.*width))-.48*gap;
  vec2 id=vec2(floor((p.x+.26)/3.04),floor(row+.5));
  float seed=hash(id.yx+vec2(.83,4.8));
  float u=mod(p.x+.26,3.04)-1.52+.065*(seed-.5);
  float v=dist-.084-.043*variation;
  float peg=length(vec2(u,v));
  float dowel=1.-smoothstep(.011,.024+width,peg);
  float run=abs(u-.11+variation*.22)/(.28+seed*.85);
  float path=v-.013*sin(7.5*u+i)-.014*u+.003*sin(43.*u)+.021*brushed;
  float cut=sat(1.-run*run)*(.5+.5*seed);
  float fissure=exp(-abs(path)/(.003+width*.46))*cut*min(1.,.008/width);
  // Dry fibres scatter the sky. No polished track under the sun.
  vec3 grey=vec3(luminance(sampleA))*vec3(1.06,1.01,.95);
  float bleach=textureLod(weather,st*.29,.35).r;
  vec3 timber=mix(sampleA,grey,.12+.39*bleach);
  timber=(timber+.245*brushed+.026*(bleach-.5))*(1.067-.145*variation);
  vec3 fill=skylight()*(.367+.39*day+.2*moonlit()+.039*bleach);
  vec3 key=sunlightOnRim()*(.125+.26*day+.15*atSunset())*sun;
  vec3 color=timber*(fill+key);
  color+=glare*skylight()*(.025+.036*sun+.08*brushed);
  color+=key*.018*glare*(1.+3.*brushed);
  color+=skylight()*.022*exp(-abs(peg-.029)*102.)*(.37+day);
  return color*bevel*(1.-.49*dowel)*(1.-.6*fissure);
}
// A khaden and a longer runner from the same woven panel. Preserve
// the width of the knotted border. Repeat the field and the long bands
// in mirrored pairs, without pulling the corner motifs along the warp.
vec2 weave(vec2 p){
  return p+vec2(.009*sin(3.7*p.y)+.0032*sin(11.2*p.y+.3),
    .007*sin(2.6*p.x)+.0047*sin(5.9*p.x+1.3)+.0019*sin(17.1*p.x));
}
float selvedge(vec2 p,vec2 span){
  vec2 edge=abs(p)-span;
  vec2 corner=max(edge+.031,0.);
  return length(corner)+min(0.,max(edge.x,edge.y)+.031)-.031;
}
vec3 khaden(vec2 d,vec2 span,vec2 du,vec2 dv,float hem,float sun){
  float unit=clamp(span.y/1.49,.81,1.);
  float band=.287*unit;
  float pairs=floor(.5*(span.x-band)/(1.943*unit));
  float mirror=d.x*(.5+pairs)/(span.x-band)+.5+pairs;
  float along=mix(.065,.935,1.-abs(2.*fract(mirror*.5)-1.));
  float longScale=(.5+pairs)*.87/(span.x-band);
  if(abs(d.x)>span.x-band){
    along=.5+sign(d.x)*(.435+.065*sat((abs(d.x)-span.x+band)/band));
    longScale=.065/band;
  }
  vec2 st=vec2(.011+.978*along,.5+clamp(.494*d.y/span.y,-.494,.494));
  vec2 scale=vec2(.978*longScale,.494/span.y);
  vec3 pile=textureGrad(rug,st,du*scale,dv*scale).rgb;
  vec3 wool=textureGrad(hammer,d*.69,du*.69,dv*.69).rgb;
  vec3 faded=textureLod(weather,d*vec2(.077,.37),.6).rgb;
  // The old madder field has bleached in streaks across the weft.
  // Let the scan keep its charcoal and ochre knots, including the wear.
  float value=luminance(pile);
  float field=smoothstep(.183,.319,-hem/unit);
  float red=smoothstep(.045,.17,pile.r-pile.g)*field;
  vec3 dye=mix(vec3(.94,.94,.986),vec3(.982,.894,.948),red);
  vec3 indigo=vec3(.76,.988,1.1);
  dye=mix(dye,indigo,(1.-field)*(1.-smoothstep(.19,.36,value)));
  float abrash=(faded.r-.5)*.135+(faded.g-.5)*.08;
  vec3 fibre=pile*dye*(1.+abrash);
  fibre=mix(fibre,vec3(.621,.475,.352),.073*smoothstep(.21,.86,faded.b+.21*wool.g));
  // The short looped pile and the overcast edge catch soft, diffuse light.
  float width=length(du)+length(dv);
  float knot=sin(358.*d.x+.84*sin(62.*d.y))*sin(418.*d.y);
  float thread=sin(491.*(d.x+d.y)-.88*sin(181.*d.x));
  float hemstitch=exp(-sq((hem+.015)/.011));
  float detail=exp(-sq(width*41.));
  fibre*=.992+.235*(wool.b-.5)+.081*knot*detail+.066*grain();
  fibre*=1.-.51*smoothstep(-.022,.004,hem)+hemstitch*(.17+.26*thread*detail);
  vec3 fill=skylight()*(.49+.38*day+.135*moonlit());
  vec3 key=sunlightOnRim()*(.17+.27*day+.12*atSunset())*sun;
  return fibre*(fill+key);
}
// Exposed ends of the warp sit on the floor, tied in uneven bunches.
// Return premultiplied coverage so distant threads resolve to soft wool.
vec4 fringe(vec2 q,vec2 span,float aa,float sun){
  float x=abs(q.x)-span.x;
  if(x<-.025||x>.24||abs(q.y)>span.y+.04)return vec4(0.);
  float t=(q.y+.007*sin(17.*q.y+5.*x)+.006*sin(30.*x+22.*q.y)*sat(9.*x))*29.;
  float i=floor(t),seed=hash(vec2(i,sign(q.x)));
  float z=fract(t)-.5;
  float h=.052+.088*seed+.018*sin(31.*i)+.017*cos(19.*z+i);
  float w=max(.032,aa*18.);
  float bunch=1.-smoothstep(.30-w,.426+w,abs(z)+.083*sin(56.*x+i));
  float tail=(1.-smoothstep(h-.026-aa,h+aa,x))*bunch*
    (1.-smoothstep(span.y-.033,span.y+.012,abs(q.y)));
  float fur=.77+.19*sin(21.*z+5.*i)*exp(-sq(42.*aa));
  vec3 twine=mix(vec3(.245,.149,.101),vec3(.568,.411,.284),seed);
  twine*=skylight()*(.5+.39*day+.13*moonlit())+sunlightOnRim()*(.13+.24*day)*sun;
  twine*=.8+.19*cos((x-.043)*83.)*exp(-sq((x-.029)*24.))+.33*seed;
  return vec4(twine,tail*fur);
}
void main(){
  ${projectGround}
  // Top of textile at y=0. The floor lies a pile's thickness below.
  vec2 travel=ray.xz/max(.0001,-ray.y);
  vec2 floorP=p+.037*travel;
  vec2 dx=dFdx(floorP),dy=dFdy(floorP);
  // The sill marks the edge of the veranda. Intersect both its upper
  // plane and inner face so the thickness is visible at grazing angles.
  vec2 sillP=floorP-.164*travel;
  float edge=inset(sillP);
  float floorEdge=inset(floorP);
  float edgeAA=clamp(.5*fwidth(edge),.002,.094);
  float mask=studioLight>.5?1.:smoothstep(-edgeAA,edgeAA,edge);
  bool outside=studioLight<.5;
  if(outside&&(ray.y>=0.||mask==0.)){frag=vec4(0.);return;}
  float shadow=1.,bounce=0.,shade=0.;
  vec2 axis=castDirection();
  float rim=1.e9;
  for(int j=0;j<3;j++){
    vec4 seat=seats[j];
    if(seat.z<=0.)continue;
    vec2 d=(p-seat.xy)/seat.z;
    float r=length(d);
    rim=min(rim,r);
    shadow*=smoothstep(.48,.815,r)*(1.-.66*exp(-1.38*dot(d,d)));
    float along=clamp(dot(d,axis)/dot(axis,axis),.18,.89);
    float penumbra=.045+(.25+.22*(1.-day))*along;
    float reach=mix(.71,1.,smoothstep(.17,.73,along));
    float distance=length(d-axis*along)-reach;
    shade=max(shade,1.-smoothstep(-penumbra,penumbra,distance));
    bounce+=.067*exp(-6.1*abs(r-.85));
  }
  vec3 umber=vec3(.018,.012,.016);
  if(studioLight>.5){
    // A soft reflection on the dark surround, just above the floor.
    vec3 d=normalize(ray);
    float arch=exp(-sq((d.x+.195)*2.75)-sq((d.y+.089)*4.2));
    umber+=vec3(.129,.055,.017)*arch*(.92+.18*grain());
    if(ray.y>=0.||rim>6.){frag=vec4(umber,1.);return;}
  }
  mat2 loom=matSize.x>=matSize.y?mat2(1.):mat2(0.,-1.,1.,0.);
  vec2 cloth=weave(loom*(p-matCenter)),span=abs(loom*matSize);
  float hem=selvedge(cloth,span);
  vec2 du=loom*dx,dv=loom*dy;
  float aa=clamp(.41*(length(du)+length(dv)),.0008,.038);
  float border=1.-smoothstep(-aa,aa,hem);
  float open=clearing(p);
  float dappling=textureLod(weather,p*vec2(.074,.06),.8).b;
  vec2 beamNormal=normalize(vec2(-sunDir.z,sunDir.x));
  float opening=exp(-sq((dot(p,beamNormal)+1.32)*.48));
  float sun=(.19+.65*open+.54*opening)*(.69+.56*dappling)*(1.-shade);
  vec3 color=vec3(0.);
  if(hem<.037*length(travel)+aa)color=khaden(cloth,span,du,dv,hem,sun);
  if(outside){
    if(border<1.){
      float grazing=sq(1.+normalize(ray).y);
      vec3 timber=board(floorP,dx,dy,sun,grazing*(.49+.51*day));
      vec2 base=weave(loom*(floorP-matCenter));
      float edgeLength=selvedge(base,span);
      float face=1.-smoothstep(-aa,aa,edgeLength);
      vec3 sideColor=color*mix(.48,.16,smoothstep(-.029,.002,edgeLength));
      timber*=1.-.72*exp(-max(0.,edgeLength)*26.);
      vec4 yarn=fringe(base,span,aa,sun);
      timber=mix(timber*(1.-.39*yarn.a),yarn.rgb,yarn.a);
      float beam=1.-smoothstep(.68-edgeAA,.68+edgeAA,floorEdge);
      timber*=1.-.54*exp(-max(0.,floorEdge-.68)*6.4);
      if(beam>0.){
        float face=smoothstep(.68-edgeAA,.68+edgeAA,edge);
        float v=sat((edge-.68)/max(.001,edge-floorEdge));
        vec2 hit=mix(sillP,floorP,v);
        vec2 corner=vec2(abs(hit.x)-side,-hit.y-rear)+4.;
        float along=abs(hit.x);
        if(corner.x>0.)along=side-4.+4.*atan(corner.x,max(0.,corner.y))-min(0.,corner.y);
        // Run the grain continuously around both radiused corners.
        vec2 st=vec2(sign(hit.x)*along*.157+.7,.38+.237*min(edge,.68)+v*.057);
        vec3 sill=textureLod(cedar,st,1.15).rgb;
        sill*=skylight()*(.37+.27*day+.14*moonlit())+sunlightOnRim()*(.09+sun*.27*day);
        // Round the sunward shoulder, then drop into the warm inner face.
        float bevel=smoothstep(.61-edgeAA,.713+edgeAA,edge);
        sill*=mix(1.,.72-.27*v,bevel);
        float lip=exp(-sq((edge-.638)/(.038+edgeAA)));
        sill+=sunlightOnRim()*(.106*lip+.083*exp(-max(0.,edge)*16.))*(.35+.65*open);
        sill*=1.-.23*face*smoothstep(.79,.98,v);
        timber=mix(timber,sill,beam);
      }
      color=mix(mix(timber,sideColor,face),color,border);
    }
    float exposure=1.-.36*smoothstep(2.,side*.8,abs(p.x))-.18*smoothstep(1.,5.2,p.y);
    color=color*exposure*(1.-.24*shade)+sunlightOnRim()*bounce*(.18+color.r);
  }else{
    float pool=exp(-sq(rim*.57));
    umber+=vec3(.138,.054,.018)*pool;
    color=mix(umber,color*vec3(1.4,.685,.412)*pool,border*.86);
    shadow*=1.-.56*shade;
  }
  frag=vec4(finish(color*shadow),mask);
}`
const surface=vertex.replace('precision highp float;', '#define SURFACE\nprecision highp float;')
const particles=vertex.replace('precision highp float;', '#define PARTICLES\nprecision highp float;')
const branches=vertex.replace('precision highp float;', '#define LEAVES\nprecision highp float;')
const flight=vertex.replace('precision highp float;', '#define FLIGHT\nprecision highp float;')
const pennant=vertex.replace('precision highp float;', '#define PENNANT\nprecision highp float;')
return {vertex,flight,gliders,branches,canopy,surface,particles,metal,liquid,mallet,fabric,drops,deck,shade,flags,matte,votive,pennant,far,blend}
})()
