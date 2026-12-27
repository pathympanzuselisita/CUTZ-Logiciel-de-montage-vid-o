/**
 * WebGL2 compositor. The preview and the export process run this exact file: only the frame source differs.
 * Internal convention: textures and FBOs are premultiplied, v = 0 is the TOP of the image.
 */
import type { Clip, FaceSample, Grade, MaskInst, Project, Sequence, Track } from './types.ts';
import { clamp, clipPose, ease, val, type Pose } from './anim.ts';
import { clipEnd, srcTime } from './time.ts';
import { nextClip, prevClip } from './timeline.ts';
import { EFFECTS, GLSL_LIB, TRANSITIONS, effectById, transById } from './effects.ts';
import { curveLut, isDefaultGrade, type Lut3 } from './color.ts';
import { TEXT_ANIMS, drawShape, drawText } from './draw.ts';

export interface Frame { img?: TexImageSource; data?: Uint8Array; w: number; h: number; rev: unknown; straight?: boolean; /** see yuvFix */ fix?: number }
export interface FrameSource { frame(key: string, mediaId: string, t: number, c: Clip): Frame | null; lut(path: string): Lut3 | null }
export interface Need { key: string; mediaId: string; t: number; clip: Clip }
export const BLENDS: Record<string, [string, string]> = { normal: ['Normal', 'Normal'], multiply: ['Produit', 'Multiply'], screen: ['Superposition', 'Screen'], overlay: ['Incrustation', 'Overlay'], add: ['Addition', 'Add'], darken: ['Obscurcir', 'Darken'], lighten: ['Éclaircir', 'Lighten'], dodge: ['Densité couleur −', 'Color dodge'], burn: ['Densité couleur +', 'Color burn'], soft: ['Lumière tamisée', 'Soft light'], hard: ['Lumière crue', 'Hard light'], diff: ['Différence', 'Difference'], excl: ['Exclusion', 'Exclusion'], sub: ['Soustraction', 'Subtract'], hue: ['Teinte', 'Hue'], sat: ['Saturation', 'Saturation'], color: ['Couleur', 'Color'], lum: ['Luminosité', 'Luminosity'] };
export const MASKS: Record<MaskInst['shape'], [string, string]> = { rect: ['Rectangle', 'Rectangle'], ellipse: ['Cercle', 'Circle'], linear: ['Linéaire', 'Linear'], mirror: ['Bande', 'Band'], star: ['Étoile', 'Star'], heart: ['Cœur', 'Heart'], path: ['Tracé libre', 'Free path'] };

