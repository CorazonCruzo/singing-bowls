// GLSL ES 3.0. Object space is measured in bowl radii. The lighting rig is
// fixed to the terrace, while the observer, the striker and the surface move.
const shaders = (() => {
// Numbers that water.js and the shaders share are written into the source.
const num=v=>/[.e]/.test(v=String(+v.toFixed(6)))?v:v+'.'
const nums=list=>`vec${list.length}(${list.map(num).join()})`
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
uniform vec4 lace[${orders.length}];
struct Ripples{
  vec4 x,z,xx,zz,xz,qxx,qzz,qxz;
  float rough,power;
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
// WKB radial action ∫ sqrt(k²-m²/r²) dr. Below the turning radius
// a high angular order is evanescent. Fade the ray before it reaches it.
float action(float kr,float m){
  return sqrt(max(0.,kr*kr-m*m))-m*acos(min(1.,m/max(.001,kr)));
}
void train(vec4 spec,float a,float r,vec2 radial,vec4 foot,
           float size,float incoming,vec4 pace,inout Ripples w){
  float k=spec.x,depth=(1.-r)*wetRadius;
  if(incoming>.00025){
    // Four equidistant exposures of the wall wave. Only its envelope
    // travels between frames. At the focus continue with three crossing
    // wave trains in the frame of the initial excitation, regular even at r=0.
    vec4 co=vec4(1.,0.,-1.,0.),si=vec4(0.,1.,0.,-1.);
    float radialPart=smoothstep(.10,.57,r);
    if(radialPart>0.)wave(-radial,spec.y,incoming*radialPart,spec.y*depth,foot,co,si,w);
    if(radialPart<1.){
      float sizeAt=.57735*incoming*sqrt(1.-radialPart*radialPart);
      for(int i=0;i<3;i++){
        float bearing=spec.w+float(i)*2.0943951;
        vec2 dir=vec2(cos(bearing),sin(bearing));
        float path=wetRadius*r*dot(dir,radial);
        wave(dir,spec.y,sizeAt,spec.y*path+float(i)*1.4,foot,co,si,w);
      }
    }
  }
  if(size<.00025)return;
  float wall=k*wetRadius,kr=wall*r,m=spec.z;
  float across=m/max(.001,kr),inward=sqrt(max(0.,1.-across*across));
  float crossShare=smoothstep(m,m+3.,kr);
  // The two incident directions and their reflected partners stand together.
  // m is integral, so there is no seam. The radial family continues inside.
  vec4 zero=vec4(0.);
  wave(-radial,k,size*sqrt(2.-1.7*crossShare*crossShare),k*depth,foot,pace,zero,w);
  if(crossShare>0.){
    vec2 tangent=vec2(-radial.y,radial.x)*across;
    float run=action(kr,m)-action(wall,m),arc=m*(a-spec.w);
    float weight=.921954*size*crossShare;
    wave(inward*radial+tangent,k,weight,run+arc,foot,pace,zero,w);
    wave(inward*radial-tangent,k,weight,run-arc,foot,pace,zero,w);
  }
}
Ripples ripplesAt(vec2 p,vec4 foot){
  vec4 z=vec4(0.);
  Ripples w=Ripples(z,z,z,z,z,z,z,z,0.,0.);
  float rho=length(p),r=min(1.,rho/wetRadius),a=rho>0.?atan(p.y,p.x):0.;
  vec2 radial=p/max(.00001,rho);
  vec2 uv;
${orders.map((n,j)=>`  uv=vec2(${num(n/Math.PI)}*a+${num(.5/fanChart.sector)},(${num(j*fanChart.rows+.5)}+r*${num(fanChart.rows-1)})/${num(2*fanChart.rows*orders.length)});
  train(lace[${j}],a,r,radial,foot,${num(steepness[j])}*textureLod(fans,uv,0.).r,
    textureLod(fans,uv+vec2(0.,.5),0.).r,${nums(moments()[j])},w);`).join('\n')}
  return w;
}
// Average a local family of lenses over one common wavelength. Every
// offset sees the same denominator, including mixed waves and thin films.
const vec2 turns[8]=vec2[8](${offsets.map(nums).join()});
float lens(Ripples w,vec3 slow,float focus){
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
uniform float time, jet;
uniform vec4 spray[${swarm}];
uniform vec3 fling[${swarm}];
#endif
#ifdef SURFACE
uniform float wetRadius;
${swell}
#endif
#ifdef LEAVES
layout(location=3) in vec3 joint;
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
  float gust=.42*wind-.052*seed-.21*hem;
  float swing=.037+air*(.152+.081*sin(2.43*gust)+.036*sin(5.05*gust+.81*seed));
  swing+=.042*hem*sin(8.4*gust+seed*.4+4.*fract(5.*uv.x));
  vec3 away=normalize(vec3(L.x,0.,L.z));
  vec3 across=vec3(-away.z,0.,away.x);
  vec3 slope=vec3(0.,-cos(swing),0.)+(away-.34*across)*sin(swing);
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
  foliage=step(0.,uv.y);
  if(foliage>.5){
    float curl=wave-.15*(1.-uv.y);
    float phase=dot(joint,vec3(1.32,2.455,.624));
    float tremor=sin(6.2*curl+phase)+.41*sin(9.48*curl+.6*phase);
    float angle=.117*pressure+(.004+.019*air)*tremor;
    vec3 axis=normalize(vec3(.824,.38*sin(phase),.568));
    point=joint+bend(L-joint,axis,angle);
    N=mat3(model)*bend(normal,axis,angle);
  }
  P=(model*vec4(point+shift,1.)).xyz;
#endif
#ifdef SURFACE
  P.y+=pondAt(P.xz).x;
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
    // The eye sees a flying drop drawn out along its way.
    P=drop.xyz+drop.w*position+.5*fling[gl_InstanceID]*dot(position,normalize(fling[gl_InstanceID]+1e-5));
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
uniform float day,studioLight,time,energy,phase,water,wetRadius,flow,quality,place;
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
// The hours flow into each other, so every grade has a weight. At the five
// named hours of scene.js exactly one of them is 1.
float atDusk(){return smoothstep(.5,1.,twilight);}
float atSunset(){return smoothstep(0.,.5,twilight)-atDusk();}
// Stars and the cold light on the snow begin after sunset. The deep night,
// with the moon behind the lake, comes only after dusk.
float starlight(){return 1.-smoothstep(.23,.46,day);}
float moonlit(){return (1.-smoothstep(0.,.23,day))*(1.-studioLight);}
// Cloth and wood next to the bowl lose the lamp together with it.
vec3 nightly(){return mix(vec3(1.),vec3(.66,.77,.97),moonlit());}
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
  if(corner||!inGrid)return line(abs(min(dH,dV)-w),bw);
  float eH=line(abs(dH-w),bw),eV=line(abs(dV-w),bw);
  float maskH=smoothstep(w+.02,w+.065,dH),maskV=smoothstep(w+.02,w+.065,dV);
  return mod(ix+iy,2.)<.5?max(eH,eV*maskH):max(eV,eH*maskV);
}
float moonPattern(vec2 p){
  // Crescent moon with a four-pointed star and tiny companion stars.
  float dOut=length(p-vec2(.006,.004))-.235;
  float dIn=.194-length(p-vec2(.080,-.042));
  float dMoon=max(dOut,dIn);
  float crescent=line(dMoon,.0045);
  crescent=max(crescent,smoothstep(.003,-.004,dMoon)*line(dMoon+.018,.0023));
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
const metal=shared+`
void main(){
  vec3 v=normalize(eye-P),n=normalize(N);
  float inside=step(.49,UV.y);
  float z=P.y, r=length(P.xz), rim=smoothstep(.967,.998,z);
  vec3 horiz=normalize(vec3(P.z,.0001,-P.x));
  vec3 slope=cross(n,horiz);
  
  vec2 cell=vec2(UV.x*5.,(z+r*.72)*.84);

  vec2 base=r<.58?P.xz*.84:cell;
  vec4 micro=texture(hammer,base);
  vec4 marks=texture(hammer,base*2.+.17);
  vec3 detail=texture(hammer,base*5.32).rgb;
  float coarse=texture(hammer,base*.23).b;
  vec3 alloy=materialTile(vec2(4.*UV.x,1.02*z+.45*r),0.);
  float dapples=dot(alloy,vec3(.4,.5,.1))-.5;
  float stripe=line(z-.868,.002)+line(z-.883,.002)+line(z-.899,.002)+line(z-.408,.002);
  float grooves=sin(340.*(z+r*.25))*.44+sin(611.*z)*.37;
  float etch=engraving(P.xz)*(1.-smoothstep(.33,.41,r))*inside;
  float surf=mix(.108,.022,rim)*mix(.79,1.,smoothstep(.35,.65,r));
  vec2 wear=(micro.xy-.5)+.42*(marks.xy-.5)+.16*(detail.xy-.5);
  n=normalize(n+surf*(horiz*wear.x+slope*wear.y)+slope*(.012*grooves+.032*stripe));
  vec3 refl=reflect(-v,n);
  float fres=pow(1.-sat(dot(n,v)),3.);
  vec3 key=normalize(vec3(-.85,.94,.48));
  vec3 accent=normalize(mix(sunDir,vec3(.84,.52,-.48),studioLight));
  float patina=.70+.21*micro.b+.13*marks.b+.19*(coarse-.46)+.80*dapples+.018*grooves;
  float ao=mix(.45+.55*smoothstep(.18,.68,z),.52+.48*smoothstep(.28,.98,z),inside);
  float sun=sat(dot(key,n));
  // At night nobody holds a lamp in front of the bowl. The wide sky lights
  // the near wall from the same side, cool and without hot spots, and the
  // moon behind the lake draws the lip.
  float moon=moonlit(),lit=1.-moon;
  vec3 keyTint=mix(vec3(1.),vec3(.78,.83,.93),moon);
  float diffuse=.127+.094*n.y+.20*sun+.055*sat(dot(accent,n))+.04*day;
  // Broad reflected sky and floor light keep the hammering visible
  // without pin lights breaking into spots as the eye moves.
  float flash=.86*lobe(refl,key,5.)+.22*lobe(refl,vec3(-.74,.12,.55),7.);
  float rib=.78*lobe(refl,vec3(.85,.45,.38),7.);
  float back=.86*lobe(refl,vec3(.55,.85,-.75),5.);
  float softbox=.82*lobe(refl,vec3(-.72,.78,-.62),8.);
  float hot=.64*lit*lobe(refl,key,32.)+.88*lobe(refl,accent,72.);
  float edge=lobe(refl,vec3(-.2,.65,-1.),18.);
  float slit=pow(sat(1.-abs(refl.y-.055)),11.);
  float lower=pow(sat(1.-abs(refl.y+.55)),6.);
  // Soft at night, or the lamps of the village would scratch the wall.
  vec3 env=skyLight(clamp(vec2(.50+refl.x*.47,.56-refl.y*.78),.01,.99),3.25+2.*moon);
  vec3 bronze=tint*mix(vec3(.8,.55,.38),vec3(1.,.86,.77),sat(patina+rim*.25));
  vec3 c=bronze*keyTint*(diffuse+flash*mix(.56,.40,moon)+rib*mix(.39,.27,moon)+back*mix(.37,.30,moon)+softbox*mix(.55,.38,moon)+lower*.18+slit*.25);
  c+=env*vec3(.68,.57,.45)*(.38+.31*inside)*(1.-studioLight)*(1.+.25*moon);
  c+=mix(pearl,honey,day)*edge*.46;
  c+=mix(vec3(1.,.89,.72),vec3(.72,.83,1.),moon)*(hot*.77+.14*fres+.14*rim);
  c+=(.10+.30*inside)*bronze*sat(dot(n,normalize(vec3(.42,-.08,-.65))))*sat(z);
  c*=ao*(patina+.065*rim+.015*(detail.b-.5));
  vec3 facing=normalize(vec3(-.49,-.67,.53));
  float lamp=lobe(refl,facing,13.)+.44*lobe(refl,vec3(.69,-.55,.41),21.);
  c+=(bronze*keyTint*lamp*patina*(.42+.45*sat(z))+.18*honey*sq(lamp)*lit)*mix(1.,.3,moon);
  c+=rim*(.16+.24*sun+flash*.25)*bronze*keyTint;
  if(moon>0.){
    // Backlight: a broad glint along the lip and a thin edge on both flanks.
    float grazing=pow(1.-sat(dot(n,v)),2.)*sat(.35+dot(n,normalize(sunDir)));
    // Bronze lends its colour even to moonlight.
    c+=moon*mix(vec3(.70,.84,1.12),bronze*1.15,.36)*(rim*(.62*lobe(refl,sunDir,9.)+.55*lobe(refl,sunDir,60.))+.30*grazing*(1.-inside)+.10*rim);
  }
  c*=mix(vec3(1.),light,.43);
  c*=1.-stripe*.52-etch*.65;
  c*=mix(1.,.56+.24*day,inside*(1.-smoothstep(water-.01,water+.015,z)));
  float shadow=segment(P,tip,handle);
  float reflected=segment(P+refl*min(shadow,1.6),tip,handle);
  c*=1.-.56*(1.-smoothstep(.089,.24,shadow))-.31*(1.-smoothstep(.08,.18,reflected));
  c+=vec3(.48,.62,.8)*fres*.23;
  // The lip shimmers at the crests of the standing wave and under the pad.
  float bearing=atan(P.z,P.x);
  float crest=dot(sway,vec3(.2,cos(4.*bearing),sin(4.*bearing)));
  float pad=contact*exp(-14.*(1.-cos(bearing-atan(tip.z,tip.x))));
  c+=energy*(crest*(.75+.25*sin(phase*2.))+.6*pad)*vec3(.12,.085,.04)*rim;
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
vec2 vistaUV(float az,float alt){
  // Most of the rows go to the range. The dome above it is smooth.
  return vec2(az/(2.*PI)+.5,alt<.56?(alt+.36)*.9565:.88+(alt-.56)*.1187);
}
vec2 forestUV(float az,float alt){
  return vec2(.5+sign(az)*(abs(az)-.25)/2.7,(alt+.38)/.74);
}
// Bearing from the tip of the wooded promontory, and how far below the
// horizon its shore lies there. The near end of the shore is lower.
float inland(float az){
  return abs(az)-mix(az>0.?.484:.396,az>0.?.068:.166,valley);
}
float shore(float side){
  return .007+.113*smoothstep(.0,.53,side)+.26*smoothstep(.59,1.01,side);
}
`
const far=shared+chart+`
uniform sampler2D ridge,spurs;
uniform float slopes,lod;
vec3 skyDome(vec3 d,float altitude){
  vec3 top=skyLight(vec2(.51,.036),6.);
  float low=1.-smoothstep(-.08,.46,altitude);
  vec3 mist=mix(vec3(.18,.25,.36),vec3(.82,.887,.95),day);
  float gold=1.-smoothstep(.11,.33,abs(day-.576));
  float glow=gold*.85;
  if(valley>.5)glow*=1.-.62*smoothstep(-.47,.84,d.x);
  mist=mix(mist,vec3(.943,.743,.613),glow);
  vec3 dome=mix(top,top*vec3(.37,.53,.76),smoothstep(.18,1.34,altitude));
  dome=mix(dome,mist,low);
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
  float s=(angle-.469)/3.66;
  vec2 coord=vec2(az>0.?s:1.-s,.634-altitude/.72);
  vec4 range=textureLod(ridge,clamp(coord,.001,.999),max(0.,lod-.63));
  vec3 rock=pigment(range);
  float snow=smoothstep(.42,.79,luminance(rock));
  vec3 tone=mix(vec3(.099,.207,.384),vec3(1.04,1.07,1.06),day);
  vec3 hills=rock*tone;
  hills+=rock*gold*vec3(.45,.147,.052)*(.46+snow);
  hills+=vec3(.097,.044,.059)*gold;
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
  return vec4(mix(dome,mix(hills,dome,.165),cover),1.-cover);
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
    // The path around the stupa passes in front of the village. Follow
    // the wooded crest all the way back down behind the monastery.
    uv.x=.5+sign(az)*min(.8*side-.144,.94-.8*side);
    uv.y=.622-alt/.608-.17*(1.-smoothstep(.15,.66,side))-.1*smoothstep(.75,1.,side);
  }
  vec4 land=textureGrad(spurs,clamp(uv,.001,.999),dFdx(uv),dFdy(uv));
  float mask=land.a;
  float sun=1.-smoothstep(.11,.33,abs(day-.576));
  vec3 c=pigment(land);
  vec3 dusky=vec3(.064,.051,.094)+luminance(c)*vec3(.39,.382,.40);
  c=c*mix(vec3(.114,.195,.27),vec3(.86,.97,.934),day);
  c+=mix(vec3(.02,.034,.059),vec3(.032,.066,.08),day);
  c=mix(c,dusky,(.88-.58*valley)*sun);
  c+=valley*vec3(.102,.054,.025)*sun;
  c=mix(c,mix(vec3(.083,.118,.18),vec3(.44,.575,.67),day),.11+.16*max(0.,1.-side*2.3));
  if(valley>.5)mask*=smoothstep(.228,.305,side)*(1.-smoothstep(.93,1.01,side));
  else mask*=smoothstep(.0,.034,side)*(1.-smoothstep(.87,1.02,side));
  return vec4(c*mask,mask);
}
void main(){
  if(slopes>.5){
    float s=UV.x-.5;
    frag=woods((s<0.?-1.:1.)*(.25+2.7*abs(s)),UV.y*.74-.38);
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
uniform sampler2D gompa,chorten,weather,lamps,vista,forest;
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
vec3 stars(vec3 d,float altitude){
  float night=starlight();
  if(night<=0.||altitude<.18)return vec3(0.);
  vec3 cell=d*212.;
  float star=hash(floor(cell.xy)+floor(cell.z)*vec2(.31,.97));
  vec3 local=fract(cell)-.5;
  float shine=exp(-dot(local,local)*31.);
  return vec3(shine*smoothstep(.977,1.,star)*.7*smoothstep(.18,.46,altitude)*night);
}
// Two additional ridges with irregular alpha silhouettes. The near slopes
// are on finite cylinders. Evaluate the intersection from the actual eye,
// not from the neck or the optical axis.
uniform float chortenSpan,chortenStart;
vec3 hillside(vec3 col,vec3 d,float az,float bias){
  float start=az>0.?.41:chortenStart;
  if(abs(az)<start || d.y>.55)return col;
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
  vec2 uv=vec2(u,clamp(v,.001,.999));
  vec4 bank=az>0.?textureLod(gompa,uv,bias):textureLod(chorten,vec2(1.-uv.x,uv.y),bias);
  // Beyond the foot of the photograph continue with the undergrowth.
  // Never magnify the last scanline into vertical bands above the sill.
  if(v>.975){
    vec2 foliageUV=vec2(.04+.26*abs(fract(1.1*bearing)*2.-1.),.79+.205*abs(fract(2.6*v+.04*sin(bearing*9.))*2.-1.));
    bank=mix(bank,textureLod(chorten,foliageUV,bias),smoothstep(.975,.998,v));
  }
  vec3 base=pigment(bank),c=base;
  float brightness=luminance(c);
  float gold=1.-smoothstep(.09,.33,abs(day-.57));
  vec3 shade=mix(vec3(.125,.216,.354),vec3(.93,1.,1.03),day);
  c=mix(c,vec3(brightness),.11+gold*.21)*shade;
  c+=base*gold*vec3(.36,.113,.052)*(.19+brightness);
  c+=mix(vec3(.011,.02,.046),vec3(.043,.059,.082),day);
  c+=gold*vec3(.045,.014,.014);
  float heat=1.-smoothstep(.14,.65,day);
  if(az>0. && heat>0.){
    vec2 pane=(uv*vec2(2172.,724.)-vec2(512.,320.))/vec2(768.,256.);
    if(all(lessThan(abs(pane-.5),vec2(.5)))){
      float flame=.975+.018*sin(2.73*wind+u*115.)+.007*sin(4.91*wind+v*40.);
      vec2 lit=textureLod(lamps,pane,bias).rg;
      float soft=textureLod(lamps,pane,max(3.6,bias)).g;
      vec3 ember=vec3(1.,.54,.196)*lit.r+.084*vec3(1.,.42,.14)*lit.g;
      c+=heat*flame*(ember+soft*vec3(.121,.045,.013));
    }
  }
  return mix(col,c,bank.a*smoothstep(0.,.034,u));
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
  vec2 source=vec2(u,.704+1.55*min(.174,dep));
  vec3 bed=skyLight(source,bias+.95);
  vec2 mirror=vec2(.5+atan(reflected.x,-reflected.z)/1.54,.701-max(.0,reflected.y)*1.74);
  vec3 reflection=skyLight(clamp(mirror,.002,.998),bias+2.45);
  vec3 waterTint=mix(vec3(.037,.09,.175),vec3(.036,.29,.335),day);
  vec3 lakeColor=mix(bed,waterTint,mix(.19,1.,smoothstep(.14,.174,dep)));
  float fres=pow(1.-sat(dot(-d,normal)),5.);
  lakeColor=mix(lakeColor,reflection,(.15+.29*fres)*nearWater);
  lakeColor*=1.+clamp(slope.y*10.+swell.y*.15,-.24,.32);
  float streak=exp(-sq((mirror.x-.361)/(.005+.104*dep)));
  float glitter=smoothstep(.003,.039,slope.y+.01*chop.x);
  vec3 shine=mix(vec3(.64,.792,1.),vec3(1.,.724,.404),smoothstep(.28,.44,day));
  lakeColor+=shine*(.15+.76*glitter)*streak*(1.-smoothstep(.72,1.,day))*nearWater;
  lakeColor+=shine*.085*glitter*nearWater;
  return lakeColor;
}
// The wooded slopes over the distance and, upside down with small ripples,
// in the lake at their foot.
vec3 headland(vec3 col,float az,float alt,float bias){
  float side=inland(az);
  if(side<0.||side>1.08||alt>.35)return col;
  float detail=bias+log2(float(textureSize(forest,0).x)/2916.);
  float seen=1.,glint=0.;
  vec2 at=vec2(az,alt);
  if(valley<.5){
    float height=alt+shore(side);
    if(height<-.10)return col;
    if(height<0.){
      vec2 waves=textureLod(weather,vec2(az*.22,alt*5.)+wind*vec2(.006,.02),.5).xy-.5;
      waves*=smoothstep(0.,.025,-height);
      at+=vec2(sign(az)*.067*waves.x,.0135*waves.y-2.*height);
      seen=.62*exp(28.*height);
      detail+=2.*(1.-seen);
    }
    glint=.037*exp(-abs(height/.0025));
  }
  vec4 land=textureLod(forest,forestUV(at.x,at.y),detail)*seen;
  return col*(1.-land.a)+land.rgb+glint*land.a*light;
}
vec3 landscape(vec3 direction,float bias){
  vec3 d=normalize(direction);
  float az=atan(d.x,-d.z),angle=abs(az);
  float altitude=atan(d.y,length(d.xz));
  float gold=1.-smoothstep(.10,.33,abs(day-.57));
  vec4 distant=textureLod(vista,vistaUV(az,altitude),bias+log2(float(textureSize(vista,0).x)/6786.));
  // A blurred mirror has no points of light left.
  vec3 col=distant.rgb+distant.a*stars(d,altitude)*(1.-smoothstep(1.3,2.4,bias));
  if(angle<.77){
    const float extent=1.54;
    vec2 uv=vec2(.5+az/extent,mix(.701,.552,valley)-altitude*(3./extent));
    vec3 middle=skyLight(clamp(uv,.003,.997),bias+.25);
    if(valley>.5)middle=mix(middle,col,smoothstep(.92,.996,uv.y));
    float trim=valley*smoothstep(.31,.67,angle)*.344;
    middle=mix(col,middle,smoothstep(trim,trim+.102,uv.y));
    if(valley<.5 && altitude<-.006){
      vec3 lake=lakeSurface(d,az,-altitude,bias);
      middle=mix(middle,lake,smoothstep(.006,.027,-altitude));
    }
    float transition=mix(.645,.53,smoothstep(.02,.204,altitude));
    // The lake picture ends with a few tall pines on the right. Leave it
    // before them, or their tops would float above the wooded slope.
    transition-=.075*(1.-valley)*step(0.,az)*smoothstep(-.004,.016,altitude)*(1.-smoothstep(.06,.125,altitude));
    col=mix(middle,col,smoothstep(transition,transition+.123,angle));
  }
  float lastLight=max(gold,twilight*.63);
  if(altitude>.168){
    // Long high strands cross the ridge slowly. Wind advects density,
    // never the silhouette or the colours of a building or peak. Bearings
    // crowd together overhead, so the strands end before they get there.
    vec2 plane=vec2(az*.091,altitude*.413+.024*sin(az*4.7));
    float high=veil(plane,wind*.00046);
    vec3 cloud=mix(vec3(.241,.315,.439),vec3(.985,.965,.93),day);
    cloud+=vec3(.244,.091,.052)*lastLight;
    col=mix(col,cloud,high*.41*smoothstep(.168,.332,altitude)*(1.-smoothstep(.7,1.2,altitude)));
  }
  vec3 haze=mix(vec3(.251,.319,.45),vec3(.796,.873,.945),day)+vec3(.149,.044,.026)*lastLight;
  if(abs(altitude-.109)<.132){
    float height=altitude-.093-.022*sin(4.*az+.73)-.008*cos(14.*az);
    float mist=veil(vec2(az*.089,height*.66),wind*.00073);
    col=mix(col,haze,.38*mist*exp(-sq(height/.053)));
  }
  col=headland(col,az,altitude,bias);
  if(angle>.39&&abs(altitude-.05)<.114){
    // A second, closer bank of wisps passes between the forest and the
    // two hillside landmarks. Low contrast keeps the far shore visible.
    float h=altitude-.041-.018*sin(az*6.3)-.008*sin(12.1*az+.64);
    vec2 plane=vec2(az*.126+.34,h*.91+.12);
    float wisp=veil(plane,wind*.00112);
    col=mix(col,haze,.27*wisp*exp(-sq(h/.042))*smoothstep(.39,.75,angle));
  }
  return hillside(col,d,az,bias);
}
`
const liquid=shared+atmosphere+swell+ripples+`
// What the open sky shows in one direction, with a single look at the chart.
vec3 openSky(vec3 d,float blur){
  return textureLod(vista,vistaUV(atan(d.x,-d.z),atan(d.y,length(d.xz))),blur+log2(float(textureSize(vista,0).x)/6786.)).rgb;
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
  float edge=1.-min(1.,length(p)/wetRadius);
  Ripples now=ripplesAt(p,vec4(px,py));
  // The water clings to the wall and climbs 3 mm up on it.
  vec2 tide=pondAt(p).yz,slow=tide+dir*.32*exp(-edge*wetRadius/.032);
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
  vec3 wallNormal=normalize((vec3(0.,.838,0.)-bed)*invSize*invSize);
  wallNormal=normalize(mix(vec3(0.,1.,0.),wallNormal,smoothstep(.32,.57,radius)));
  vec2 metalUV=vec2(atan(bed.x,bed.z)/PI*2.,bed.y+.45*radius);
  vec3 bronze=materialTile(metalUV,0.);
  vec3 patina=texture(hammer,bed.xz*.72).rgb;
  wallNormal.xz+=.046*(patina.xy-.5);
  vec3 along=reflect(ray,normalize(wallNormal));
  float polish=.016*sin(291.*radius+patina.b)+.008*sin(367.*bed.y);
  float path=exp(-depth*1.45);
  // A slope s turns a ray in the water by a quarter of s. On its way over the
  // floor and out again the small images of the lamps run to and fro.
  vec4 broad=vec4(0.),pin=vec4(0.),lotus=vec4(0.);
  vec3 lampA=normalize(vec3(-.64,.98,.18)),lampB=normalize(vec3(.91,.62,-.21)),lampC=normalize(vec3(-.56,.84,.26));
  broad=pow(clamp(dot(along,lampA)+.66*(now.x*lampA.x+now.z*lampA.z),0.,1.),vec4(6.))
    +.62*pow(clamp(dot(along,lampB)+.66*(now.x*lampB.x+now.z*lampB.z),0.,1.),vec4(10.));
  pin=pow(clamp(dot(along,lampC)+.66*(now.x*lampC.x+now.z*lampC.z),0.,1.),vec4(33.));
  for(int i=0;i<4;i++)lotus[i]=engraving(bed.xz+.25*depth*vec2(now.x[i],now.z[i]));
  const vec4 mean=vec4(.25);
  vec3 bottom=mix(tint,bronze,.5)*(.40+.09*day+.22*path+.34*dot(broad,mean)+polish);
  bottom*=.97+.06*patina.b-.34*dot(lotus,mean);
  bottom+=honey*(.19*dot(pin,mean)+.14*dot(broad*broad,mean));
  bottom*=mix(light,vec3(1.),.55)*mix(vec3(.82,.94,.97),vec3(1.),path)*mix(vec3(1.),vec3(.72,.79,.93),moonlit());
  // The sun draws the waves on the floor. Its light has to pass over the lip
  // first, so the low sun and the moon never reach the lotus. The wide sky and
  // the shade of the wall are too soft for any line.
  float direct=smoothstep(.12,.7,sunDir.y)*smoothstep(.69,1.,day);
  if(direct>0.){
    vec3 fall=refract(-sunDir,vec3(0.,1.,0.),.7502);
    vec2 entry=bed.xz+down*fall.xz/fall.y;
    float focus=.25*down/-fall.y;
    // Where did this light come in? The slow swell has moved it a little.
    vec2 at=entry-focus*pondAt(entry).yz;
    at=entry-focus*pondAt(at).yz;
    const float h=.022;
    vec2 gx=pondAt(at+vec2(h,0.)).yz-pondAt(at-vec2(h,0.)).yz,gz=pondAt(at+vec2(0.,h)).yz-pondAt(at-vec2(0.,h)).yz;
    vec3 bend=focus/(2.*h)*vec3(gx.x,gz.y,.5*(gx.y+gz.x));
    float lit=direct*overLip(vec3(entry.x,P.y,entry.y),sunDir)*smoothstep(1.,.97,length(entry)/wetRadius);
    float shine=lens(ripplesAt(at,vec4(dFdx(bed.xz),dFdy(bed.xz))),bend,focus);
    bottom*=1.+lit*(.85*shine-.35);
  }
  // Every moment of the ripples is a mirror of its own. A ray skimming the water
  // sees the curved bronze band above the waterline before it can reach the sky.
  vec3 calm=reflect(-v,n);
  calm.y=abs(calm.y);
  float blur=1.2+.5*log2(1.+900.*now.rough),soft=1./(1.+60.*now.rough);
  vec3 far=mix(landscape(calm,blur),vec3(.15,.19,.24),studioLight),even=openSky(calm,blur+.6)+.02;
  vec3 mirror=vec3(0.);
  float glow=0.,reflected=0.;
  for(int i=0;i<4;i++){
    vec3 m=normalize(vec3(-slow.x-now.x[i],1.,-slow.y-now.z[i])),ref=reflect(-v,m);
    float fres=.02+.98*pow(1.-sat(dot(m,v)),5.);
    ref.y=abs(ref.y);
    // The same landscape, brighter or darker where this mirror points.
    vec3 sky=far*mix(clamp((openSky(ref,blur+.6)+.02)/even,.3,3.),vec3(1.),studioLight);
    float shadow=segment(P+ref*length(P-tip),tip,handle);
    sky*=1.-.72*(1.-smoothstep(.075,.17,shadow));
    // The sky is brighter than the floor of a bowl, a picture of it is not.
    sky*=2.1;
    // Two wide bright gaps in the clouds, high enough for every place in the bowl.
    float gap=lobe(ref,vec3(-.28,.52,-.96),22.)+.88*lobe(ref,vec3(.41,.69,-.68),22.);
    glow+=.25*fres*gap;
    sky+=light*40.*(.25+.75*day)*pow(max(0.,dot(ref,sunDir)),1400.*soft)*soft;
    vec2 az=ref.xz/max(.0001,length(ref.xz));
    float proj=dot(p,az);
    float run=sqrt(max(.0001,proj*proj+.966*.966-dot(p,p)))-proj;
    float rimY=P.y+ref.y*run/max(.0001,length(ref.xz));
    vec2 lipDir=normalize(p+az*run);
    float rough=texture(hammer,lipDir*.91+rimY*.42).b;
    float lamp=sq(.16+.83*abs(dot(lipDir,normalize(vec2(.84,.34)))));
    float gleam=sq(.48+.48*sin(atan(lipDir.y,lipDir.x)*5.));
    float band=rimY+.014*(rough-.5);
    vec3 wall=tint*(.16+.42*lamp+.22*gleam+.14*line(band-.92,.007))*(.58+.65*rough);
    // The polished lip holds the whole sky.
    wall+=light*mix(vec3(1.),honey,.5)*(.25+1.5*lamp+1.1*gleam)*exp(-sq((rimY-.985)/.02));
    // Integrate the bright, narrow lip over the angular footprint of this
    // facet. Use the actual reflected azimuth at every instant of the swing.
    float spread=sqrt(.007+.14*now.rough+.16*now.power*(dot(px,px)+dot(py,py)));
    float strip=exp(-sq((rimY-.985)/spread))/spread;
    float visible=smoothstep(.006,.065,length(vec2(now.x[i],now.z[i]))+1.8*sqrt(now.rough));
    mirror+=light*mix(vec3(1.),honey,.42)*fres*visible*strip*(.24+lamp)*mix(.20,1.15,smoothstep(.53,.91,v.y));
    mirror+=.25*fres*mix(sky,wall,1.-smoothstep(.985,1.007,rimY));
    reflected+=.25*fres;
  }
  // Unresolved and fine capillary slopes scatter overhead sky light into a
  // soft shimmering band while leaving calm water an untouched mirror.
  float rms=sqrt(now.rough+.0625*(dot(now.x,now.x)+dot(now.z,now.z)));
  mirror+=light*mix(vec3(.88,.93,1.),honey,.35)*(.06+.14*day)*smoothstep(.012,.22,rms)*(.35+.65*reflected);
  bottom*=1.-reflected;
  // The sun or the moon on the ripples themselves, where the lip lets it in.
  if(now.power>0.){
    float wide=sqrt(.0001+.2*now.power*max(dot(px,px),dot(py,py))+now.rough);
    float sun=0.;
    for(int i=0;i<4;i++)sun+=.25*glint(sunDir,v,slow,vec2(now.x[i],now.z[i]),wide);
    sun*=(1.-studioLight)*mix(.10,.16,day)*overLip(P,sunDir);
    mirror+=light*sun/(1.+sun);
  }
  vec3 c=bottom+mirror+light*(1.-studioLight*.5)*.5*(1.-exp(-9.*glow));
  // The wet line at the wall.
  float shore=sq(.16+.83*abs(dot(dir,normalize(vec2(.84,.34)))));
  c+=light*vec3(1.,.89,.71)*(.035+.22*shore)*exp(-abs(edge-.012)*170.);
  frag=vec4(finish(c)+.009*grain(),1.);
}`
const fabric=shared+`
void main(){
  vec3 n=normalize(N),v=normalize(eye-P);
  float fold=sin(UV.x*72.*PI+UV.y*5.);
  vec3 silk=materialTile(vec2(UV.x*4.,UV.y+.012*fold),1.);
  silk=mix(vec3(luminance(silk)),silk,.7);
  vec3 col=silk*vec3(.78,.70,.75)+honey*.34*line(UV.y-.005,.014);
  col*=.45+.32*day+.42*sat(dot(n,normalize(vec3(-1.,1.,.54))))+.26*sat(dot(n,v));
  col*=.86+.09*fold+grain()*.1;
  col*=smoothstep(.001,.062,P.y)*(.37+.63*smoothstep(.47,.71,length(P.xz)))*nightly();
  frag=vec4(col,1.);
}`
const mallet=shared+`
uniform float tool,shown;
void main(){
  vec3 n=normalize(N),v=normalize(eye-P);
  
  float t=L.y;
  vec3 bark=texture(wood,vec2(.16+.32*t,.32+UV.x*.155)).rgb;
  float fiber=texture(hammer,UV*vec2(1.4,2.6)).b;
  float shine=lobe(reflect(-v,n),vec3(-1.,1.,.8),14.);
  float top=lobe(reflect(-v,n),vec3(.81,1.,-.38),21.);
  float fres=pow(1.-sat(dot(n,v)),3.);
  float diffuse=sat(dot(n,normalize(vec3(-1.,1.2,.72))));
  vec3 col=bark*vec3(.87,.93,1.1)*(.44+.8*diffuse);
  col+=shine*vec3(.37,.28,.23)+.14*top;
  col*=1.-.51*max(line(t-.79,.006),line(t-.81,.004));
  if(t<.654&&tool!=1.){
    vec3 wrap=tool>1.?vec3(.8,.69,.53):vec3(.43,.107,.068);
    col=wrap*(diffuse*.53+.44+grain()*.11+(fiber-.5)*.28);
    col+=vec3(.19,.11,.09)*(grain()*.24+.29*shine+.27*fres);
    float seam=line(t-.626,.006)*smoothstep(-.1,.1,sin(UV.x*276.46));
    col+=honey*seam*.33;
  }
  if(t>.655&&t<.692)col=honey*(.19+.64*diffuse+1.27*shine+.77*top+.41*fres);
  col+=pearl*fres*.21;
  frag=vec4(finish(col)*nightly()*(.43+.57*smoothstep(.0,.126,P.y)),shown);
}`
const drops=shared+`
uniform float jet;
void main(){
  vec3 n=normalize(N),v=normalize(eye-P);
  vec3 refl=reflect(-v,n);
  float edge=pow(1.-sat(dot(n,v)),1.7);
  vec3 c=mix(vec3(.035,.08,.125),vec3(.31,.205,.12),day);
  float glint=lobe(refl,vec3(-.65,.67,.4),13.)+lobe(refl,vec3(.74,.3,.72),9.);
  c+=mix(pearl,honey,day)*(.57*edge+1.5*glint);
  c+=honey*.3*pow(sat(dot(n,normalize(vec3(.4,-.9,.0)))),2.);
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
flat in float foliage;
void main(){
  // The roots are beyond the edge. The cached opaque terrace occludes them.
  if(texelFetch(layer,ivec2(gl_FragCoord.xy),0).a>.5)discard;
  vec3 n=normalize(N);
  float lambert=dot(n,sunDir);
  vec3 ground=mix(vec3(.13,.205,.36),vec3(.84,.91,.95),day);
  vec3 color;
  float alpha=1.;
  if(foliage<.5){
    vec3 timber=texture(bark,UV).rgb;
    color=timber*(.43*ground+.74*light*max(0.,lambert)*day);
  }else{
    // On thin silhouettes an MSAA sample can be covered while the
    // pixel centre is outside the patch. Never shade the extrapolated
    // coordinates as bark or reflect them into a neighbouring twig.
    vec4 leaves=texture(ficus,UV);
    if(any(greaterThan(abs(UV-.5),vec2(.5))))discard;
    alpha=smoothstep(.26,.75,leaves.a);
    if(alpha<.06)discard;
    float backlit=abs(lambert);
    float young=.5+.5*sin(L.x*.74+.41*L.z+.63*L.y);
    vec3 albedo=pigment(leaves);
    vec3 green=mix(albedo,vec3(luminance(albedo)),.37);
    float shelter=.46+.33*young+.14*smoothstep(5.,10.,L.y);
    color=green*ground*(.38+.26*young+.22*backlit);
    color+=light*vec3(.182,.128,.048)*sq(backlit)*day*shelter;
  }
  frag=vec4(color+vec3(.009,.013,.029),alpha);
}`
const flags=shared+`
uniform sampler2D weave;
void main(){
  vec3 cloth=texture(weave,UV).rgb;
  vec3 n=normalize(N+vec3(0.,0.,.000001));
  float backlight=abs(dot(n,sunDir));
  float variation=.56+.35*backlight+.095*abs(n.y);
  vec3 color=cloth*variation*mix(light,vec3(1.),.33)*(.79+.39*day)+vec3(.026,.023,.028);
  color*=.74+.26*smoothstep(.0,.139,UV.y);
  if(UV.y<.0)color=vec3(.205,.143,.094)*light;
  frag=vec4(color,1.);
}`
const votive=shared+`
uniform sampler2D weave,layer;
void main(){
  if(texelFetch(layer,ivec2(gl_FragCoord.xy),0).a>.5)discard;
  vec3 cloth=texture(weave,UV).rgb;
  float sun=abs(dot(normalize(N),sunDir));
  vec3 fill=mix(vec3(.203,.27,.42),vec3(1.01,.98,.963),day);
  vec3 dyed=mix(cloth,vec3(luminance(cloth)),.18);
  vec3 color=dyed*(.84+.28*sun)*fill+vec3(.026,.036,.061);
  if(UV.y<0.)color=vec3(.37,.246,.137)*fill;
  frag=vec4(color*(.78+.22*smoothstep(.0,.18,UV.y)),1.);
}`
const plane=shared+`
uniform vec4 seats[3];
uniform vec2 size;
uniform vec3 camera,right,down,forward;
// A low sun casts a longer, fainter shadow. Diffuse light from the sky
// keeps a compact contact shadow even if the ridge hides the sun.
vec2 castDirection(){
  return mix(-sunDir.xz/(.37+sunDir.y),vec2(.43,.28),studioLight);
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
    vec4 seat=seats[j];
    vec4 a=starts[j],b=ends[j];
    if(seat.z<=0.||a.w<=0.)continue;
    vec2 start=a.xy+castDirection()*a.z*seat.z;
    vec2 end=b.xy+castDirection()*b.z*seat.z;
    vec2 tangent=end-start;
    float u=sat(dot(tangent,p-start)/max(dot(tangent,tangent),.001));
    float ht=mix(a.z,b.z,u);
    float dst=length(p-start-tangent*u)/seat.z;
    float beneath=length(p-mix(a.xy,b.xy,u))/seat.z;
    shadow*=1.-a.w*.82*exp(-ht*2.23-sq(beneath/(.099+ht*.34)));
    shadow*=1.-a.w*(.39+.21*day)*exp(-ht-sq(dst/(.136+ht*.39)));
  }
  frag=vec4(mix(world,surface.rgb*shadow,surface.a),1.);
}`
const deck=plane+`
uniform vec2 matSize;
uniform float rear,side;
uniform sampler2D rug;
float inset(vec2 p){
  // Quarter-circle joins between the back and side rails.
  vec2 q=vec2(abs(p.x)-side,-p.y-rear)+4.;
  return 4.-length(max(q,0.))-min(0.,max(q.x,q.y));
}
// The board coordinates are in bowl radii. Use different strips of the
// same cedar scan with local tangents, a soft bevel and recessed joints.
vec3 board(vec2 p,vec2 dx,vec2 dy,float sun,float glare){
  float row=(p.y+rear)*.83;
  row+=.034*sin(row*1.76)+.003*sin(2.82*p.x+row);
  float i=floor(row);
  float t=fract(row);
  float variation=hash(vec2(i,4.));
  vec2 st=vec2(p.x*.142+5.3*variation,t*.217+hash(vec2(1.,i))*.78);
  vec2 du=dx*vec2(.142,.202),dv=dy*vec2(.142,.202);
  vec3 sampleA=textureGrad(cedar,st,du,dv).rgb;
  vec3 sampleB=textureGrad(cedar,st+vec2(.0007,.0016),du,dv).rgb;
  float brushed=luminance(sampleA)-luminance(sampleB);
  float width=clamp(.46*(abs(dx.y)+abs(dy.y)),.001,.085);
  float dist=min(t,1.-t);
  float gap=1.-smoothstep(.002-width,.008+width,dist);
  float edge=exp(-abs(t-.017)*94.);
  float bevel=1.+.22*edge-.32*exp(-dist*48.)-.49*gap;
  float peg=length(vec2(mod(p.x+.26,3.04)-1.52,dist-.119));
  float dowel=1.-smoothstep(.008,.023+width,peg);
  vec3 woodColor=(sampleA+.22*brushed)*(1.06-.16*variation);
  vec3 fill=mix(vec3(.20,.28,.42)*(1.+1.05*moonlit()),vec3(.90,.95,1.),day);
  vec3 color=woodColor*(fill*.68+light*(.14+.26*sun)*(.46+day));
  color+=glare*(.085+.076*sun+.18*brushed)*mix(pearl,light,day);
  // Broad sheen from the bright gap in the range on the worn boards.
  float beam=exp(-sq((p.x-(4.1-p.y)*sunDir.x/(-sunDir.z))*.57));
  vec3 glint=mix(vec3(.26,.40,.64),vec3(.96,.62,.35),smoothstep(.22,.46,day));
  color+=glint*beam*(1.-smoothstep(.72,1.,day))*(.018+.115*glare)*(.83+brushed);
  return color*bevel*(1.-.49*dowel);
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
  vec2 cloth=(p+vec2(.045,.09))*.5/matSize;
  cloth.y+=.0019*sin(p.x*2.4)+.0012*sin(p.x*5.3);
  cloth.x+=.0021*sin(p.y*2.8);
  float hem=max(abs(cloth.x),abs(cloth.y))-.5;
  float aa=clamp(fwidth(hem),.0006,.012);
  float border=1.-smoothstep(-aa,aa,hem);
  vec2 clothX=dFdx(cloth),clothY=dFdy(cloth);
  float mask=studioLight>.5?1.:smoothstep(-edgeAA,edgeAA,edge);
  if(studioLight<.5 && (ray.y>=0. || mask==0.)){
    frag=vec4(0.);return;
  }
  float shadow=1.,bounce=0.;
  for(int j=0;j<3;j++){
    vec4 seat=seats[j];
    if(seat.z<=0.)continue;
    vec2 d=(p-seat.xy)/seat.z;
    float r=length(d);
    shadow*=1.-.91*(1.-smoothstep(.50,.79,r));
    shadow*=1.-.51*exp(-1.58*dot(d,d));
    vec2 axis=castDirection();
    float along=sat(dot(d,axis)/dot(axis,axis));
    float penumbra=.24+.44*along;
    float shade=1.-smoothstep(.78-penumbra,1.+penumbra,length(d-axis*along));
    shadow*=1.-mix(.29+.22*day,.59,studioLight)*shade*(1.-.18*along);
    bounce+=.052*exp(-4.1*abs(r-.91));
  }
  float near=exp(-.15*dot(p,p));
  vec3 color=vec3(.024,.024,.028)+vec3(.08,.055,.046)*near;
  if(studioLight<.5){
    float sun=exp(-sq((p.x+(3.3-p.y)*(-sunDir.x)*.67)*.25));
    vec3 clothColor=textureGrad(rug,clamp(cloth+.5,.001,.999),clothX,clothY).rgb;
    float fold=exp(-abs(hem)*183.);
    float fibre=.032*sin(4.*p.x+1.5*p.y);
    clothColor*=.92+fibre+.17*fold;
    vec3 ambient=mix(vec3(.23,.32,.51)*(1.+.7*moonlit()),vec3(.82,.90,1.),day);
    color=clothColor*(ambient*.72+light*(.12+.24*near+.19*sun));
    if(border<1.){
      float grazing=sq(1.+normalize(ray).y);
      vec3 timber=board(floorP,dx,dy,sun,grazing*(.15+.85*day));
      // Short side face, followed by a soft contact shadow on the floor.
      vec2 base=abs((floorP+vec2(.045,.09))*.5/matSize);
      float rim=max(base.x,base.y)-.5;
      float face=1.-smoothstep(-aa,aa,rim);
      vec3 sideColor=color*mix(.56,.27,smoothstep(-.011,.002,rim));
      timber*=1.-.69*exp(-max(0.,rim)*94.);
      float beam=1.-smoothstep(.68-edgeAA,.68+edgeAA,floorEdge);
      timber*=1.-.54*exp(-max(0.,floorEdge-.68)*6.4);
      if(beam>0.){
        float face=smoothstep(.68-edgeAA,.68+edgeAA,edge);
        float v=sat((edge-.68)/max(.001,edge-floorEdge));
        vec2 hit=mix(sillP,floorP,v);
        vec2 corner=vec2(abs(hit.x)-side,-hit.y-rear)+4.;
        float along=abs(hit.x);
        if(corner.x>0.)along=side-4.+4.*atan(corner.x,max(0.,corner.y))-min(0.,corner.y);
        vec2 st=vec2(along*.167+.7,.38+.24*min(edge,.68)+v*.057);
        vec3 sill=textureLod(cedar,st,1.15).rgb;
        sill*=ambient*.76+light*(.14+sun*.21);
        sill*=mix(1.,.68-.29*v,face);
        sill+=light*(.072*exp(-abs(edge-.664)*83.)+.059*exp(-edge*27.));
        timber=mix(timber,sill,beam);
      }
      color=mix(mix(timber,sideColor,face),color,border);
    }
    // Skylight falls off under the tree crowns, fixed to the boards.
    float exposure=1.-.31*smoothstep(3.6,side,abs(p.x))-.18*smoothstep(1.,5.2,p.y);
    color=color*exposure+honey*bounce*(.31+color.r);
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
