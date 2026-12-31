import { program } from "./gl.js";

const SKIN_VS = `#version 300 es
in vec2 a_pos; layout(location=1) in vec4 a_side; layout(location=2) in vec4 a_look;
uniform vec2 u_size; uniform vec3 u_cast;
out vec2 v_side; out float v_v,v_r; out vec4 v_look;
void main(){
  float r=a_side.w, grow=r+1.+u_cast.z;
  vec2 p=a_pos+a_side.xy*a_side.z*grow+u_cast.xy;
  v_side=a_side.xy; v_v=a_side.z*grow; v_r=r; v_look=a_look;
  gl_Position=vec4(p.x/u_size.x*2.-1.,1.-p.y/u_size.y*2.,0.,1.);
}`;

// the drawing half of the creature. it has no idea what is going on, it only draws:
// the light page as a sheet, the dark page wherever the black has got to, torn paper, wet limbs

export const F = 10;
export const MAX = 60000;
export const RAYS = 256;
export const MASS_AT = 0.5;
const PF = 12;
const PAPER_MAX = 9000;
const SHEET = [36, 24];

const NOISE = `
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
`;
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D; out vec4 o;
`;
const AT = "gl_Position=vec4(p.x/u_size.x*2.-1.,1.-p.y/u_size.y*2.,0.,1.);";

const FULL_VS = `#version 300 es
in vec2 a_pos; out vec2 v_uv; void main(){ v_uv=vec2(a_pos.x*.5+.5,.5-a_pos.y*.5); gl_Position=vec4(a_pos,0.,1.); }`;

// how far inside the black a point is. everything adds up in log space, so things that come close grow together like goo
const SOFT = "uniform float u_k; vec4 put(float d){ return vec4(exp(u_k*clamp(d,-90.,60./(u_k*14.))),0.,0.,0.); }";
const BODY_FS = `${HEAD}${SOFT} in vec2 v_uv; uniform sampler2D u_rim; uniform vec2 u_size,u_from;
void main(){
  vec2 d=v_uv*u_size-u_from; float a=atan(d.y,d.x)/6.2831853; a=(a<0.?a+1.:a)*${RAYS}.; float i=floor(a);
  float rim=mix(texelFetch(u_rim,ivec2(int(i)%${RAYS},0),0).r,texelFetch(u_rim,ivec2((int(i)+1)%${RAYS},0),0).r,a-i);
  o=put((rim-length(d))*.85);
}`;
const LIMB_FS = `${HEAD}${SOFT} in vec2 v_side; in float v_v,v_r; in vec4 v_look;
void main(){ if(v_r<1.6) discard; o=vec4(0.,0.,0.,put(v_r*.95-abs(v_v)-1.5).r)*step(.01,v_look.x)*step(v_look.x,.93); }`;
const BLOT_VS = `#version 300 es
in vec2 a_pos; layout(location=1) in vec3 a_blot; uniform vec2 u_size; out vec2 v_d; out float v_r;
void main(){ v_r=a_blot.z; v_d=a_pos*(a_blot.z+70.); vec2 p=a_blot.xy+v_d; ${AT} }`;
const BLOT_FS = `${HEAD}${SOFT} in vec2 v_d; in float v_r; void main(){ o=put(v_r-length(v_d)); }`;

// the black does not spread evenly. it runs along cracks in the page and leaves bits behind
const MASS_FS = `${HEAD}${NOISE} in vec2 v_uv; uniform sampler2D u_sum; uniform vec2 u_size; uniform float u_k,u_rough,u_all,u_unit;
void main(){
  vec2 p=v_uv*u_size/u_unit;
  vec4 sum=texture(u_sum,vec2(v_uv.x,1.-v_uv.y)); float d=log(max(sum.r+sum.a*1.6,1e-7))/u_k;
  vec2 w=vec2(noise(p*.009),noise(p*.009+31.))*95.;
  float a=1.-abs(noise((p+w)*.0165)*2.-1.), b=1.-abs(noise((p+w*.6)*.036+7.)*2.-1.), c=noise(p*.09);
  float vein=pow(a,2.2)*.74+pow(b,2.4)*.26+c*.05;
  o=vec4(d+u_rough*(vein-.45)+u_all,0.,0.,1.);
}`;

const PAGE_FS = `${HEAD} in vec2 v_uv; uniform sampler2D u_page,u_mass; uniform vec2 u_size; uniform vec3 u_plain; uniform float u_known,u_unit,u_flash;
float at(vec2 p){ return texture(u_mass,vec2(p.x/u_size.x,1.-p.y/u_size.y)).r; }
void main(){
  vec2 p=v_uv*u_size; float e=1.5;
  float m=at(p); vec2 g=vec2(at(p+vec2(e,0.))-at(p-vec2(e,0.)),at(p+vec2(0.,e))-at(p-vec2(0.,e)))/(2.*e);
  float gl=length(g), d=m/clamp(gl,.55,3.), in_=clamp(d*1.6+.5,0.,1.);
  float under=smoothstep(-6.*u_unit,5.*u_unit,at(p-vec2(0.,5.*u_unit))/clamp(gl,.9,3.))*.3*smoothstep(-26.*u_unit,-8.*u_unit,m);
  // a fat wet lip along the edge, then the dark page
  float w=17.*u_unit, t=clamp(d/w,0.,1.);
  vec2 s=-g/max(gl,.001); float lean=1.-t; vec3 n=normalize(vec3(s*lean,sqrt(max(.02,1.-lean*lean)))), r=vec3(2.*n.z*n.xy,2.*n.z*n.z-1.);
  float key=smoothstep(.80,.97,dot(r,normalize(vec3(-.52,-.7,.42)))), low=smoothstep(.88,.99,dot(r,normalize(vec3(.8,.45,.2))));
  vec3 lip=vec3(.012,.012,.016)+vec3(.8,.87,1.)*key*.62+vec3(.32,.42,.75)*low*.34;
  vec3 page=mix(u_plain,texture(u_page,v_uv).rgb,u_known);
  vec3 c=mix(lip,page,smoothstep(.75,1.7,d/w));
  o=vec4(c*in_,in_+under*(1.-in_));
}`;

const SHEET_VS = `#version 300 es
in vec2 a_pos; layout(location=1) in vec2 a_uv; uniform vec2 u_size; out vec2 v_uv; void main(){ v_uv=a_uv; vec2 p=a_pos; ${AT} }`;
const SHEET_FS = `${HEAD} in vec2 v_uv; uniform sampler2D u_page; void main(){ o=vec4(texture(u_page,v_uv).rgb,1.); }`;

// torn paper. kind 0 is the hole it leaves, kind 1 the scrap. both share one ragged outline
const PAPER_VS = `#version 300 es
in vec2 a_pos; layout(location=1) in vec4 a_in; layout(location=2) in vec4 a_look; layout(location=3) in vec2 a_shade;
uniform vec2 u_size; out vec4 v_in; out vec4 v_look; out vec2 v_shade;
void main(){ v_in=a_in; v_look=a_look; v_shade=a_shade; vec2 p=a_pos; ${AT} }`;
const PAPER_FS = `${HEAD}${NOISE} in vec4 v_in; in vec4 v_look; in vec2 v_shade; uniform sampler2D u_light,u_dark; uniform vec2 u_size; uniform float u_unit;
void main(){
  // v_in: place in the scrap, half its size. v_look: where it sat on the page, seed, kind
  vec2 l=v_in.xy, h=v_in.zw, s=l/u_unit+v_look.z*61.;
  vec2 q=abs(l)-h+vec2(9.*u_unit); float box=-(length(max(q,0.))+min(max(q.x,q.y),0.)-9.*u_unit);
  float cut=box-u_unit*(noise(s*.055)*13.+noise(s*.21+9.)*5.+noise(s*.7)*1.6-2.);
  float a=clamp(cut*1.4+.5,0.,1.);
  vec2 uv=v_look.xy/u_size;
  if(v_look.w<.5){
    vec3 c=texture(u_dark,uv).rgb;
    float lit=smoothstep(3.2*u_unit,0.,cut);
    c=mix(c,vec3(.80,.79,.77)*(.82+.18*noise(s*1.7)),lit*.95);
    c*=1.-.6*smoothstep(9.*u_unit,2.5*u_unit,cut)*(1.-lit);
    o=vec4(c,1.)*a*v_shade.y; return;
  }
  vec3 c=texture(u_light,uv).rgb;
  c=mix(c,vec3(.90,.895,.885)*(.93+.07*noise(s*1.3)),smoothstep(4.5*u_unit,1.*u_unit,cut));
  c*=clamp(v_shade.x,.12,1.12);
  float shade=smoothstep(-13.*u_unit,3.*u_unit,cut)*.36;
  o=vec4(min(c,1.)*a,a+shade*(1.-a))*v_shade.y;
}`;

// wet black, but sinew under it and not a clean tube
const SKIN_FS = `${HEAD}
in vec2 v_side; in float v_v,v_r; in vec4 v_look;
uniform vec3 u_cast; uniform sampler2D u_mass; uniform vec2 u_px; uniform float u_unit;
float hash(float n){ return fract(sin(n*91.7)*43758.5453); }
float n1(float x){ float i=floor(x),f=fract(x); return mix(hash(i),hash(i+1.),f*f*(3.-2.*f)); }
void main(){
  float d=abs(v_v), u=v_look.x, keep=v_look.y, seed=v_look.z;
  float deep=texture(u_mass,gl_FragCoord.xy/u_px).r;
  float sunk=mix(1.-smoothstep(10.*u_unit,38.*u_unit,deep),1.,keep*(keep>1.5?.5:smoothstep(.42,.8,u)));
  if(u_cast.z>0.){
    float k=1.-clamp((d-v_r*.4)/(v_r*.6+u_cast.z),0.,1.);
    o=vec4(0.,0.,0.,k*k*.32*min(1.,.25+v_r*.12)*smoothstep(0.,.1,u)*smoothstep(1.,.86,u)*(1.-smoothstep(-6.,6.,deep)*(1.-min(keep,1.)*.4))); return;
  }
  float cov=clamp(v_r+.5-d,0.,1.)*min(1.,v_r*1.6)*sunk;
  float v=clamp(v_v/max(v_r,.001),-1.,1.);
  float cord=sin(v*5.+u*17.+seed*40.)*.34+sin(v*9.-u*31.+seed*11.)*.18;
  float w=clamp(v+cord*(1.-v*v)*smoothstep(3.,9.,v_r),-1.,1.);
  float z=sqrt(max(0.,1.-w*w)); vec3 n=vec3(v_side*w,z), r=vec3(2.*z*n.xy,2.*z*z-1.);
  float wob=.45+.75*n1(u*13.+seed*50.);
  float key=smoothstep(.80,.96,dot(r,normalize(vec3(-.52,-.7,.42))))*wob;
  float fill=smoothstep(.86,.99,dot(r,normalize(vec3(.8,.45,.2))));
  vec3 c=vec3(.012,.012,.016)+vec3(.80,.87,1.)*key*.6+vec3(.32,.42,.75)*fill*.3+vec3(.12,.14,.2)*pow(1.-z,2.5)*.5;
  c=mix(vec3(.012),c,smoothstep(.6,2.4,v_r));
  o=vec4(c,1.)*cov;
}`;

let st = null;

export function stage() {
  if (st && !st.gl.isContextLost()) return st;
  const canvas = document.createElement("canvas");
  canvas.dataset.themeFx = "";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("no webgl2");
  if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) throw new Error("no float targets");

  const stream = (floats, stride, parts, usage = gl.DYNAMIC_DRAW) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, floats, usage);
    parts.forEach(([n, off], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, off * 4);
    });
    return { vao, buffer, data: floats };
  };
  const skin = stream(new Float32Array(MAX * F), F, [[2, 0], [4, 2], [4, 6]]);
  const paper = stream(new Float32Array(PAPER_MAX * PF), PF, [[2, 0], [4, 2], [4, 6], [2, 10]]);
  const [sx, sy] = SHEET;
  const sheet = stream(new Float32Array((sx + 1) * (sy + 1) * 4), 4, [[2, 0], [2, 2]]);
  const idx = new Uint16Array(sx * sy * 6);
  for (let y = 0, k = 0; y < sy; y++)
    for (let x = 0; x < sx; x++) {
      const a = y * (sx + 1) + x;
      const c = a + sx + 1;
      idx.set([a, c, a + 1, a + 1, c, c + 1], k);
      k += 6;
    }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  const full = stream(new Float32Array([-1, -1, 3, -1, -1, 3]), 2, [[2, 0]], gl.STATIC_DRAW);
  const blot = stream(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2, [[2, 0]], gl.STATIC_DRAW);
  const blots = new Float32Array(400 * 3);
  const blotBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, blotBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, blots, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);

  const rimTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, rimTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, RAYS, 1, 0, gl.RED, gl.FLOAT, null);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  gl.enable(gl.BLEND);
  st = {
    canvas, gl, skin, paper, sheet, full, blot, blots, blotBuffer, rimTex, shots: {}, n: 0, pn: 0, bn: 0, soft: [],
    use: {
      body: program(gl, FULL_VS, BODY_FS),
      limb: program(gl, SKIN_VS, LIMB_FS),
      blot: program(gl, BLOT_VS, BLOT_FS),
      mass: program(gl, FULL_VS, MASS_FS),
      page: program(gl, FULL_VS, PAGE_FS),
      sheet: program(gl, SHEET_VS, SHEET_FS),
      paper: program(gl, PAPER_VS, PAPER_FS),
      skin: program(gl, SKIN_VS, SKIN_FS),
    },
  };
  return st;
}

export function fit(s, { w, h, dpr }) {
  const { gl, canvas } = s;
  const W = Math.round(w * dpr);
  const H = Math.round(h * dpr);
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const mw = Math.ceil(w * MASS_AT);
  const mh = Math.ceil(h * MASS_AT);
  if (s.soft[0]?.w === mw && s.soft[0]?.h === mh) return;
  for (let i = 0; i < 2; i++) {
    const t = s.soft[i] || { tex: gl.createTexture(), fbo: gl.createFramebuffer() };
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, mw, mh, 0, gl.RGBA, gl.HALF_FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    t.w = mw;
    t.h = mh;
    s.soft[i] = t;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

// ---- filling the buffers ----

export function clear(s) {
  s.n = s.pn = s.bn = 0;
}

const line = [];
export const point = (i, x, y, r) => {
  const q = (line[i] ||= [0, 0, 0]);
  q[0] = x;
  q[1] = y;
  q[2] = r;
};

export function strip(s, m, seed, keep) {
  const { data } = s.skin;
  if (m < 2 || s.n + m * 2 + 2 >= MAX) return;
  for (let i = 0; i < m; i++) {
    const a = line[i ? i - 1 : 0];
    const b = line[i < m - 1 ? i + 1 : i];
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    const e = Math.hypot(dx, dy) || 1;
    dx /= e;
    dy /= e;
    const q = line[i];
    const u = i / (m - 1);
    for (let k = i === 0 ? 0 : 1; k < (i === m - 1 ? 4 : 3); k++) {
      let o = s.n++ * F;
      data[o++] = q[0];
      data[o++] = q[1];
      data[o++] = -dy;
      data[o++] = dx;
      data[o++] = k === 0 || k === 1 ? -1 : 1;
      data[o++] = q[2];
      data[o++] = u;
      data[o++] = keep;
      data[o++] = seed;
      data[o] = 1;
    }
  }
}

export function blob(s, x, y, r) {
  if (r < 0.5 || s.bn >= 400) return;
  s.blots.set([x, y, r], s.bn++ * 3);
}

// a scrap or a hole, as a small cloth. `at` says where a point of it is now
const GX = 9;
const GY = 5;
const net = new Float32Array((GX + 1) * (GY + 1) * 3);
export function patch(s, g, kind, alpha, at) {
  const { data } = s.paper;
  if (s.pn + GX * GY * 6 >= PAPER_MAX) return;
  const pad = 15 * g.unit;
  for (let j = 0, k = 0; j <= GY; j++)
    for (let i = 0; i <= GX; i++, k += 3) {
      const r = at((i / GX * 2 - 1) * (g.hx + pad), (j / GY * 2 - 1) * (g.hy + pad));
      net[k] = r[0];
      net[k + 1] = r[1];
      net[k + 2] = r[2];
    }
  const vert = (i, j) => {
    const k = (j * (GX + 1) + i) * 3;
    const lx = (i / GX * 2 - 1) * (g.hx + pad);
    const ly = (j / GY * 2 - 1) * (g.hy + pad);
    let o = s.pn++ * PF;
    data[o++] = net[k];
    data[o++] = net[k + 1];
    data[o++] = lx;
    data[o++] = ly;
    data[o++] = g.hx;
    data[o++] = g.hy;
    data[o++] = g.x + lx;
    data[o++] = g.y + ly;
    data[o++] = g.seed;
    data[o++] = kind;
    data[o++] = net[k + 2];
    data[o] = alpha;
  };
  for (let j = 0; j < GY; j++)
    for (let i = 0; i < GX; i++) {
      vert(i, j);
      vert(i, j + 1);
      vert(i + 1, j);
      vert(i + 1, j);
      vert(i, j + 1);
      vert(i + 1, j + 1);
    }
}

export function bend(s, w, h, move) {
  const { data } = s.sheet;
  const [sx, sy] = SHEET;
  for (let j = 0, k = 0; j <= sy; j++)
    for (let i = 0; i <= sx; i++, k += 4) {
      // past the screen on every side, so a jolt never shows what is behind the sheet
      const x = (w * i) / sx + (i === 0 ? -60 : i === sx ? 60 : 0);
      const y = (h * j) / sy + (j === 0 ? -60 : j === sy ? 60 : 0);
      const d = move(x, y);
      data[k] = x + d[0];
      data[k + 1] = y + d[1];
      data[k + 2] = x / w;
      data[k + 3] = y / h;
    }
}

// ---- one frame ----

export function paint(s, { w, h, unit, ox, oy, rim, rough, all, dark, light, plain, known, holes }) {
  const { gl, use, canvas } = s;
  const size = [w, h];
  const k = 0.085 / unit;
  gl.bindBuffer(gl.ARRAY_BUFFER, s.skin.buffer);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, s.skin.data, 0, s.n * F);
  gl.bindBuffer(gl.ARRAY_BUFFER, s.blotBuffer);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, s.blots, 0, s.bn * 3);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, s.rimTex);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, RAYS, 1, gl.RED, gl.FLOAT, rim);

  // where the black is
  gl.bindFramebuffer(gl.FRAMEBUFFER, s.soft[0].fbo);
  gl.viewport(0, 0, s.soft[0].w, s.soft[0].h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  // a limb crosses itself where it bends, so limbs take the most and not the sum
  gl.blendEquationSeparate(gl.FUNC_ADD, gl.MAX);
  use.body.use({ u_rim: s.rimTex, u_size: size, u_from: [ox, oy], u_k: k });
  gl.bindVertexArray(s.full.vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  use.limb.use({ u_size: size, u_cast: [0, 0, 60 * unit], u_k: k });
  gl.bindVertexArray(s.skin.vao);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, s.n);
  if (s.bn) {
    use.blot.use({ u_size: size, u_k: k });
    gl.bindVertexArray(s.blot.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, s.bn);
  }
  gl.blendEquation(gl.FUNC_ADD);
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, s.soft[1].fbo);
  use.mass.use({ u_sum: s.soft[0].tex, u_size: size, u_k: k, u_rough: rough, u_all: all, u_unit: unit });
  gl.bindVertexArray(s.full.vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.enable(gl.BLEND);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  if (light) {
    use.sheet.use({ u_page: light, u_size: size });
    gl.bindVertexArray(s.sheet.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, s.sheet.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, s.sheet.data);
    gl.drawElements(gl.TRIANGLES, SHEET[0] * SHEET[1] * 6, gl.UNSIGNED_SHORT, 0);
  }
  const scraps = (from, to) => {
    if (to <= from) return;
    use.paper.use({ u_light: light, u_dark: dark, u_size: size, u_unit: unit });
    gl.bindVertexArray(s.paper.vao);
    gl.drawArrays(gl.TRIANGLES, from, to - from);
  };
  if (s.pn) {
    gl.bindBuffer(gl.ARRAY_BUFFER, s.paper.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, s.paper.data, 0, s.pn * PF);
  }
  scraps(0, holes);
  use.page.use({ u_page: dark || s.soft[1].tex, u_mass: s.soft[1].tex, u_size: size, u_plain: plain, u_known: dark ? known : 0, u_unit: unit });
  gl.bindVertexArray(s.full.vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  scraps(holes, s.pn);
  gl.bindVertexArray(s.skin.vao);
  const px = [canvas.width, canvas.height];
  use.skin.use({ u_size: size, u_cast: [0, 5 * unit, 12 * unit], u_mass: s.soft[1].tex, u_px: px, u_unit: unit });
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, s.n);
  use.skin.use({ u_size: size, u_cast: [0, 0, 0], u_mass: s.soft[1].tex, u_px: px, u_unit: unit });
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, s.n);
}