const VS = `#version 300 es
in vec2 p;out vec2 v;uniform float uFlip;void main(){v=p*.5+.5;gl_Position=vec4(p.x,p.y*uFlip,0,1);}`;
const HEAD = `#version 300 es
precision highp float;precision highp int;precision highp sampler3D;in vec2 v;out vec4 o;uniform vec2 uRes;uniform float uTime;uniform sampler2D uTex;
`;
const PREP = HEAD + `uniform vec4 uCrop;uniform vec2 uFlipHV;uniform float uStraight,uFix,uLens,uAspect;uniform vec4 uKey;uniform float uSim,uSmooth,uSpill,uMatteOn,uMatteInv,uDepthAmt;uniform vec2 uCam;uniform sampler2D uMatte,uDepth;
vec2 cc(vec3 c){return vec2(-.168736*c.r-.331264*c.g+.5*c.b,.5*c.r-.418688*c.g-.081312*c.b);}
vec3 yuvTo(vec3 c,vec3 a,vec3 b){float y=dot(c,a),u=(c.b-y)/(1.-a.b),w=(c.r-y)/(1.-a.r),r=y+(1.-b.r)*w,l=y+(1.-b.b)*u;return clamp(vec3(r,(y-b.r*r-b.b*l)/b.g,l),0.,1.);}
void main(){vec2 u=v;if(uFlipHV.x>.5)u.x=1.-u.x;if(uFlipHV.y>.5)u.y=1.-u.y;if(uLens!=0.){vec2 d=(u-.5)*vec2(uAspect,1);float r=dot(d,d)/(uAspect*uAspect+1.)*4.;float k=uLens>0.?1./(1.+uLens*.35):1.;d*=(1.+uLens*.35*r)*k;u=d/vec2(uAspect,1)+.5;if(u.x<0.||u.y<0.||u.x>1.||u.y>1.){o=vec4(0);return;}}
u=mix(uCrop.xy,uCrop.zw,u);if(uDepthAmt>0.){vec2 q=(u-.5)*(1.-uDepthAmt*.09)+.5;for(int i=0;i<6;i++){float d=texture(uDepth,q).r-.5;q=(u-.5)*(1.-uDepthAmt*.09)+.5+uCam*d*uDepthAmt*.07;}u=q;}
vec4 c=texture(uTex,u);if(uFix!=0.){const vec3 S=vec3(.299,.587,.114),H=vec3(.2126,.7152,.0722);c.rgb=uFix>0.?yuvTo(c.rgb,S,H):yuvTo(c.rgb,H,S);}if(uStraight>.5)c.rgb*=c.a;
if(uKey.a>.5&&c.a>0.){vec3 s=c.rgb/c.a;float d=distance(cc(s),cc(uKey.rgb));float a=smoothstep(uSim*.5,uSim*.5+uSmooth*.5+.002,d);float m=uKey.g>=max(uKey.r,uKey.b)?max(0.,s.g-max(s.r,s.b)):uKey.b>=uKey.r?max(0.,s.b-max(s.r,s.g)):max(0.,s.r-max(s.g,s.b));vec3 q=uKey.g>=max(uKey.r,uKey.b)?vec3(0,1,0):uKey.b>=uKey.r?vec3(0,0,1):vec3(1,0,0);s-=q*m*uSpill;c=vec4(s*c.a*a,c.a*a);}
if(uMatteOn>.5){float m=texture(uMatte,u).r;c*=uMatteInv>.5?1.-m:m;}o=c;}`;
const GRADE = HEAD + GLSL_LIB + `uniform sampler2D uCurve;uniform sampler3D uLut;uniform float uLutOn,uLutMix,uLutN;uniform vec3 uLutMin,uLutMax,uMG,uMO,uLift,uGamma,uGain,uHsl[8];uniform float exposure,brightness,contrast,saturation,vibrance,temperature,tint,highlights,shadows,whites,blacks,sharpness,clarity,vignette,grain,uHslOn;
vec4 cv(float x){float f=clamp(x,0.,1.)*255.;int i=int(f);return mix(texelFetch(uCurve,ivec2(i,0),0),texelFetch(uCurve,ivec2(min(i+1,255),0),0),f-float(i));}
vec3 rgb2hsl(vec3 c){float a=max(c.r,max(c.g,c.b)),b=min(c.r,min(c.g,c.b)),l=(a+b)*.5,d=a-b;if(d<1e-5)return vec3(0,0,l);float s=l>.5?d/(2.-a-b):d/(a+b);float h=a==c.r?(c.g-c.b)/d+(c.g<c.b?6.:0.):a==c.g?(c.b-c.r)/d+2.:(c.r-c.g)/d+4.;return vec3(h/6.,s,l);}
vec3 hsl2rgb(vec3 c){float q=c.z<.5?c.z*(1.+c.y):c.z+c.y-c.z*c.y,p=2.*c.z-q;vec3 t=fract(c.x+vec3(1./3.,0.,-1./3.));return mix(mix(mix(vec3(p),vec3(p+(q-p)*6.)*vec3(1)*(vec3(2./3.)-t)+vec3(p)*(1.-6.*(vec3(2./3.)-t)),step(t,vec3(2./3.))),vec3(q),step(t,vec3(.5))),vec3(p)+(q-p)*6.*t,step(t,vec3(1./6.)));}
void main(){vec4 s=texture(uTex,v);if(s.a<=0.){o=s;return;}vec3 c=s.rgb/s.a;vec2 px=1./uRes;
if(sharpness!=0.){vec3 b=(texture(uTex,v+vec2(px.x,0)).rgb+texture(uTex,v-vec2(px.x,0)).rgb+texture(uTex,v+vec2(0,px.y)).rgb+texture(uTex,v-vec2(0,px.y)).rgb)/4./s.a;c+=(c-b)*sharpness*2.5;}
if(clarity!=0.){vec3 b=vec3(0);for(int i=0;i<24;i++){float r=sqrt(float(i+1)/24.)*.035,a=float(i)*2.4;b+=texture(uTex,v+vec2(cos(a)*uRes.y/uRes.x,sin(a))*r).rgb;}float l=luma(c),d=l-luma(b/24./s.a);c+=d*clarity*1.2*(1.-abs(l-.5)*1.2);}
c=c*uMG+uMO;c=max(c,0.);
c*=exp2(exposure*2.);c*=vec3(1.+temperature*.22,1.+tint*-.14,1.-temperature*.22)*vec3(1.+tint*.07,1.,1.+tint*.07);
c+=brightness*.35;c=(c-.5)*(contrast>0.?1.+contrast*1.2:1.+contrast*.8)+.5;c=max(c,0.);
float l=luma(c);float hi=smoothstep(.45,1.,l),sh=1.-smoothstep(0.,.55,l);c+=c*(highlights*.55*hi)+shadows*.32*sh*(.35+c);c+=whites*.25*smoothstep(.6,1.05,l)+blacks*.2*(1.-smoothstep(0.,.35,l));c=max(c,0.);
c=c+uLift*.4*(1.-clamp(c,0.,1.));c*=1.+uGain;c=pow(max(c,0.),1./max(vec3(.1),1.+uGamma));
l=luma(c);c=mix(vec3(l),c,1.+saturation);float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b));c=mix(vec3(luma(c)),c,1.+vibrance*(1.-clamp(mx-mn,0.,1.))*1.2);c=clamp(c,0.,1.);
if(uHslOn>.5){vec3 h=rgb2hsl(c);float dh=0.,ds=0.,dl=0.;float C[8]=float[8](0.,.083,.167,.333,.5,.667,.75,.875);float w=0.;for(int i=0;i<8;i++){float a=C[i],pv=C[(i+7)%8],nx=C[(i+1)%8];float d=fract(h.x-a+.5)-.5;float r=d<0.?fract(a-pv+1.):fract(nx-a+1.);float k=max(0.,1.-abs(d)/r);dh+=uHsl[i].x*k;ds+=uHsl[i].y*k;dl+=uHsl[i].z*k;}float m=smoothstep(.02,.15,h.y);h.x=fract(h.x+dh*.12*m);h.y=clamp(h.y*(1.+ds*m),0.,1.);h.z=clamp(h.z+dl*.3*m*h.y,0.,1.);c=hsl2rgb(h);}
c=vec3(cv(c.r).r,cv(c.g).g,cv(c.b).b);float l0=luma(c),l1=cv(l0).a;c=l0>.001?c*(l1/l0):c+l1-l0;c=clamp(c,0.,1.);
if(uLutOn>.5){vec3 q=clamp((c-uLutMin)/(uLutMax-uLutMin),0.,1.);c=mix(c,texture(uLut,q*(uLutN-1.)/uLutN+.5/uLutN).rgb,uLutMix);}
if(vignette!=0.){vec2 d=(v-.5)*vec2(1.1,1.);float k=smoothstep(.25,.85,length(d)*1.15);c=vignette>0.?c*(1.-k*vignette):mix(c,vec3(1),-vignette*k);}
if(grain>0.){float n=hash(floor(v*uRes/max(1.,uRes.y/900.))+floor(uTime*24.)*13.7)+hash(floor(v*uRes/max(1.,uRes.y/900.))+floor(uTime*24.)*7.1+3.)-1.;c+=n*grain*.22;}
o=vec4(clamp(c,0.,1.)*s.a,s.a);}`;
const MASK = HEAD + `uniform int uShape,uNP;uniform vec4 uM;uniform vec2 uPts[32];uniform float uRot,uFeather,uRound,uInv,uAsp;
float star(vec2 p){float an=.628318,r=length(p),a=mod(atan(p.x,-p.y),2.*an)-an;p=r*vec2(cos(a),abs(sin(a)));vec2 A=vec2(1,0),B=.42*vec2(cos(an),sin(an));vec2 e=B-A,w=p-A;float d=(e.x*w.y-e.y*w.x)/length(e);return -d;}
float heart(vec2 p){p.y=-p.y+.05;p*=vec2(1.15,1.1);float a=atan(p.x,p.y)/3.14159,r=length(p),h=abs(a);float d=(13.*h-22.*h*h+10.*h*h*h)/(6.-5.*h);return r-d;}
void main(){vec4 s=texture(uTex,v);vec2 d=(v-uM.xy)*vec2(uAsp,1);float c=cos(uRot),n=sin(uRot);d=mat2(c,-n,n,c)*d;vec2 h=vec2(uM.z*uAsp,uM.w)*.5;float e;
if(uShape==0){float r=min(uRound,1.)*min(h.x,h.y);vec2 q=abs(d)-h+r;e=length(max(q,0.))+min(max(q.x,q.y),0.)-r;}else if(uShape==1){vec2 q=d/max(h,1e-4);e=(length(q)-1.)*min(h.x,h.y);}else if(uShape==2)e=d.y;else if(uShape==3)e=abs(d.y)-h.y;else if(uShape==4)e=star(d/max(h,1e-4))*min(h.x,h.y);else if(uShape==5)e=heart(d/max(h,1e-4)*.5)*2.*min(h.x,h.y);
else{e=1e9;float sg=1.;vec2 p=(v-uM.xy+.5);p=((v-uM.xy)*vec2(uAsp,1));p=mat2(c,-n,n,c)*p;for(int i=0,j=uNP-1;i<uNP;j=i,i++){vec2 A=(uPts[i]-.5)*uM.zw*vec2(uAsp,1),B=(uPts[j]-.5)*uM.zw*vec2(uAsp,1),ed=B-A,w=p-A;vec2 b=w-ed*clamp(dot(w,ed)/max(dot(ed,ed),1e-9),0.,1.);e=min(e,dot(b,b));bvec3 k=bvec3(p.y>=A.y,p.y<B.y,ed.x*w.y>ed.y*w.x);if(all(k)||all(not(k)))sg*=-1.;}e=sg*sqrt(e);}
float f=max(uFeather*.35,.0012);float m=1.-smoothstep(-f*.5,f*.5,e);if(uInv>.5)m=1.-m;o=s*m;}`;
const COMP = HEAD + `uniform sampler2D uDst;uniform mat3 uMat[16];uniform int uN,uBlend;uniform float uOp,uBlur,uWipe;uniform vec2 uLs;
float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}vec3 cl(vec3 c){float l=lum(c),n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b));if(n<0.)c=l+(c-l)*l/(l-n);if(x>1.)c=l+(c-l)*(1.-l)/(x-l);return c;}vec3 sl(vec3 c,float l){return cl(c+l-lum(c));}float sa(vec3 c){return max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));}vec3 ss(vec3 c,float s){float n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b));return x>n?(c-n)*s/(x-n):vec3(0);}
vec3 bl(vec3 b,vec3 s){if(uBlend==1)return b*s;if(uBlend==2)return b+s-b*s;if(uBlend==3)return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,b));if(uBlend==4)return min(b+s,1.);if(uBlend==5)return min(b,s);if(uBlend==6)return max(b,s);if(uBlend==7)return min(b/max(1.-s,1e-4),1.);if(uBlend==8)return 1.-min((1.-b)/max(s,1e-4),1.);if(uBlend==9)return mix(b-(1.-2.*s)*b*(1.-b),b+(2.*s-1.)*(mix(((16.*b-12.)*b+4.)*b,sqrt(b),step(.25,b))-b),step(.5,s));if(uBlend==10)return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,s));if(uBlend==11)return abs(b-s);if(uBlend==12)return b+s-2.*b*s;if(uBlend==13)return max(b-s,0.);if(uBlend==14)return sl(ss(s,sa(b)),lum(b));if(uBlend==15)return sl(ss(b,sa(s)),lum(b));if(uBlend==16)return sl(s,lum(b));if(uBlend==17)return sl(b,lum(s));return s;}
vec4 smp(vec2 q){if(q.x>uWipe)return vec4(0);vec2 e=.75*fwidth(q)+1e-6;vec2 a=smoothstep(vec2(0),e,q)*smoothstep(vec2(0),e,1.-q);if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)return vec4(0);return texture(uTex,q)*a.x*a.y;}
void main(){vec4 s=vec4(0);for(int i=0;i<uN;i++){vec3 q=uMat[i]*vec3(v*uRes,1.);if(q.z<=0.)continue;vec2 u=q.xy/q.z;if(uBlur>0.){vec4 k=vec4(0);for(int j=0;j<32;j++){float r=sqrt(float(j)/32.)*uBlur,a=float(j)*2.4;k+=smp(u+vec2(cos(a),sin(a))*r*vec2(uLs.y/uLs.x,1));}s+=k/32.;}else s+=smp(u);}s*=uOp/float(uN);vec4 d=texture(uDst,v);if(uBlend==0){o=s+d*(1.-s.a);return;}if(s.a<=0.){o=d;return;}vec3 cs=s.rgb/s.a,cb=d.a>0.?d.rgb/d.a:vec3(0);vec3 r=(1.-d.a)*cs+d.a*clamp(bl(cb,cs),0.,1.);o=vec4(r*s.a+d.rgb*(1.-s.a),s.a+d.a*(1.-s.a));}`;
const COPY = HEAD + `uniform float uMix;uniform sampler2D uDst;void main(){o=mix(texture(uDst,v),texture(uTex,v),uMix);}`;
const OUT = HEAD + `uniform float uUnmul;uniform vec4 uBg;void main(){vec4 c=texture(uTex,v);if(uUnmul>.5)o=c.a>0.?vec4(c.rgb/c.a,c.a):vec4(0);else o=vec4(c.rgb+uBg.rgb*(1.-c.a),1.);}`;

