// Escena WebGL2 pura (sin librerías): cada sesión es un organismo de partículas que vive en la GPU.
// Pipeline: fondo nebular → polvo → filamentos → partículas → pulsos → núcleos → bloom HDR → composición cinematográfica.

const TAU = Math.PI * 2;
const MAXN = 96, ROWS = 5, N_SESS = 3400, N_HUB = 9000, N_DUST = 26000, SEG = 56, PULSES = 7, ORB = 128;
export const PHASES = ['Tinta', 'Arrecife', 'Jardín', 'Sistema solar'];
const PAL = [[.30, .25, .75], [.10, .45, .70], [.30, .65, .30], [.80, .60, .25]];
export const TOOL_IDX = { claude: 0, codex: 1, antigravity: 2 };
const C1 = [[1, .61, .42], [.36, .95, .75], [.72, .58, 1]];
const C2 = [[1, .37, .49], [.18, .71, 1], [.27, .88, 1]];
const HUBS = [[-11.5, 0, 4.5], [11.5, 0, 4.5], [0, 1, -9.5]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ───────── matemáticas mínimas (column-major) ───────── */
const m4 = {
  persp(f, a, n, fa) { const t = 1 / Math.tan(f / 2), r = 1 / (n - fa); return [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (n + fa) * r, -1, 0, 0, 2 * n * fa * r, 0]; },
  look(e, c, u) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2], l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1];
  },
  mul(a, b) { const o = new Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) o[j * 4 + i] = a[i] * b[j * 4] + a[4 + i] * b[j * 4 + 1] + a[8 + i] * b[j * 4 + 2] + a[12 + i] * b[j * 4 + 3]; return o; },
  proj(m, p) { const x = p[0], y = p[1], z = p[2]; const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, w]; },
};

/* ───────── shaders ───────── */
const GLSL_COMMON = `#version 300 es
precision highp float; precision highp int;
const float TAU=6.28318530718;
uniform sampler2D uData; uniform mat4 uVP; uniform float uTime, uPx; uniform vec3 uC1[3]; uniform vec3 uC2[3]; uniform int uBase;
float h11(float n){ return fract(sin(n*127.1)*43758.5453); }
mat3 rotY(float a){float c=cos(a),s=sin(a);return mat3(c,0.,-s, 0.,1.,0., s,0.,c);}
mat3 rotX(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0., 0.,c,s, 0.,-s,c);}
mat3 rotZ(float a){float c=cos(a),s=sin(a);return mat3(c,s,0., -s,c,0., 0.,0.,1.);}
vec3 bez(int id, float t){
  vec4 d0=texelFetch(uData,ivec2(id,0),0); vec4 d3=texelFetch(uData,ivec2(id,3),0);
  vec3 a=d0.xyz, c=d3.xyz; float k=float(id);
  vec3 m=mix(a,c,.5)+vec3(0.,1.,0.)*(1.2+2.2*h11(k))+vec3(h11(k+3.)-.5,0.,h11(k+7.)-.5)*5.;
  return (1.-t)*(1.-t)*a+2.*(1.-t)*t*m+t*t*c;
}`;

