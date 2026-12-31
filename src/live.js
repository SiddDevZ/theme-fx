import { program, clamp } from "./gl.js";
import { speed } from "./page.js";

// effects that play over the real page: the art covers the screen, the theme flips under it, the art leaves.
// everything is on the gpu before the click, so the first frame after it already moves

const CELL = 768;
const STRIDE = 12;
const MAX = 900;

const SPRITE_VS = `#version 300 es
in vec2 a_pos;
layout(location=1) in vec4 a_place; // x, y, half size, turn
layout(location=2) in vec4 a_look;  // layer, open, shade, alpha
layout(location=3) in vec4 a_form;  // squash across, squash along, pivot, invert
uniform vec2 u_size;
out vec2 v_p; flat out vec4 v_look; flat out float v_inv;
void main(){
  vec2 p=a_pos*1.16;
  vec2 q=vec2(p.x*a_form.x,(p.y-a_form.z)*a_form.y)*a_place.z;
  float c=cos(a_place.w),s=sin(a_place.w);
  vec2 px=a_place.xy+vec2(c*q.x-s*q.y,s*q.x+c*q.y);
  v_p=p; v_look=a_look; v_inv=a_form.w;
  gl_Position=vec4(px.x/u_size.x*2.-1.,1.-px.y/u_size.y*2.,0.,1.);
}`;