interface Tex { t: WebGLTexture; w: number; h: number; fb?: WebGLFramebuffer }
const hex = (h: string): [number, number, number] => { const n = parseInt(h.slice(1, 7), 16) || 0; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const GK = ['exposure', 'brightness', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint', 'highlights', 'shadows', 'whites', 'blacks', 'sharpness', 'clarity', 'vignette', 'grain'] as const;

/** Clips that contribute to time t, with the local time to use (transitions extend clips past their edges). */
export function activeOn(tr: Track, t: number): { c: Clip; lt: number; p?: number; other?: { c: Clip; lt: number } } | null {
  for (const c of tr.clips) {
    if (c.disabled) continue;
    const nx = nextClip(tr, c);
    if (nx?.trans && !nx.disabled) { const d = nx.trans.dur, cut = nx.start; if (t >= cut - d / 2 && t < cut + d / 2) return { c, lt: t - c.start, p: (t - cut + d / 2) / d, other: { c: nx, lt: t - nx.start } }; }
    if (t >= c.start - 1e-6 && t < clipEnd(c) - 1e-6 && !(c.trans && prevClip(tr, c) && t < c.start + c.trans.dur / 2 && !prevClip(tr, c)!.disabled)) return { c, lt: t - c.start };
  }
  return null;
}
const isVisual = (t: Track) => t.kind !== 'audio' && !t.hidden;
/** Every media frame needed to draw time t. The caller fetches them, then calls render(). */
export function collect(p: Project, seqId: string, t: number, pre = '', only?: string, out: Need[] = []): Need[] {
  const s = p.sequences[seqId]; if (!s) return out;
  for (const tr of s.tracks) {
    if (only ? tr.id !== only : !isVisual(tr)) continue; const a = activeOn(tr, t); if (!a) continue;
    for (const { c, lt } of a.other ? [a, a.other] : [a]) {
      const st = srcTime(c, lt);
      if (c.type === 'sequence' && c.seqId) collect(p, c.seqId, Math.max(0, st), pre + c.id + '/', c.angle, out);
      else if (c.mediaId && (c.type === 'video' || c.type === 'image')) { out.push({ key: pre + c.id, mediaId: c.mediaId, t: st, clip: c }); if (c.matte) out.push({ key: pre + c.id + ':m', mediaId: c.matte.mediaId, t: st, clip: c }); if (c.depth?.on) out.push({ key: pre + c.id + ':d', mediaId: c.depth.mediaId, t: 0, clip: c }); }
    }
  }
  return out;
}

export class Compositor {
  gl: WebGL2RenderingContext; private progs = new Map<string, { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> } | null>(); private pool: Tex[] = []; private used: Tex[] = [];
  private srcTex = new Map<string, Tex & { rev: unknown; seen: number; mip?: boolean }>(); private cvs = new Map<string, { cv: OffscreenCanvas; key: string; rev: number; seen: number }>(); private curveTex = new Map<string, { t: WebGLTexture; key: string }>(); private luts = new Map<string, { t: WebGLTexture; l: Lut3 }>();
  private vao: WebGLVertexArrayObject; private black: Tex; private n = 0; private hf: boolean; errors = new Map<string, string>(); private p!: Project; private src!: FrameSource; private T = 0;
  constructor(public canvas: OffscreenCanvas | HTMLCanvasElement, opt: { half?: boolean } = {}) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true, premultipliedAlpha: true, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null; if (!gl) throw new Error('WebGL2 indisponible / WebGL2 unavailable'); this.gl = gl;
    this.hf = opt.half !== false && !!gl.getExtension('EXT_color_buffer_float'); gl.getExtension('OES_texture_float_linear');
    this.vao = gl.createVertexArray()!; gl.bindVertexArray(this.vao); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.disable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); this.black = this.mk(1, 1); this.clear(this.black);
  }
  get gpu() { const e = this.gl.getExtension('WEBGL_debug_renderer_info'); return e ? String(this.gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : '?'; }
  private prog(id: string, fs: () => string) {
    let e = this.progs.get(id); if (e !== undefined) return e; const gl = this.gl, p = gl.createProgram()!; const log: string[] = [];
    for (const [ty, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs()]] as const) { const h = gl.createShader(ty)!; gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) log.push(gl.getShaderInfoLog(h) ?? '?'); gl.attachShader(p, h); }
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); e = gl.getProgramParameter(p, gl.LINK_STATUS) ? { p, u: new Map() } : null; if (!e) { this.errors.set(id, log.join('\n') || (gl.getProgramInfoLog(p) ?? '')); console.error('shader', id, this.errors.get(id)); } this.progs.set(id, e); return e;
  }
  /** Forget a compiled effect (used when a plugin is reloaded). */
  forget(id: string) { this.progs.delete('fx:' + id); this.progs.delete('tr:' + id); this.errors.delete('fx:' + id); }
  /** Compile every effect and transition; returns the failures. */
  selfTest() { for (const e of EFFECTS) this.fxProg(e.id); for (const t of TRANSITIONS) this.trProg(t.id); for (const [i, s] of Object.entries({ PREP, GRADE, MASK, COMP, COPY, OUT })) this.prog(i, () => s); return this.errors; }
  private mk(w: number, h: number): Tex { const gl = this.gl, t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); if (this.hf) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); this.par(); const fb = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, w, h, fb }; }
  private par(f: number = this.gl.LINEAR) { const gl = this.gl; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f === gl.NEAREST ? f : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
  private get(w: number, h: number): Tex { const i = this.pool.findIndex(t => t.w === w && t.h === h); const t = i >= 0 ? this.pool.splice(i, 1)[0] : this.mk(w, h); this.used.push(t); return t; }
  private free(t: Tex) { const i = this.used.indexOf(t); if (i >= 0) { this.used.splice(i, 1); this.pool.push(t); } }
  private clear(t: Tex, c = [0, 0, 0, 0]) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb!); gl.clearColor(c[0], c[1], c[2], c[3]); gl.clear(gl.COLOR_BUFFER_BIT); }
  private pass(id: string, fs: () => string, dst: Tex | null, tex: Record<string, Tex | { t: WebGLTexture; d3?: boolean }>, uni: Record<string, number | number[] | Float32Array | { i: number } | { m3: Float32Array } | { v2: Float32Array } | { v3: Float32Array }>, size?: [number, number]): boolean {
    const e = this.prog(id, fs); if (!e) return false; const gl = this.gl; gl.useProgram(e.p); gl.bindVertexArray(this.vao); gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fb! : null); const [w, h] = dst ? [dst.w, dst.h] : size!; gl.viewport(0, 0, w, h);
    const loc = (n: string) => { let l = e.u.get(n); if (l === undefined) { l = gl.getUniformLocation(e.p, n); e.u.set(n, l); } return l; };
    let k = 0; for (const [n, t] of Object.entries(tex)) { const l = loc(n); if (!l) continue; gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture((t as any).d3 ? gl.TEXTURE_3D : gl.TEXTURE_2D, t.t); gl.uniform1i(l, k++); }
    const U: typeof uni = { uFlip: dst ? 1 : -1, uRes: [w, h], uTime: this.T, ...uni };
    for (const [n, x] of Object.entries(U)) { const l = loc(n); if (!l) continue; if (typeof x === 'number') gl.uniform1f(l, x); else if (Array.isArray(x)) (x.length === 2 ? gl.uniform2fv : x.length === 3 ? gl.uniform3fv : gl.uniform4fv).call(gl, l, x); else if ('i' in x) gl.uniform1i(l, x.i); else if ('m3' in x) gl.uniformMatrix3fv(l, false, x.m3); else if ('v2' in x) gl.uniform2fv(l, x.v2); else if ('v3' in x) gl.uniform3fv(l, x.v3); }
    gl.drawArrays(gl.TRIANGLES, 0, 3); return true;
  }
  private fxProg(id: string) { const d = effectById(id)!; return this.prog('fx:' + id, () => this.fxSrc(id)) && d; }
  private fxSrc(id: string) { const d = effectById(id)!; return HEAD + GLSL_LIB + `uniform int uPass;uniform float uMOn;uniform vec4 uFace,uEyes;uniform vec2 uMouth;uniform sampler2D uMatte;uniform vec4 uMCrop;vec4 tex(vec2 u){return texture(uTex,u);}float matte(vec2 u){return uMOn>.5?texture(uMatte,mix(uMCrop.xy,uMCrop.zw,u)).r:0.;}\n` + d.params.map(p => `uniform float ${p.k};`).join('') + (d.colors ?? []).map(c => `uniform vec3 ${c.k};`).join('') + '\n' + d.glsl + '\nvoid main(){o=fx(v);}'; }
  private trProg(id: string) { return this.prog('tr:' + id, () => this.trSrc(id)); }
  private trSrc(id: string) { return HEAD + GLSL_LIB + `uniform sampler2D uB;uniform float P,K,S;uniform vec2 D;vec4 A(vec2 u){return texture(uTex,u);}vec4 B(vec2 u){return texture(uB,u);}\n${transById(id)!.glsl}\nvoid main(){o=tr(v,P);}`; }

  private upload(key: string, f: Frame, mip = false): Tex {
    const gl = this.gl; let e = this.srcTex.get(key); if (e && e.rev === f.rev && e.w === f.w && e.h === f.h) { e.seen = this.n; return e; }
    if (!e || e.w !== f.w || e.h !== f.h) { if (e) gl.deleteTexture(e.t); e = { t: gl.createTexture()!, w: f.w, h: f.h, rev: undefined, seen: 0 }; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, e.t); this.par(); if (f.data) gl.texStorage2D(gl.TEXTURE_2D, mip ? 1 + Math.floor(Math.log2(Math.max(f.w, f.h))) : 1, gl.RGBA8, f.w, f.h); this.srcTex.set(key, e); }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, e.t);
    if (f.data) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, f.w, f.h, gl.RGBA, gl.UNSIGNED_BYTE, f.data); }
    else { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !f.straight); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f.img!); }
    if (mip) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    e.rev = f.rev; e.seen = this.n; return e;
  }
  private canvasTex(key: string, sig: string, draw: (cv: OffscreenCanvas) => void): Tex { let e = this.cvs.get(key); if (!e) { e = { cv: new OffscreenCanvas(4, 4), key: '', rev: 0, seen: 0 }; this.cvs.set(key, e); } if (e.key !== sig) { draw(e.cv); e.key = sig; e.rev++; } e.seen = this.n; return this.upload('cv:' + key, { img: e.cv, w: e.cv.width, h: e.cv.height, rev: e.rev }); }

  /** Draw sequence seqId at time t. Returns the frame as a texture; follow with present() or read(). */
  render(p: Project, seqId: string, t: number, W: number, H: number, src: FrameSource): Tex {
    this.p = p; this.src = src; this.n++; for (const u of [...this.used]) this.free(u);
    const r = this.seq(p.sequences[seqId], t, W, H, '');
    if (this.n % 60 === 0) this.gc(); return r;
  }
  private gc() { const gl = this.gl; for (const [k, e] of this.srcTex) if (this.n - e.seen > 120) { gl.deleteTexture(e.t); this.srcTex.delete(k); } for (const [k, e] of this.cvs) if (this.n - e.seen > 120) this.cvs.delete(k); while (this.pool.length > 14) { const t = this.pool.shift()!; gl.deleteTexture(t.t); gl.deleteFramebuffer(t.fb!); } }
  private seq(s: Sequence | undefined, t: number, W: number, H: number, pre: string, only?: string): Tex {
    let acc = this.get(W, H); this.clear(acc); if (!s) return acc;
    for (const tr of [...s.tracks].reverse()) {
      if (only ? tr.id !== only : !isVisual(tr)) continue; const a = activeOn(tr, t); if (!a) continue; this.T = t;
      if (a.c.type === 'adjustment') { acc = this.adjust(acc, a.c, a.lt, pre); continue; }
      if (a.other) {
        const B = a.other.c, tn = B.trans!; const e1 = this.get(W, H), e2 = this.get(W, H); this.clear(e1); this.clear(e2);
        const A2 = this.layer({ ...a.c, animOut: null, blend: 'normal' }, a.lt, e1, pre, t), B2 = this.layer({ ...B, animIn: null, blend: 'normal' }, a.other.lt, e2, pre, t);
        const mix = this.get(W, H), an = tn.dir * Math.PI / 180, ok = this.trProg(tn.type in {} || transById(tn.type) ? tn.type : 'fade');
        if (ok) this.pass('tr:' + (transById(tn.type) ? tn.type : 'fade'), () => '', mix, { uTex: A2, uB: B2 }, { P: clamp(ease(tn.ease, a.p!)), K: tn.intensity, S: tn.softness, D: [Math.cos(an), Math.sin(an)] }); else this.pass('COPY', () => COPY, mix, { uTex: B2, uDst: A2 }, { uMix: a.p! });
        const out = this.get(W, H); this.pass('COMP', () => COMP, out, { uTex: mix, uDst: acc }, { uMat: { m3: new Float32Array([1 / W, 0, 0, 0, 1 / H, 0, 0, 0, 1]) }, uN: { i: 1 }, uBlend: { i: Object.keys(BLENDS).indexOf(B.blend) }, uOp: 1, uBlur: 0, uWipe: 2, uLs: [W, H] });
        for (const x of [e1, e2, A2, B2, mix, acc]) this.free(x); acc = out;
      } else acc = this.layer(a.c, a.lt, acc, pre, t);
    }
    return acc;
  }
  private adjust(acc: Tex, c: Clip, lt: number, pre: string): Tex {
    const pose = clipPose(c, lt); let cur = this.grade(acc, c, lt, false); cur = this.effects(cur, c, lt, pre, acc); cur = this.masks(cur, c, lt, acc); const op = clamp(val(c, 'opacity', lt) * pose.o); if (cur === acc) return acc;
    const out = this.get(acc.w, acc.h); if (c.masks.length) this.pass('COMP', () => COMP, out, { uTex: cur, uDst: acc }, { uMat: { m3: new Float32Array([1 / acc.w, 0, 0, 0, 1 / acc.h, 0, 0, 0, 1]) }, uN: { i: 1 }, uBlend: { i: 0 }, uOp: op, uBlur: 0, uWipe: 2, uLs: [acc.w, acc.h] }); else this.pass('COPY', () => COPY, out, { uTex: cur, uDst: acc }, { uMix: op }); this.free(cur); this.free(acc); return out;
  }
  private layer(c: Clip, lt: number, acc: Tex, pre: string, seqT: number): Tex {
    const W = acc.w, H = acc.h, k = H / this.p.settings.height, key = pre + c.id; let tex: Tex, fix = 0, straight = false, natural = false, owned = false; const st = srcTime(c, lt);
    if (c.type === 'text' && c.text) {
      const s = c.text; const an: any = {}; if (c.animIn && c.animIn.preset in TEXT_ANIMS && lt < c.animIn.dur) an.in = { p: c.animIn.preset, u: clamp(lt / c.animIn.dur) }; if (c.animOut && c.animOut.preset in TEXT_ANIMS && lt > c.dur - c.animOut.dur) an.out = { p: c.animOut.preset, u: clamp((c.dur - lt) / c.animOut.dur) }; if (c.animLoop?.preset === 'wave') an.loop = { p: 'wave', t: lt / Math.max(0.1, c.animLoop.dur) };
      const hasAnim = [c.animIn, c.animOut, c.animLoop].some(a => a && a.preset in TEXT_ANIMS); if (hasAnim && !an.in && !an.out && !an.loop) an.in = { p: 'charfade', u: 1 }; // keep a constant canvas size during the clip
      const act = s.words && s.highlight !== 'none' ? s.words.filter(w => w.start <= lt).length : 0; const kk = k * Math.min(4, Math.max(1, Math.ceil(val(c, 'scale', lt) * 2) / 2)); const vs = { ...s, size: val(c, 'text.size', lt), letterSpacing: val(c, 'text.letterSpacing', lt), curve: val(c, 'text.curve', lt) };
      tex = this.canvasTex(key, JSON.stringify([vs, kk, act, an]), cv => drawText(cv, vs, kk, lt, an)); natural = true; c = { ...c, sx: c.sx, _k: kk / k } as any;
    } else if ((c.type === 'shape' || c.type === 'solid') && c.shape) { const bg = c.shape.shape.startsWith('bg-'); const live = /waves|rays|mesh/.test(c.shape.shape); const kk = bg ? k : k * Math.min(4, Math.max(1, Math.ceil(val(c, 'scale', lt) * 2) / 2)); tex = this.canvasTex(key, JSON.stringify([c.shape, kk, W, H, live ? Math.round(lt * 60) : 0]), cv => drawShape(cv, c.shape!, kk, [W, H], lt)); natural = !bg; (c as any) = { ...c, _k: kk / k }; }
    else if (c.type === 'sequence' && c.seqId) { const T = this.T; tex = this.seq(this.p.sequences[c.seqId], Math.max(0, st), W, H, key + '/', c.angle); this.T = T; owned = true; }
    else if (c.mediaId) { const f = this.src.frame(key, c.mediaId, st, c); if (!f || !f.w) return acc; const m = this.p.media.find(m => m.id === c.mediaId); const mip = c.type === 'image' && f.h > H * 1.8; tex = this.upload(key, f, mip); straight = !!f.straight; fix = f.fix ?? 0; void m; }
    else return acc;
    const cr = { l: val(c, 'crop.l', lt), t: val(c, 'crop.t', lt), r: val(c, 'crop.r', lt), b: val(c, 'crop.b', lt) }, fw = Math.max(0.01, 1 - cr.l - cr.r), fh = Math.max(0.01, 1 - cr.t - cr.b); const media = c.mediaId ? this.p.media.find(m => m.id === c.mediaId) : null; const nw = (media?.width || tex.w) * fw, nh = (media?.height || tex.h) * fh; const kk = (c as any)._k ?? 1;
    let bw: number, bh: number; if (natural) { bw = tex.w / kk * fw; bh = tex.h / kk * fh; } else if (c.fit === 'stretch') { bw = W; bh = H; } else { const q = c.fit === 'cover' ? Math.max(W / nw, H / nh) : Math.min(W / nw, H / nh); bw = nw * q; bh = nh * q; }
    const sc = Math.max(0.0001, val(c, 'scale', lt)), q = natural ? kk : this.fast ? 1 : Math.min(4, Math.max(1, Math.ceil(sc * Math.max(val(c, 'sx', lt), val(c, 'sy', lt)) * 1.0))); const cap = Math.min(1, 4096 / Math.max(bw * q, bh * q)); const lw = Math.max(1, Math.round(bw * q * cap)), lh = Math.max(1, Math.round(bh * q * cap));
    // 1. crop, flip, lens, key, matte
    const mt = c.matte ? this.src.frame(key + ':m', c.matte.mediaId, st, c) : null, dp = c.depth?.on ? this.src.frame(key + ':d', c.depth.mediaId, 0, c) : null; const mtx = mt?.w ? this.upload(key + ':m', mt) : this.black, dtx = dp?.w ? this.upload(key + ':d', dp) : this.black; const crop = [cr.l, cr.t, 1 - cr.r, 1 - cr.b];
    let L = this.get(lw, lh); const ph = lt / Math.max(c.dur, 0.1) * Math.PI * 2;
    this.pass('PREP', () => PREP, L, { uTex: tex, uMatte: mtx, uDepth: dtx }, { uCrop: crop, uFlipHV: [c.flipH ? 1 : 0, c.flipV ? 1 : 0], uStraight: straight ? 1 : 0, uFix: fix, uLens: val(c, 'lens', lt), uAspect: lw / lh, uKey: [...hex(c.chroma.color), c.chroma.on ? 1 : 0], uSim: val(c, 'chroma.sim', lt), uSmooth: val(c, 'chroma.smooth', lt), uSpill: val(c, 'chroma.spill', lt), uMatteOn: c.matte?.on && mt?.w ? 1 : 0, uMatteInv: c.matte?.invert ? 1 : 0, uDepthAmt: dp?.w ? c.depth!.amount : 0, uCam: [Math.sin(ph), Math.cos(ph) * 0.5] });
    if (owned) this.free(tex);
    this.T = seqT; L = this.grade(L, c, lt, true); L = this.effects(L, c, lt, pre, null, mt?.w ? mtx : null, crop, st, cr); L = this.masks(L, c, lt, null);
    // 2. transform + blend, with optional motion blur from the animated transform
    const pose = this.pose(c, lt), op = clamp(val(c, 'opacity', lt) * pose.o); const mb = val(c, 'motionBlur', lt), N = mb > 0 ? 16 : 1, dt = mb / this.p.settings.fps; const m = new Float32Array(9 * 16); for (let i = 0; i < N; i++) m.set(this.matrix(c, N === 1 ? lt : lt + (i / (N - 1) - 0.5) * dt, bw, bh, W, H, k), i * 9);
    const out = this.get(W, H); this.pass('COMP', () => COMP, out, { uTex: L, uDst: acc }, { uMat: { m3: m }, uN: { i: N }, uBlend: { i: Math.max(0, Object.keys(BLENDS).indexOf(c.blend)) }, uOp: op, uBlur: pose.blur * 0.12, uWipe: pose.wipe >= 1 ? 2 : pose.wipe, uLs: [lw, lh] }); this.free(L); this.free(acc); return out;
  }
  private pose(c: Clip, t: number): Pose { return clipPose(c, t); }
  /** Output pixel → layer uv (homogeneous), including 3D flips around the vertical axis. */
  private matrix(c: Clip, t: number, bw: number, bh: number, W: number, H: number, k: number): Float32Array {
    const p = clipPose(c, t), s = Math.max(1e-4, val(c, 'scale', t) * p.s), sx = Math.max(1e-4, s * val(c, 'sx', t)), sy = Math.max(1e-4, s * val(c, 'sy', t)), a = (val(c, 'rot', t) + p.rot) * Math.PI / 180, x = W / 2 + val(c, 'x', t) * k + p.x * W, y = H / 2 + val(c, 'y', t) * k + p.y * H, co = Math.cos(a), si = Math.sin(a), w = bw * sx, h = bh * sy;
    // forward: unit (u-.5) → rotateY → perspective → rotateZ → translate. Invert the 3×3 homography.
    const ry = p.ry * Math.PI / 180, cy = Math.cos(ry), sy3 = Math.sin(ry), persp = 1 / (2.2 * Math.max(W, H)); const F = [co * w * cy, -si * h, x, si * w * cy, co * h, y, w * sy3 * persp, 0, 1]; F[0] += x * F[6]; F[3] += y * F[6];
    const [A, B, C, D, E, G, I, J, K] = F, d = A * (E * K - G * J) - B * (D * K - G * I) + C * (D * J - E * I), q = Math.abs(d) < 1e-9 ? 0 : 1 / d; const inv = [(E * K - G * J) * q, (C * J - B * K) * q, (B * G - C * E) * q, (G * I - D * K) * q, (A * K - C * I) * q, (C * D - A * G) * q, (D * J - E * I) * q, (B * I - A * J) * q, (A * E - B * D) * q];
    for (let i = 0; i < 3; i++) { inv[i] += 0.5 * inv[6 + i]; inv[3 + i] += 0.5 * inv[6 + i]; } // uv = centred + .5
    if (q === 0) return new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, -1]); return new Float32Array([inv[0], inv[3], inv[6], inv[1], inv[4], inv[7], inv[2], inv[5], inv[8]]);
  }
  private grade(L: Tex, c: Clip, lt: number, own: boolean): Tex {
    const g = c.grade; if (isDefaultGrade(g, Object.keys(c.kf).some(x => x.startsWith('grade.')))) return L;
    const key = JSON.stringify(g.curves); let ct = this.curveTex.get(c.id); const gl = this.gl;
    if (!ct || ct.key !== key) { ct ??= { t: gl.createTexture()!, key: '' }; const m = curveLut(g.curves.rgb), d = new Float32Array(1024); [g.curves.r, g.curves.g, g.curves.b].forEach((x, i) => { const q = curveLut(x); for (let j = 0; j < 256; j++) { const y = clamp(m[j]) * 255, a = Math.floor(y); d[j * 4 + i] = q[a] + (q[Math.min(255, a + 1)] - q[a]) * (y - a); } }); curveLut(g.curves.luma).forEach((v, j) => (d[j * 4 + 3] = v)); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, ct.t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 256, 1, 0, gl.RGBA, gl.FLOAT, d); this.par(gl.NEAREST); ct.key = key; this.curveTex.set(c.id, ct); }
    let lt3 = this.luts.get(''); const l = g.lut ? this.src.lut(g.lut.path) : null;
    if (l) { lt3 = this.luts.get(g.lut!.path); if (!lt3 || lt3.l !== l) { const t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, t); const d = new Float32Array(l.size ** 3 * 4); for (let i = 0; i < l.size ** 3; i++) { d[i * 4] = l.data[i * 3]; d[i * 4 + 1] = l.data[i * 3 + 1]; d[i * 4 + 2] = l.data[i * 3 + 2]; d[i * 4 + 3] = 1; } gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, l.size, l.size, l.size, 0, gl.RGBA, gl.FLOAT, d); for (const a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, a, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); lt3 = { t, l }; this.luts.set(g.lut!.path, lt3); } }
    if (!lt3) { const t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); lt3 = { t, l: { size: 1, data: new Float32Array(3), min: [0, 0, 0], max: [1, 1, 1] } }; this.luts.set('', lt3); }
    const wh = (w: keyof Grade['wheels']) => { const x = [0, 1, 2, 3].map(i => val(c, `grade.wheels.${w}.${i}`, lt)); return [x[0] + x[3], x[1] + x[3], x[2] + x[3]]; }; const hs = new Float32Array(24); let on = 0; for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) { const v = val(c, `grade.hsl.${i}.${j}`, lt); hs[i * 3 + j] = v; if (v) on = 1; }
    const out = this.get(L.w, L.h); this.pass('GRADE', () => GRADE, out, { uTex: L, uCurve: ct, uLut: { t: lt3.t, d3: true } }, { ...Object.fromEntries(GK.map(x => [x, val(c, 'grade.' + x, lt)])), uLutOn: l ? 1 : 0, uLutMix: val(c, 'grade.lutMix', lt), uLutN: lt3.l.size, uLutMin: lt3.l.min, uLutMax: lt3.l.max, uMG: g.match?.gain ?? [1, 1, 1], uMO: g.match?.offset ?? [0, 0, 0], uLift: wh('lift'), uGamma: wh('gamma'), uGain: wh('gain'), uHsl: { v3: hs }, uHslOn: on }); if (own) this.free(L); return out;
  }
  private effects(L: Tex, c: Clip, lt: number, pre: string, keep: Tex | null, matte: Tex | null = null, crop = [0, 0, 1, 1], st = 0, cr = { l: 0, t: 0, r: 0, b: 0 }): Tex {
    void pre; for (const e of c.effects) {
      if (!e.on) continue; const d = effectById(e.type); if (!d) continue; if (d.needs === 'matte' && !matte) continue; const f = d.needs === 'face' ? faceAt(c, st, cr) : null; if (d.needs === 'face' && !f) continue; if (!this.fxProg(e.type)) continue;
      const u: Record<string, any> = { uMOn: matte ? 1 : 0, uMCrop: [c.flipH ? crop[2] : crop[0], c.flipV ? crop[3] : crop[1], c.flipH ? crop[0] : crop[2], c.flipV ? crop[1] : crop[3]], uFace: f?.face ?? [0.5, 0.5, 0, 0], uEyes: f?.eyes ?? [0, 0, 0, 0], uMouth: f?.mouth ?? [0, 0] };
      for (const p of d.params) u[p.k] = val(c, `effects.${e.id}.p.${p.k}`, lt) ?? p.def; for (const q of d.colors ?? []) u[q.k] = hex(e.colors?.[q.k] ?? q.def);
      for (let i = 0; i < (d.passes ?? 1); i++) { const out = this.get(L.w, L.h); this.pass('fx:' + e.type, () => '', out, { uTex: L, uMatte: matte ?? this.black }, { ...u, uPass: { i } }); if (L !== keep) this.free(L); L = out; }
    }
    return L;
  }
  private masks(L: Tex, c: Clip, lt: number, keep: Tex | null): Tex {
    for (const m of c.masks) { const g = (k: string) => val(c, `masks.${m.id}.${k}`, lt), out = this.get(L.w, L.h), pts = new Float32Array(64); (m.path ?? []).slice(0, 32).forEach((q, i) => pts.set(q, i * 2)); this.pass('MASK', () => MASK, out, { uTex: L }, { uShape: { i: Object.keys(MASKS).indexOf(m.shape) }, uNP: { i: Math.min(32, m.path?.length ?? 0) }, uPts: { v2: pts }, uM: [g('x'), g('y'), g('w'), g('h')], uRot: g('rot') * Math.PI / 180, uFeather: g('feather'), uRound: g('round'), uInv: m.invert ? 1 : 0, uAsp: L.w / L.h }); if (L !== keep) this.free(L); L = out; }
    return L;
  }
  present(t: Tex, bg = '#000000') { const cv = this.canvas; if (cv.width !== t.w || cv.height !== t.h) { cv.width = t.w; cv.height = t.h; } this.pass('OUT', () => OUT, null, { uTex: t }, { uUnmul: 0, uBg: [...hex(bg), 1] }, [t.w, t.h]); }
  /** Moving preview on a slow computer: enlarged clips are not computed at a higher resolution. Never set for exports or a picture at rest. */
  fast = false; private sync: WebGLSync | null = null;
  /** Marks the end of the commands sent so far; done() tells when the graphics card has really finished them. */
  mark() { const gl = this.gl; if (this.sync) gl.deleteSync(this.sync); this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); }
  done(): boolean { const gl = this.gl; if (!this.sync) return true; if (!gl.isContextLost() && gl.getSyncParameter(this.sync, gl.SYNC_STATUS) !== gl.SIGNALED) return false; gl.deleteSync(this.sync); this.sync = null; return true; }
  private rd: { t: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number } | null = null;
  /** Read back RGBA8, top row first. alpha=true keeps transparency (straight alpha). */
  read(t: Tex, buf: Uint8Array, alpha: boolean, bg = '#000000') { const gl = this.gl; if (!this.rd || this.rd.w !== t.w || this.rd.h !== t.h) { if (this.rd) { gl.deleteTexture(this.rd.t); gl.deleteFramebuffer(this.rd.fb); } const x = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, t.w, t.h); const fb = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0); this.rd = { t: x, fb, w: t.w, h: t.h }; } this.pass('OUT', () => OUT, this.rd, { uTex: t }, { uUnmul: alpha ? 1 : 0, uBg: [...hex(bg), 1] }); gl.pixelStorei(gl.PACK_ALIGNMENT, 1); gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.UNSIGNED_BYTE, buf); }
}
/** Interpolated face geometry in layer uv space. */
export function faceAt(c: Clip, t: number, cr: { l: number; t: number; r: number; b: number }) {
  const f = c.faces; if (!f?.length) return null; let i = 0; while (i < f.length - 1 && f[i + 1].t <= t) i++; const a = f[i], b = f[Math.min(f.length - 1, i + 1)]; if (Math.min(Math.abs(a.t - t), Math.abs(b.t - t)) > 0.6) return null; const u = b.t > a.t ? clamp((t - a.t) / (b.t - a.t)) : 0, m = <K extends keyof FaceSample>(k: K) => (a[k] as number[]).map((v, j) => v + ((b[k] as number[])[j] - v) * u); const X = (x: number) => { const q = (x - cr.l) / (1 - cr.l - cr.r); return c.flipH ? 1 - q : q; }, Y = (y: number) => { const q = (y - cr.t) / (1 - cr.t - cr.b); return c.flipV ? 1 - q : q; };
  const bx = m('box'), le = m('le'), re = m('re'), mo = m('mouth'); return { face: [X(bx[0] + bx[2] / 2), Y(bx[1] + bx[3] / 2), bx[2] / 2 / (1 - cr.l - cr.r), bx[3] / 2 / (1 - cr.t - cr.b)], eyes: [X(le[0]), Y(le[1]), X(re[0]), Y(re[1])], mouth: [X(mo[0]), Y(mo[1])] };
}