const VS_PART = GLSL_COMMON + `
layout(location=0) in vec4 aSeed;
out vec3 vCol; out float vA;
int T; vec3 gCol; float gSz, gI, gAct, gG, gW, gBl, gHid, gBurst, gRing; vec3 gSun;
vec3 dirOf(vec4 s){ float u=s.x*2.-1., ph=s.y*TAU, rr=sqrt(max(0.,1.-u*u)); return vec3(rr*cos(ph),u,rr*sin(ph)); }
vec3 form(int k, vec4 s, float t){
  if(k==0){ // TINTA: gota que se difunde en remolinos
    vec3 d=dirOf(s); float r=pow(s.z,.5)*1.25; vec3 p=d*r;
    float a=r*2.6+t*.18*(.6+gAct); float c=cos(a),sn=sin(a); p.xz=mat2(c,-sn,sn,c)*p.xz;
    float b=r*1.7-t*.11; c=cos(b); sn=sin(b); p.xy=mat2(c,-sn,sn,c)*p.xy;
    p+=vec3(sin(s.w*41.+t*.35),cos(s.w*37.+t*.28),sin(s.w*29.-t*.3))*.1*(.3+r);
    p*=1.+.06*sin(t*.7+gHid*9.)+gBurst*.25;
    float pa=.55+.45*sin(p.x*5.+p.y*4.+t*.2)*sin(p.z*4.-t*.15+gHid*6.);
    gCol=mix(uC1[T],uC2[T],clamp(r/1.25+.25*sin(s.w*20.),0.,1.))*(.5+.7*pa);
    gSz=.12+s.w*.13; gI=.045+.07*pa+.1*gBurst; return p; }
  if(k==1){ // ARRECIFE: medusa bioluminiscente
    float pul=.5+.5*sin(t*(1.6+1.8*gAct)+gHid*6.2); float contr=pul*(.12+.1*gAct)+gBurst*.18;
    float bob=sin(t*.9+gHid*5.)*.1;
    if(s.w<.4){ float th=pow(s.x,.8)*1.5, ph=s.y*TAU; float rb=(.88+.04*sin(ph*8.+t))*(1.+contr*.8)*(s.z>.85?.65:1.);
      vec3 p=vec3(sin(th)*cos(ph),cos(th)*(.8-.25*contr)-.15,sin(th)*sin(ph))*rb; p.y+=bob+.35;
      float rim=smoothstep(.9,1.5,th); gCol=mix(uC1[T],vec3(1.),.25+.35*rim); gSz=.05+.06*s.z; gI=(.26+.5*gAct)*(.6+.8*rim)*(s.z>.85?.6:1.); return p; }
    float kk=floor(s.z*9.), l=s.x, ang=kk/9.*TAU+.3*sin(kk); float rad=.62*(1.-.4*l)*(1.+contr*.4);
    vec3 p=vec3(cos(ang)*rad,-.05-l*(1.5+.4*sin(kk*3.)),sin(ang)*rad);
    p.x+=sin(l*6.-t*(1.2+gAct*2.)+kk*1.9)*.2*l; p.z+=cos(l*5.5-t*(1.1+gAct*2.)+kk*1.3)*.2*l; p.y+=bob+.35;
    gCol=mix(uC1[T],uC2[T],l); gSz=.04+.03*(1.-l); gI=(.2+.45*gAct)*(1.-.65*l)+.08; return p; }
  if(k==2){ // JARDÍN: planta que crece con su historia y florece con sus acciones
    float H=.7+1.5*gG; float wind=sin(t*.7+gHid*6.)*.05+sin(t*1.9+gHid)*.02;
    if(s.w<.2){ float h=s.x; vec3 p=vec3(wind*h*h*2.5+gW*.45*h*h*h,-1.25+h*H,sin(h*3.+gHid*6.)*.04)+(vec3(s.y,s.z,s.x)-.5)*.03;
      gCol=mix(vec3(.18,.62,.38),uC2[T],.18); gSz=.035; gI=.34; return p; }
    if(s.w<.58){ float L=floor(s.z*4.), hl=.22+.17*L, side=mod(L,2.)<.5?1.:-1., u=s.x, v=s.y*2.-1.;
      vec3 base=vec3(wind*hl*hl*2.5+gW*.45*hl*hl*hl,-1.25+hl*H,0.); float len=(.35+.25*gG)*(1.-.08*L)*(1.-.4*gW);
      vec3 p=base+vec3(side*u*len,u*len*.45*(1.-u*.9)-u*u*(.35+.7*gW),v*sin(u*3.14159)*len*.22); p.z+=sin(u*3.+L)*.08;
      gCol=mix(vec3(.25,.75,.42),vec3(.55,.92,.5),u); gSz=.045; gI=.3+.12*sin(t+L); return p; }
    vec3 top=vec3(wind*2.5+gW*.45,-1.25+H+.05-gW*.25,0.); float ph=s.y*TAU; float open=(.25+.75*gBl)*(1.-.55*gW)*(1.+gBurst*.35);
    if(s.x<.13){ float rr=sqrt(s.z)*.09; gCol=vec3(1.,.82,.35); gSz=.05; gI=.7; return top+vec3(cos(ph)*rr,.04,sin(ph)*rr); }
    float pet=pow(abs(cos(3.5*ph)),.7); float rr=(.1+.46*pet)*sqrt(s.z)*open;
    gCol=mix(uC1[T],uC2[T],pet); gSz=.05; gI=.5+.3*gBl; return top+vec3(cos(ph)*rr,rr*rr*.8-gW*rr*.5,sin(ph)*rr*.9); }
  // SISTEMA SOLAR: planeta iluminado por su estrella
  float spin=t*(.25+gHid*.2);
  if(gRing>.5 && s.w<.16){ float a=s.y*TAU+spin*.3, rr=1.05+.5*s.x; vec3 p=vec3(cos(a)*rr,(s.z-.5)*.02,sin(a)*rr); p=rotX(.45+gHid*.5)*p; gCol=vec3(.95,.88,.72); gSz=.03; gI=.22; return p; }
  vec3 d=dirOf(s); vec3 q=rotY(spin)*d; float bands=.5+.5*sin(d.y*8.+gHid*9.+sin(d.x*3.));
  float lit=clamp(dot(q,gSun)*.75+.4,.04,1.);
  gCol=mix(mix(vec3(1.,.9,.7),uC1[T],.55),mix(uC2[T],vec3(1.),.2),bands)*lit; gSz=.04; gI=.6*(.25+.75*lit); return q*.62;
}
void main(){
  int id=gl_InstanceID+uBase;
  vec4 d0=texelFetch(uData,ivec2(id,0),0), d1=texelFetch(uData,ivec2(id,1),0), d2=texelFetch(uData,ivec2(id,2),0), d3=texelFetch(uData,ivec2(id,3),0), d4=texelFetch(uData,ivec2(id,4),0);
  float vis=d2.y; if(vis<.01){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; return; }
  T=int(d2.x+.5); bool hub=d2.w>.5; float R=d0.w, t=uTime;
  gAct=d1.w; gHid=d1.y; gBl=d1.x; gRing=d1.z; gG=d4.y; gW=d4.z; gBurst=exp(-d2.z*2.2)*step(d2.z,3.);
  gSun=normalize(d3.xyz-d0.xyz+vec3(0.,.001,0.));
  vec3 lp; vec3 col; float sz, I;
  if(hub){
    vec4 s=aSeed; float u=s.x*2.-1., ph=s.y*TAU, rr=sqrt(max(0.,1.-u*u)); vec3 dir=vec3(rr*cos(ph),u,rr*sin(ph));
    if(s.w<.05){ lp=dir*(.3+.1*s.z); col=mix(vec3(1.,.85,.55),uC1[T],.3); sz=.11; I=.55; }
    else { int ri=int(s.z*4.); float rad=.95+float(ri)*.62; float a=ph+t*(.13+.07*float(ri))*((ri&1)==0?1.:-1.);
      vec3 p=vec3(cos(a),(s.x-.5)*.03,sin(a))*rad; lp=rotX(.22*float(ri)-.3)*rotZ(.12*float(ri))*p+dir*.03; col=mix(uC1[T],uC2[T],s.w); sz=.036; I=.05+.08*gAct; }
    lp=rotY(t*.06)*lp;
  } else {
    float p=d4.x; int i=int(clamp(floor(p),0.,2.)); float f=(p>=3.)?1.:smoothstep(0.,1.,fract(p));
    vec3 pa=form(i,aSeed,t); vec3 ca=gCol; float za=gSz, ia=gI;
    vec3 pb=form(i+1,aSeed,t); vec3 cb=gCol; float zb=gSz, ib=gI;
    float tr=sin(3.14159*f);
    vec3 tn=vec3(sin(aSeed.x*53.+t*.9),sin(aSeed.y*47.+t*.8),sin(aSeed.z*61.+t*1.1));
    lp=mix(pa,pb,f)+tn*tr*.55*(.5+aSeed.w); col=mix(ca,cb,f); sz=mix(za,zb,f)*(1.+.5*tr); I=mix(ia,ib,f)*(1.-.25*tr);
  }
  vec3 wp=d0.xyz+lp*R;
  vec4 cl=uVP*vec4(wp,1.); gl_Position=cl;
  gl_PointSize=clamp(sz*(1.+gBurst*.6)*uPx/cl.w,1.,70.);
  float tw=.75+.25*sin(t*3.+aSeed.z*90.);
  vCol=col*I*tw*vis*(1.+gBurst*1.1); vA=1.;
}`;
const FS_SPRITE = `#version 300 es
precision highp float; in vec3 vCol; in float vA; out vec4 o;
void main(){ vec2 q=gl_PointCoord*2.-1.; float r=dot(q,q); if(r>1.) discard; float a=exp(-r*3.2); o=vec4(vCol*a,a); }`;