const SPRITE_FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec2 v_p; flat in vec4 v_look; flat in float v_inv; out vec4 o;
uniform sampler2DArray u_art; uniform float u_shadow;
void main(){
  // a closing flower winds up and its heart swells
  float r=length(v_p), shut=1.-v_look.y, a=shut*1.9*max(0.,1.-r);
  vec2 p=mat2(cos(a),sin(a),-sin(a),cos(a))*v_p*mix(1.,.5+.5*min(r,1.),shut);
  vec2 uv=p*.5+.5;
  vec2 e=step(abs(p),vec2(1.));
  vec4 c=texture(u_art,vec3(uv,v_look.x))*e.x*e.y;
  // turned round, black ink on white becomes white ink on black, and shade fills the cuts either way
  c.rgb*=v_look.z; c.rgb=mix(c.rgb,vec3(c.a)-c.rgb,v_inv);
  vec2 q=uv*.95+vec2(.025,.012); float s=0.;
  for(int i=0;i<4;i++) s+=textureLod(u_art,vec3(clamp(q+vec2(i&1,i>>1)*.05-.025,0.,1.),v_look.x),4.6).a;
  s*=.25*u_shadow*(1.-smoothstep(.92,1.12,max(abs(p.x),abs(p.y))));
  o=(c+vec4(0.,0.,0.,s*(1.-c.a)))*v_look.w;
}`;

const PLATE_VS = `#version 300 es
in vec2 a_pos; uniform vec2 u_size; uniform vec4 u_box; uniform vec3 u_turn; out vec2 v_uv;
void main(){
  v_uv=a_pos*.5+.5;
  vec2 p=u_box.xy+v_uv*u_box.zw-u_turn.xy; float c=cos(u_turn.z),s=sin(u_turn.z);
  vec2 px=u_turn.xy+vec2(c*p.x-s*p.y,s*p.x+c*p.y);
  gl_Position=vec4(px.x/u_size.x*2.-1.,1.-px.y/u_size.y*2.,0.,1.);
}`;

let stage;

function getStage() {
  if (stage && !stage.gl.isContextLost()) return stage;
  const canvas = document.createElement("canvas");
  canvas.dataset.themeFx = "";
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("no webgl2");
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  const plates = gl.createVertexArray();
  gl.bindVertexArray(plates);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const sprites = gl.createVertexArray();
  gl.bindVertexArray(sprites);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const data = new Float32Array(MAX * STRIDE);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(i + 1);
    gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, STRIDE * 4, i * 16);
    gl.vertexAttribDivisor(i + 1, 1);
  }
  gl.bindVertexArray(null);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  stage = { canvas, gl, aniso, plates, sprites, data, buffer, sprite: program(gl, SPRITE_VS, SPRITE_FS), ready: new Map() };
  return stage;
}

async function picture(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return createImageBitmap(await res.blob(), { premultiplyAlpha: "premultiply" });
}

const soft = (st, kind) => {
  const { gl, aniso } = st;
  gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  if (aniso) gl.texParameterf(kind, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  gl.generateMipmap(kind);
};

// effects that use the same flowers share one sheet
function sheet(st, names) {
  const key = names.join();
  if (!st.ready.has(key)) {
    const work = (async () => {
      const { gl } = st;
      const cells = await Promise.all(names.map(picture));
      const art = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, art);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 10, gl.RGBA8, CELL, CELL, cells.length);
      for (const [i, c] of cells.entries()) {
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, art);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, CELL, CELL, 1, gl.RGBA, gl.UNSIGNED_BYTE, c);
        c.close();
        // one upload per frame, so getting ready never stutters the page
        await new Promise((r) => setTimeout(r, 16));
      }
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, art);
      soft(st, gl.TEXTURE_2D_ARRAY);
      return art;
    })();
    work.catch(() => st.ready.delete(key));
    st.ready.set(key, work);
  }
  return st.ready.get(key);
}

function load(fx) {
  const st = getStage();
  if (!st.ready.has(fx.id)) {
    const work = (async () => {
      const { gl } = st;
      const kit = { plates: {}, shaders: {} };
      const [, plates] = await Promise.all([fx.sprites && sheet(st, fx.sprites).then((t) => (kit.art = t)), Promise.all(Object.values(fx.plates || {}).map(picture))]);
      for (const [i, name] of Object.keys(fx.plates || {}).entries()) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, plates[i]);
        soft(st, gl.TEXTURE_2D);
        plates[i].close();
        kit.plates[name] = t;
        await new Promise((r) => setTimeout(r, 16));
      }
      for (const [name, fs] of Object.entries(fx.shaders || {})) kit.shaders[name] = program(gl, PLATE_VS, fs);
      return kit;
    })();
    work.catch(() => st.ready.delete(fx.id));
    st.ready.set(fx.id, work);
  }
  return st.ready.get(fx.id);
}

export const live = (fx) => ({ ...fx, warm: () => load(fx), play: (click) => playLive(fx, click) });

async function playLive(fx, { toDark, origin, flip }) {
  // art that is still on its way is not worth waiting for: the theme just switches
  const kit = await Promise.race([load(fx), new Promise((r) => setTimeout(r, 900))]);
  if (!kit) return flip();
  const st = getStage();
  const { canvas, gl, data } = st;
  const w = document.documentElement.clientWidth;
  const h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;z-index:2147483000`;
  gl.viewport(0, 0, canvas.width, canvas.height);

  const size = [w, h];
  const [ox, oy] = origin;
  const reach = Math.max(...[[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => Math.hypot(x - ox, y - oy)));
  let n = 0;
  const pen = {
    // sizes are half widths in px; pivot -1..1 is the point of the picture that sits on x, y
    sprite(layer, x, y, s, { turn = 0, open = 1, shade = 1, alpha = 1, sx = 1, sy = 1, pivot = 0, invert = 0 } = {}) {
      if (s <= 0.5 || alpha <= 0 || n >= MAX) return;
      const m = s * 1.7;
      if (x < -m || y < -m || x > w + m || y > h + m) return;
      data.set([x, y, s, turn, layer, open, shade, alpha, sx, sy, pivot, invert], n++ * STRIDE);
    },
    flush(shadow = 0.5) {
      if (!n) return;
      st.sprite.use({ u_size: size, u_shadow: shadow });
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, kit.art);
      gl.bindVertexArray(st.sprites);
      gl.bindBuffer(gl.ARRAY_BUFFER, st.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * STRIDE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      n = 0;
    },
    plate(shader, x, y, pw, ph, values = {}, turn = [0, 0, 0]) {
      pen.flush();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      kit.shaders[shader].use({ u_size: size, u_box: [x, y, pw, ph], u_turn: turn, u_dpr: dpr, ...values });
      gl.bindVertexArray(st.plates);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    plates: kit.plates,
  };

  const scene = fx.build({ w, h, ox, oy, reach, toDark, unit: Math.min(h, w * 1.1) / 900 });
  let flipped = false;
  try {
    await new Promise((resolve, reject) => {
      let last = null;
      let t = 0;
      const tick = (now) => {
        try {
          // a slow frame stretches time instead of skipping part of the show
          t += (last === null ? 8 : clamp(now - last, 0, 34)) * speed();
          last = now;
          const p = Math.min(1, t / fx.ms);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          scene.draw(pen, p, t / 1000);
          pen.flush();
          if (!canvas.isConnected) document.body.append(canvas);
          if (!flipped && p >= (scene.flipAt ?? fx.flipAt)) {
            flipped = true;
            flip();
          }
          if (p < 1) requestAnimationFrame(tick);
          else resolve();
        } catch (e) {
          reject(e);
        }
      };
      tick(performance.now());
    });
  } finally {
    canvas.remove();
    if (!flipped) flip();
  }
}

export function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// a settle with one small overshoot
export const spring = (t) => (t <= 0 ? 0 : 1 - Math.exp(-6.2 * t) * Math.cos(7.4 * t));