const VS_FIL = GLSL_COMMON + `
out vec3 vCol; out float vA;
void main(){
  int id=gl_InstanceID+3; float t=float(gl_VertexID)/${SEG}.;
  vec4 d1=texelFetch(uData,ivec2(id,1),0), d2=texelFetch(uData,ivec2(id,2),0);
  float vis=d2.y; int tool=int(d2.x+.5);
  if(vis<.01){ gl_Position=vec4(2.,2.,2.,1.); return; }
  gl_Position=uVP*vec4(bez(id,t),1.);
  float env=pow(sin(3.14159*t),.6); float ph=texelFetch(uData,ivec2(id,4),0).x; float w=clamp(1.-abs(ph-1.),0.,1.);
  vCol=mix(uC2[tool],uC1[tool],t)*(.03+.5*d1.w*d1.w+.1*d1.w)*env*vis*w;
}`;
const FS_LINE = `#version 300 es
precision highp float; in vec3 vCol; in float vA; out vec4 o; void main(){ o=vec4(vCol,1.); }`;

const VS_PULSE = GLSL_COMMON + `
out vec3 vCol; out float vA;
void main(){
  int id=gl_InstanceID+3; float k=float(gl_VertexID);
  vec4 d1=texelFetch(uData,ivec2(id,1),0), d2=texelFetch(uData,ivec2(id,2),0);
  float act=d1.w*clamp(1.-abs(texelFetch(uData,ivec2(id,4),0).x-1.),0.,1.), vis=d2.y; int tool=int(d2.x+.5);
  if(vis<.01||act<.04){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; return; }
  float speed=.1+.5*act+h11(float(id))*.08;
  float t=fract(uTime*speed+k/${PULSES}.+h11(float(id)*3.1));
  vec4 cl=uVP*vec4(bez(id,1.-t),1.); gl_Position=cl;       // del agente hacia su núcleo
  float s=(.09+.14*act)*sin(3.14159*t)+.02;
  gl_PointSize=clamp(s*uPx/cl.w*2.2,1.,40.);
  vCol=mix(uC1[tool],vec3(1.),.55)*act*1.6*vis; vA=1.;
}`;

const VS_CORE = GLSL_COMMON + `
out vec3 vCol; out float vA;
void main(){
  int id=gl_VertexID; // 0..MAXN-1
  vec4 d0=texelFetch(uData,ivec2(id,0),0), d1=texelFetch(uData,ivec2(id,1),0), d2=texelFetch(uData,ivec2(id,2),0);
  float vis=d2.y; if(vis<.01){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; return; }
  int tool=int(d2.x+.5); bool hub=d2.w>.5; float act=d1.w;
  vec4 cl=uVP*vec4(d0.xyz,1.); gl_Position=cl;
  float age=d2.z; float burst=exp(-age*3.)*step(age,2.);
  float diam=hub?(1.9+.7*act):(1.5+1.5*act+1.4*burst);
  gl_PointSize=clamp(diam*uPx/cl.w,2.,520.);
  float I=hub?(.1+.1*act):(.02+.1*act+.3*burst);
  vCol=(hub?mix(vec3(1.,.8,.5),uC1[tool],.5):mix(uC1[tool],uC2[tool],.3))*I*vis; vA=1.;
}`;
const FS_CORE = `#version 300 es
precision highp float; in vec3 vCol; in float vA; out vec4 o;
void main(){ vec2 q=gl_PointCoord*2.-1.; float r=dot(q,q); if(r>1.) discard; float a=exp(-r*6.)*.55+exp(-r*55.)*1.4; o=vec4(vCol*a,a); }`;


const VS_ORBIT = GLSL_COMMON + `
out vec3 vCol; out float vA;
void main(){
  int id=gl_InstanceID+3; float a=float(gl_VertexID)/${ORB}.*TAU;
  vec4 d1=texelFetch(uData,ivec2(id,1),0), d2=texelFetch(uData,ivec2(id,2),0), d3=texelFetch(uData,ivec2(id,3),0), d4=texelFetch(uData,ivec2(id,4),0);
  float vis=d2.y; int tool=int(d2.x+.5); float w=smoothstep(2.3,3.,d4.x);
  if(vis<.01||w<.01){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec3 p=d3.xyz+vec3(cos(a)*d4.w,sin(a)*d3.w,sin(a)*d4.w*.8);
  gl_Position=uVP*vec4(p,1.);
  vCol=mix(uC1[tool],vec3(1.,.9,.7),.6)*.2*w*vis;
}`;
const VS_GROUND = GLSL_COMMON + `
uniform float uGround[3]; out vec2 vUV; out vec3 vCol;
void main(){
  int k=gl_InstanceID; int v=gl_VertexID; vec2 c=(v==0||v==3)?vec2(-1.,-1.):(v==1)?vec2(1.,-1.):(v==2||v==4)?vec2(1.,1.):vec2(-1.,1.);
  vec4 d0=texelFetch(uData,ivec2(k,0),0); vUV=c; float Rg=9.5;
  gl_Position=uVP*vec4(d0.x+c.x*Rg,d0.y-3.1,d0.z+c.y*Rg*.9,1.);
  vCol=mix(uC1[k],vec3(.3,.8,.45),.55)*(.025+.1*uGround[k]);
}`;
const FS_GROUND = `#version 300 es
precision highp float; in vec2 vUV; in vec3 vCol; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
void main(){ float r=length(vUV); if(r>1.) discard; float e=smoothstep(1.,.55,r); float w=.55+.45*n(vUV*5.+3.); float rim=smoothstep(.06,0.,abs(r-.86))*.7;
  float v=(e*w*.8+rim)*e; o=vec4(vCol*v*3.,1.); }`;

const VS_DUST = `#version 300 es
precision highp float; layout(location=0) in vec4 aP; uniform mat4 uVP; uniform float uTime, uPx; out vec3 vCol; out float vA;
void main(){
  vec3 p=aP.xyz; p.y+=sin(uTime*.07+aP.w*60.)*.35; p.x+=cos(uTime*.05+aP.w*40.)*.3;
  vec4 cl=uVP*vec4(p,1.); gl_Position=cl;
  gl_PointSize=clamp((.035+aP.w*.07)*uPx/cl.w,1.,5.);
  float tw=.55+.45*sin(uTime*(1.+aP.w*3.)+aP.w*200.);
  vec3 c=mix(vec3(.55,.65,1.),vec3(1.,.82,.7),fract(aP.w*13.));
  vCol=c*(.1+.35*aP.w)*tw*clamp(1.2-cl.w/150.,0.,1.); vA=1.;
}`;

const VS_FS = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;
const FS_BG = `#version 300 es
precision highp float; out vec4 o;
uniform vec2 uRes; uniform vec2 uHub[3]; uniform float uHubA[3]; uniform vec3 uC1[3]; uniform vec3 uC2[3]; uniform vec3 uTint[3]; uniform float uTime; uniform vec2 uPar;
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+vec2(11.7,3.1); a*=.5; } return s; }
void main(){
  vec2 uv=gl_FragCoord.xy/uRes; float asp=uRes.x/uRes.y; vec2 p=(uv-.5)*vec2(asp,1.);
  vec3 col=mix(vec3(.014,.016,.036),vec3(.003,.004,.011),clamp(length(uv-.5)*1.5,0.,1.));
  float veil=fbm(p*1.3+uPar*.6+uTime*.004); col+=vec3(.02,.026,.07)*pow(veil,2.6)*2.2;
  for(int i=0;i<3;i++){
    vec2 hp=(uHub[i]-.5)*vec2(asp,1.); vec2 d=p-hp; float r=length(d);
    float n=fbm(p*2.4+vec2(float(i)*7.,uTime*.018)+uPar), n2=fbm(p*5.+n*2.+uTime*.02);
    float f=exp(-r*r*2.6), f2=exp(-r*r*.7);
    vec3 c=mix(mix(uC1[i],uC2[i],n),uTint[i],.55);
    col+=c*(.03+.08*uHubA[i])*f*(.35+1.6*n*n2)+c*.014*f2*(.5+n);
  }
  o=vec4(col,1.);
}`;

const FS_DOWN = `#version 300 es
precision highp float; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uFirst; in vec2 vUV; out vec4 o;
vec3 pre(vec3 c){ float l=max(c.r,max(c.g,c.b)); float k=clamp((l-.7)/1.0,0.,1.); return c*k*k*(3.-2.*k)*1.25; }
void main(){
  vec3 c=texture(uTex,vUV).rgb*.25; vec2 t=uTexel;
  vec3 a=texture(uTex,vUV+t*vec2(-1,-1)).rgb, b=texture(uTex,vUV+t*vec2(1,-1)).rgb, d=texture(uTex,vUV+t*vec2(-1,1)).rgb, e=texture(uTex,vUV+t*vec2(1,1)).rgb;
  if(uFirst>.5){ c=pre(texture(uTex,vUV).rgb)*.25; a=pre(a); b=pre(b); d=pre(d); e=pre(e); }
  o=vec4(c+(a+b+d+e)*.1875,1.);
}`;
const FS_UP = `#version 300 es
precision highp float; uniform sampler2D uTex; uniform vec2 uTexel; in vec2 vUV; out vec4 o;
void main(){
  vec2 t=uTexel; vec3 s=texture(uTex,vUV).rgb*4.;
  s+=(texture(uTex,vUV+t*vec2(-1,0)).rgb+texture(uTex,vUV+t*vec2(1,0)).rgb+texture(uTex,vUV+t*vec2(0,-1)).rgb+texture(uTex,vUV+t*vec2(0,1)).rgb)*2.;
  s+=texture(uTex,vUV+t*vec2(-1,-1)).rgb+texture(uTex,vUV+t*vec2(1,-1)).rgb+texture(uTex,vUV+t*vec2(-1,1)).rgb+texture(uTex,vUV+t*vec2(1,1)).rgb;
  o=vec4(s/16.*.78,1.);
}`;
const FS_COMP = `#version 300 es
precision highp float; uniform sampler2D uScene, uBloom; uniform float uTime; uniform vec2 uRes; in vec2 vUV; out vec4 o;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec2 d=vUV-.5; float ca=.0028*dot(d,d)*4.;
  vec3 col=vec3(texture(uScene,vUV+d*ca).r,texture(uScene,vUV).g,texture(uScene,vUV-d*ca).b);
  vec3 bl=texture(uBloom,vUV).rgb; col+=bl*.42;
  col*=1.0; col=aces(col);
  col=pow(col,vec3(.93));
  float v=smoothstep(.95,.25,length(d*vec2(1.,.85))); col*=mix(.55,1.,v);
  col+=(hash(vUV*uRes+fract(uTime)*91.)-.5)*.022;
  o=vec4(col,1.);
}`;
const VS_QUAD = `#version 300 es
out vec2 vUV; void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUV=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;

/* ───────── motor ───────── */
export function createScene(canvas, opts = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserve });
  if (!gl) throw new Error('WebGL2 no disponible');
  const floatOK = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  gl.getExtension('OES_texture_float_linear');

  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => i + 1 + ' ' + l).join('\n')); return s; };
  const prog = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = gl.getUniformLocation(p, a.name); } return { p, u }; };

  const P = {
    part: prog(VS_PART, FS_SPRITE), fil: prog(VS_FIL, FS_LINE), pulse: prog(VS_PULSE, FS_SPRITE), core: prog(VS_CORE, FS_CORE), dust: prog(VS_DUST, FS_SPRITE), orbit: prog(VS_ORBIT, FS_LINE), ground: prog(VS_GROUND, FS_GROUND),
    bg: prog(VS_FS, FS_BG), down: prog(VS_QUAD, FS_DOWN), up: prog(VS_QUAD, FS_UP), comp: prog(VS_QUAD, FS_COMP),
  };
  // el polvo usa su propio VS pero el mismo FS de sprite
  const vao0 = gl.createVertexArray();

  const seedBuf = (n, dims = 4) => { const a = new Float32Array(n * dims); for (let i = 0; i < a.length; i++) a[i] = Math.random(); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); return b; };
  const mkVAO = (buf) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); return v; };
  const vaoPart = mkVAO(seedBuf(N_HUB));
  const dustArr = new Float32Array(N_DUST * 4);
  for (let i = 0; i < N_DUST; i++) { const r = 14 + Math.pow(Math.random(), 0.7) * 70, th = Math.random() * TAU, ph = Math.acos(2 * Math.random() - 1); dustArr[i * 4] = r * Math.sin(ph) * Math.cos(th); dustArr[i * 4 + 1] = r * Math.cos(ph) * 0.55; dustArr[i * 4 + 2] = r * Math.sin(ph) * Math.sin(th); dustArr[i * 4 + 3] = Math.random(); }
  const dustBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, dustBuf); gl.bufferData(gl.ARRAY_BUFFER, dustArr, gl.STATIC_DRAW);
  const vaoDust = mkVAO(dustBuf);
  gl.bindVertexArray(null);

  // textura de datos de sesión
  const dataTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, dataTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, MAXN, ROWS, 0, gl.RGBA, gl.FLOAT, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const data = new Float32Array(MAXN * ROWS * 4);

  // framebuffers HDR + cadena de bloom
  let fbs = null;
  const mkTarget = (w, h) => {
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    if (floatOK) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  };
  let W = 1, H = 1;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, opts.maxDpr || 1.75);
    W = Math.max(2, Math.round(canvas.clientWidth * dpr)); H = Math.max(2, Math.round(canvas.clientHeight * dpr));
    canvas.width = W; canvas.height = H;
    if (fbs) { fbs.scene && gl.deleteTexture(fbs.scene.tex); fbs.levels?.forEach((l) => gl.deleteTexture(l.tex)); }
    fbs = { scene: mkTarget(W, H), levels: [] };
    let w = W, h = H;
    for (let i = 0; i < 6; i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); fbs.levels.push(mkTarget(w, h)); }
  }
  window.addEventListener('resize', resize); resize();

  /* ───── estado de las sesiones ───── */
  const S = new Map();      // id -> estado animado
  let slots = new Array(MAXN).fill(null);   // idx -> id
  const hubs = HUBS.map((p, k) => ({ pos: p.slice(), act: 0, tool: k, working: 0, total: 0 }));
  let focusId = null, focusHub = -1;
  const cam = { yaw: 0.0, pitch: 0.46, dist: 34, tx: 0, ty: 0, tz: -0.6, yawV: 0, tDist: 36, tTarget: [0, 0, -0.6], mx: 0, my: 0, idle: 0 };
  let VP = m4.mul(m4.persp(0.8, 1, 0.1, 400), m4.look([0, 0, 30], [0, 0, 0], [0, 1, 0]));
  let hover = null, selected = null;
  const labelsCb = opts.onLabels || (() => {});

  const R_OF = [1.9, 1.25, 1.9, 0.85];
  const dbg2 = { timeScale: 1, speed: 0.42, g: null, wilt: null, bloom: null, act: null };
  let lastList = [];
  function setSessions(list) {
    lastList = list;
    const per = [[], [], []];
    for (const s of list) per[TOOL_IDX[s.tool]]?.push(s);
    const seen = new Set(), nowMs = Date.now();
    per.forEach((arr, k) => {
      arr.sort((a, b) => b.lastActive - a.lastActive);
      const cap = arr.slice(0, 30);
      const stOrder = { working: 0, idle: 1, away: 2 };
      cap.sort((a, b) => stOrder[a.state] - stOrder[b.state] || b.lastActive - a.lastActive);
      const cnt = { working: 0, idle: 0, away: 0 }; cap.forEach((s) => cnt[s.state]++);
      const idxIn = { working: 0, idle: 0, away: 0 };
      hubs[k].working = cnt.working; hubs[k].total = cap.length; hubs[k].garden = cnt.idle;
      for (const s of cap) {
        seen.add(s.id);
        let e = S.get(s.id);
        const evT = (s.events && s.events.length) ? s.events[s.events.length - 1].t : s.lastActive;
        if (!e) {
          let idx = slots.indexOf(null, 3); if (idx < 0) continue;
          slots[idx] = s.id;
          e = { id: s.id, idx, tool: k, pos: HUBS[k].slice(), act: 0, vis: 0, burst: 9, lastEv: evT, p: 0, hold: 1.2 + Math.random() * 3.4, R: R_OF[0], hid: (hashStr(s.id) % 1000) / 1000, bloom: 0.2, g: 0.3, wilt: 0 };
          S.set(s.id, e);
        } else if (evT > e.lastEv + 50) { e.burst = 0; e.lastEv = evT; }
        e.s = s; e.state = s.state;
        const n = cnt[s.state], j = idxIn[s.state]++;
        e.tp = s.state === 'working' ? 1 : s.state === 'idle' ? 2 : 3;
        const ph = e.force != null ? Math.round(e.force) : e.hold > 0 ? 0 : e.tp;
        e.ringR = ph === 0 ? 3.2 : ph === 1 ? 4.8 : ph === 2 ? 6.4 : 10.5 + (j % 3) * 1.9;
        e.slotA = (j / Math.max(1, n)) * TAU + k * 1.3 + (s.state === 'idle' ? 0.5 : s.state === 'away' ? 1.9 : 0);
        e.dir = 1; e.rate = ph === 1 ? 0.05 : ph === 2 ? 0 : ph === 3 ? 0.9 / Math.pow(e.ringR, 1.5) : 0.03;
        e.yOff = ph === 1 ? 1.7 + Math.sin(j * 2.1 + k) * 1.2 : ph === 2 ? -3.1 + 1.25 * R_OF[2] : ph === 3 ? 0 : 0.8;
        e.incl = ph === 3 ? 0.5 + (j % 3) * 0.25 : 0;
        e.tR = R_OF[ph];
        e.ring = hashStr(s.id) % 3 === 0 ? 1 : 0;
        e.g = dbg2.g ?? clamp(0.3 + (s.steps || 0) / 260, 0.3, 1);
        e.wilt = dbg2.wilt ?? (s.state === 'idle' ? clamp((nowMs - s.lastActive) / (12 * 60e3), 0, 1) : 0);
        e.bloom = dbg2.bloom ?? clamp(0.15 + (s.events?.length || 0) / 14 * 0.85, 0.15, 1);
      }
    });
    for (const [id, e] of [...S]) if (!seen.has(id)) { slots[e.idx] = null; S.delete(id); }
  }
  function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  let angleT = 0;
  function step(dt, t) {
    angleT += dt;
    for (const e of S.values()) {
      if (e.hold > 0) { e.hold -= dt; if (e.hold <= 0 && e.force == null) { const ph = e.tp; e.ringR = ph === 1 ? 4.8 : ph === 2 ? 6.4 : 10.5; e.rate = ph === 1 ? 0.05 : ph === 2 ? 0 : 0.9 / Math.pow(e.ringR, 1.5); e.yOff = ph === 1 ? 1.7 : ph === 2 ? -3.1 + 1.25 * R_OF[2] : 0; e.incl = ph === 3 ? 0.6 : 0; e.tR = R_OF[ph]; } }
      const tp = e.force != null ? e.force : e.hold > 0 ? 0 : e.tp;
      const dp = tp - e.p, mv = dbg2.speed * dt; e.p += Math.abs(dp) < mv ? dp : Math.sign(dp) * mv;
      const ang = e.slotA + angleT * e.rate * e.dir;
      const hp = HUBS[e.tool];
      const tx = hp[0] + Math.cos(ang) * e.ringR, tz = hp[2] + Math.sin(ang) * e.ringR * 0.8, ty = hp[1] + e.yOff + Math.sin(ang) * (e.incl || 0);
      const k = 1 - Math.exp(-dt * 1.3);
      e.pos[0] = lerp(e.pos[0], tx, k); e.pos[1] = lerp(e.pos[1], ty, k); e.pos[2] = lerp(e.pos[2], tz, k);
      const goal = tp === 1 ? 1 : tp === 0 ? 0.5 : tp === 2 ? 0.3 : 0.15;
      e.act = lerp(e.act, e.state === 'working' ? goal : Math.min(goal, 0.3), 1 - Math.exp(-dt * 2.2));
      if (dbg2.act != null) e.act = dbg2.act;
      e.vis = lerp(e.vis, 1, 1 - Math.exp(-dt * 2.0));
      e.R = lerp(e.R, e.tR || R_OF[0], 1 - Math.exp(-dt * 1.4));
      e.burst += dt;
    }
    hubs.forEach((h, k) => { const g = h.total ? h.working / h.total : 0; h.act = lerp(h.act, Math.min(1, g * 1.3 + (h.working > 0 ? 0.2 : 0)), 1 - Math.exp(-dt * 2)); h.gf = lerp(h.gf || 0, h.total ? h.garden / h.total : 0, 1 - Math.exp(-dt * 1.5)); });
  }

  function writeData() {
    data.fill(0);
    const put = (i, row, a, b, c, d) => { const o = row * MAXN * 4 + i * 4; data[o] = a; data[o + 1] = b; data[o + 2] = c; data[o + 3] = d; };
    hubs.forEach((h, k) => { put(k, 0, h.pos[0], h.pos[1], h.pos[2], 0.78 + h.act * 0.08); put(k, 1, 0, 0, 0, h.act); put(k, 2, k, 1, 99, 1); put(k, 3, h.pos[0], h.pos[1], h.pos[2], 0); });
    for (const e of S.values()) {
      const i = e.idx; const hp = HUBS[e.tool];
      const dim = e.id === selected || e.id === hover ? 0.25 : 0;
      put(i, 0, e.pos[0], e.pos[1], e.pos[2], e.R);
      put(i, 1, e.bloom, e.hid, e.ring, Math.min(1, e.act + dim));
      put(i, 2, e.tool, e.vis, e.burst, 0);
      put(i, 3, hp[0], hp[1], hp[2], e.incl || 0);
      put(i, 4, e.p, e.g, e.wilt, e.ringR);
    }
    gl.bindTexture(gl.TEXTURE_2D, dataTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MAXN, ROWS, gl.RGBA, gl.FLOAT, data);
  }

  /* ───── cámara y puntero ───── */
  function updateCam(dt, t) {
    cam.idle += dt;
    if (!cam.dragging) { cam.yaw += (0.018 * dt) + cam.yawV * dt; cam.yawV *= Math.exp(-dt * 2.2); }
    let tgt = [0, 0, -0.6], dist = 34 / Math.min(1, canvas.clientWidth / canvas.clientHeight / 1.55);
    if (focusHub >= 0) { const h = HUBS[focusHub]; tgt = [h[0] * 0.92, h[1], h[2] * 0.92]; dist = 20 / Math.min(1, canvas.clientWidth / canvas.clientHeight / 1.55); }
    if (focusId && S.get(focusId)) { const p = S.get(focusId).pos; tgt = [p[0], p[1], p[2]]; dist = 15; }
    dist *= cam.zoom || 1;
    const k = 1 - Math.exp(-dt * 2.6);
    cam.tx = lerp(cam.tx, tgt[0], k); cam.ty = lerp(cam.ty, tgt[1], k); cam.tz = lerp(cam.tz, tgt[2], k); cam.dist = lerp(cam.dist, dist, k);
    const yaw = cam.yaw + cam.mx * 0.05, pitch = cam.pitch + cam.my * 0.03;
    const e = [cam.tx + cam.dist * Math.cos(pitch) * Math.sin(yaw), cam.ty + cam.dist * Math.sin(pitch), cam.tz + cam.dist * Math.cos(pitch) * Math.cos(yaw)];
    const view = m4.look(e, [cam.tx, cam.ty, cam.tz], [0, 1, 0]);
    VP = m4.mul(m4.persp(0.8, W / H, 0.5, 300), view);
  }
  cam.zoom = 1;
  const rect = () => canvas.getBoundingClientRect();
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false, px: e.clientX, py: e.clientY }; canvas.setPointerCapture(e.pointerId); cam.dragging = true; });
  canvas.addEventListener('pointermove', (e) => {
    const r = rect(); cam.mx = (e.clientX - r.left) / r.width * 2 - 1; cam.my = (e.clientY - r.top) / r.height * 2 - 1;
    if (drag) {
      const dx = e.clientX - drag.px, dy = e.clientY - drag.py; drag.px = e.clientX; drag.py = e.clientY;
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) drag.moved = true;
      if (drag.moved) { cam.yaw -= dx * 0.005; cam.yawV = -dx * 0.005 * 40; cam.pitch = clamp(cam.pitch + dy * 0.004, -0.15, 1.2); }
    }
    hover = pick(e.clientX - r.left, e.clientY - r.top);
    canvas.style.cursor = hover ? 'pointer' : drag?.moved ? 'grabbing' : 'grab';
  });
  canvas.addEventListener('pointerup', (e) => { const r = rect(); if (drag && !drag.moved) opts.onPick?.(pick(e.clientX - r.left, e.clientY - r.top)); drag = null; cam.dragging = false; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.zoom = clamp((cam.zoom || 1) * Math.exp(e.deltaY * 0.0012), 0.35, 1.9); }, { passive: false });

  function screenOf(pos) { const q = m4.proj(VP, pos); if (q[2] <= 0) return null; return { x: (q[0] * 0.5 + 0.5) * canvas.clientWidth, y: (1 - (q[1] * 0.5 + 0.5)) * canvas.clientHeight, w: q[2] }; }
  function pick(x, y) {
    let best = null, bd = 34 * 34;
    for (const e of S.values()) { const s = screenOf(e.pos); if (!s) continue; const d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < bd) { bd = d; best = e.id; } }
    return best;
  }

  /* ───── render ───── */
  const uni = (p, n, f, ...v) => { const l = p.u[n]; if (l != null) gl[f](l, ...v); };
  const setCommon = (pr, t) => {
    gl.useProgram(pr.p);
    uni(pr, 'uVP', 'uniformMatrix4fv', false, new Float32Array(VP)); uni(pr, 'uTime', 'uniform1f', t);
    uni(pr, 'uPx', 'uniform1f', H / (2 * Math.tan(0.4)));
    uni(pr, 'uC1', 'uniform3fv', new Float32Array(C1.flat())); uni(pr, 'uC2', 'uniform3fv', new Float32Array(C2.flat()));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dataTex); uni(pr, 'uData', 'uniform1i', 0);
  };

  function hubTints() {
    return [0, 1, 2].map((k) => { const w = [0, 0, 0, 0]; for (const e of S.values()) if (e.tool === k) { const i = Math.min(2, Math.floor(e.p)), f = Math.min(1, e.p - i); w[i] += 1 - f; w[i + 1] += f; }
      const tot = w[0] + w[1] + w[2] + w[3]; if (!tot) return C1[k]; const c = [0, 0, 0]; for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) c[j] += PAL[i][j] * w[i] / tot; return [0, 1, 2].map((j) => lerp(C1[k][j], c[j], 0.7)); });
  }
  function draw(t) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbs.scene.fb); gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    // fondo
    gl.useProgram(P.bg.p);
    const hs = HUBS.map((h) => { const s = m4.proj(VP, h); return [s[0] * 0.5 + 0.5, s[1] * 0.5 + 0.5]; });
    uni(P.bg, 'uRes', 'uniform2f', W, H); uni(P.bg, 'uTime', 'uniform1f', t);
    uni(P.bg, 'uHub', 'uniform2fv', new Float32Array(hs.flat())); uni(P.bg, 'uHubA', 'uniform1fv', new Float32Array(hubs.map((h) => h.act)));
    uni(P.bg, 'uTint', 'uniform3fv', new Float32Array(hubTints().flat()));
    uni(P.bg, 'uC1', 'uniform3fv', new Float32Array(C1.flat())); uni(P.bg, 'uC2', 'uniform3fv', new Float32Array(C2.flat()));
    uni(P.bg, 'uPar', 'uniform2f', Math.sin(cam.yaw) * 0.8 + cam.mx * 0.03, cam.pitch * 0.8 + cam.my * 0.02);
    gl.bindVertexArray(vao0); gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    // polvo
    setCommon(P.dust, t); gl.bindVertexArray(vaoDust); gl.drawArrays(gl.POINTS, 0, N_DUST);
    setCommon(P.ground, t); gl.uniform1fv(P.ground.u.uGround, new Float32Array(hubs.map((h) => h.gf || 0))); gl.bindVertexArray(vao0); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 3);
    const nS = Math.max(0, slots.reduce((m, v, i) => (v ? i + 1 : m), 3) - 3);
    const dbg = window.__dbg || {};
    if (nS > 0 && !dbg.noSess) {
      setCommon(P.fil, t); gl.bindVertexArray(vao0); gl.drawArraysInstanced(gl.LINE_STRIP, 0, SEG + 1, nS);
      setCommon(P.orbit, t); gl.drawArraysInstanced(gl.LINE_LOOP, 0, ORB, nS);
      setCommon(P.part, t); gl.bindVertexArray(vaoPart);
      gl.uniform1i(P.part.u.uBase, 3); gl.drawArraysInstanced(gl.POINTS, 0, N_SESS, nS);
    }
    if (!dbg.noHub) { setCommon(P.part, t); gl.bindVertexArray(vaoPart); gl.uniform1i(P.part.u.uBase, 0); gl.drawArraysInstanced(gl.POINTS, 0, N_HUB, 3); }
    if (nS > 0) { setCommon(P.pulse, t); gl.bindVertexArray(vao0); gl.drawArraysInstanced(gl.POINTS, 0, PULSES, nS); }
    setCommon(P.core, t); gl.bindVertexArray(vao0); gl.drawArrays(gl.POINTS, 0, 3 + nS);

    // bloom: prefiltro + bajada
    gl.disable(gl.BLEND);
    gl.useProgram(P.down.p); gl.activeTexture(gl.TEXTURE0);
    let src = fbs.scene;
    fbs.levels.forEach((lv, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, lv.fb); gl.viewport(0, 0, lv.w, lv.h);
      gl.bindTexture(gl.TEXTURE_2D, src.tex); uni(P.down, 'uTex', 'uniform1i', 0); uni(P.down, 'uTexel', 'uniform2f', 1 / src.w, 1 / src.h); uni(P.down, 'uFirst', 'uniform1f', i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3); src = lv;
    });
    // subida aditiva
    gl.useProgram(P.up.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = fbs.levels.length - 1; i > 0; i--) {
      const hi = fbs.levels[i], lo = fbs.levels[i - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, lo.fb); gl.viewport(0, 0, lo.w, lo.h);
      gl.bindTexture(gl.TEXTURE_2D, hi.tex); uni(P.up, 'uTex', 'uniform1i', 0); uni(P.up, 'uTexel', 'uniform2f', 1 / hi.w, 1 / hi.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    // composición final
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    gl.useProgram(P.comp.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fbs.scene.tex); uni(P.comp, 'uScene', 'uniform1i', 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, fbs.levels[0].tex); uni(P.comp, 'uBloom', 'uniform1i', 1);
    uni(P.comp, 'uTime', 'uniform1f', t); uni(P.comp, 'uRes', 'uniform2f', W, H);
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0);
  }

  function emitLabels() {
    const out = [];
    for (const e of S.values()) { const s = screenOf(e.pos); if (s) out.push({ id: e.id, x: s.x, y: s.y, w: s.w, R: e.R, e }); }
    for (let k = 0; k < 3; k++) { const s = screenOf([HUBS[k][0], HUBS[k][1] + 2.6, HUBS[k][2]]); if (s) out.push({ hub: k, x: s.x, y: s.y, w: s.w }); }
    labelsCb(out, { phases: PHASES, hover, selected, pxPerUnit: H / (2 * Math.tan(0.4)) / (window.devicePixelRatio ? Math.min(window.devicePixelRatio, opts.maxDpr || 1.75) : 1) });
  }

  let last = performance.now(), running = true, T = 0, frozen = false;
  function frame(ms) {
    if (!running) return;
    const rdt = Math.min(0.05, (ms - last) / 1000); last = ms; const dt = rdt * dbg2.timeScale; T += dt;
    step(dt, T); updateCam(rdt, T); writeData(); draw(T); emitLabels();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    setSessions,
    select(id) { selected = id; focusId = id; if (id) focusHub = -1; },
    focusHub(k) { focusHub = k; focusId = null; },
    reset() { focusHub = -1; focusId = null; cam.zoom = 1; cam.pitch = 0.46; },
    debug: dbg2,
    setForce(id, p) { for (const e of S.values()) if (id == null || e.id === id) { e.force = p; if (p != null) { e.hold = 0; } } setSessions(lastList); },
    relayout() { setSessions(lastList); },
    burst(id) { for (const e of S.values()) if (id == null || e.id === id) e.burst = 0; },
    replayBirth() { for (const e of S.values()) { e.force = null; e.p = 0; e.hold = 1.2 + Math.random() * 3.4; e.pos = HUBS[e.tool].slice(); e.vis = 0; e.burst = 0; } setSessions(lastList); },
    hubs, get floatOK() { return floatOK; },
    setHover(id) { hover = id; },
    advance(sec) { for (let i = 0; i < sec * 20; i++) step(0.05, T += 0.05); },
    stop() { running = false; },
    _cam: cam, _S: S,
  };
}
