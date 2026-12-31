import { clamp, lerp, smooth } from "./gl.js";
import { live } from "./live.js";

// a scruffy, very happy cat walks past the camera and its fur wipes the page.
// the black one brings dark, the white one with the muddy paws brings light
const WIDE = 4 / 3;
const FS = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 o;
uniform sampler2D u_front,u_back; uniform vec2 u_size; uniform float u_x,u_y,u_hf,u_len,u_t,u_step,u_dpr;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec4 pic(sampler2D t,vec2 uv){ vec2 e=step(0.,uv)*step(uv,vec2(1.)); return texture(t,uv)*e.x*e.y; }
float hump(float x,float a,float b,float s){ return smoothstep(a-s,a+s,x)*(1.-smoothstep(b-s,b+s,x)); }
// a leg swings from the shoulder down, and its paw lifts on the way forward
vec2 leg(vec2 uv,float a,float b,float top,float ph){
  float k=hump(uv.x,a,b,.035)*smoothstep(top,1.02,uv.y); k*=k;
  return vec2(sin(ph)*.062,max(0.,cos(ph))*.05)*k;
}
void main(){
  vec2 px=v_uv*u_size; float wide=u_hf*${WIDE.toFixed(5)}, x=px.x-u_x, y=px.y-u_y;
  float along=x/u_hf;
  // the spine: a slow wave through the body, two dips for every full step
  y+=u_hf*(.0075*sin(u_step*2.-along*1.6)+.004*sin(u_step-along*2.4));
  vec2 uf=vec2(x/wide,y/u_hf);
  vec2 f=uf;
  // the head nods and leans on its own, a beat behind the shoulders
  vec2 c=vec2(.335,.42); vec2 q=(uf-c)*vec2(${WIDE.toFixed(5)},1.); float head=1.-smoothstep(.14,.50,length(q));
  head*=1.-smoothstep(.40,.62,uf.x);
  float an=(.045*sin(u_step-.7)+.03*sin(u_t*1.7))*head; q=mat2(cos(an),-sin(an),sin(an),cos(an))*q;
  f=c+q/vec2(${WIDE.toFixed(5)},1.)+vec2(.006*sin(u_step-.4),.011*sin(u_step*2.-.9))*head;
  f+=leg(uf,.17,.40,.60,u_step)+leg(uf,.43,.63,.66,u_step+3.1416);
  vec4 front=pic(u_front,f)*(1.-smoothstep(.80,.97,uf.x));

  float tail=wide*.84+u_len;
  vec2 ub=vec2((x-tail)/wide,y/u_hf), b=ub;
  float whip=pow(max(ub.x-.50,0.)*2.,1.6); b.y+=sin(u_t*3.1-ub.x*3.4)*.075*whip; b.x+=cos(u_t*3.1-ub.x*3.4)*.02*whip;
  b+=leg(ub,.14,.40,.60,u_step+2.2)+leg(ub,.50,.70,.60,u_step+5.3);
  vec4 back=pic(u_back,b)*smoothstep(.0,.16,ub.x);

  // the middle is its own flank over and over, two copies fading through each other so no seam shows
  float k=(uf.x-.66)/.26, on=smoothstep(.74,.86,uf.x)*(1.-smoothstep(tail+wide*.17,tail+wide*.27,x));
  float g=fract(k), g2=fract(k+.5), w=smoothstep(0.,1.,abs(g*2.-1.));
  // and it comes down to meet the lower line of the rump
  float yy=uf.y+sin(k*2.3)*.01-.085*smoothstep(tail-wide*.16,tail+wide*.13,x);
  vec4 mid=mix(textureGrad(u_front,vec2(.70+g*.26,yy),dFdx(uf),dFdy(uf)),textureGrad(u_front,vec2(.70+g2*.26,yy+.015),dFdx(uf),dFdy(uf)),w)*on*step(0.,yy)*step(yy,1.);
  vec4 s=mid; s=back+s*(1.-back.a); s=front+s*(1.-front.a);
  // the grain of a cheap camera, at the size of the screen, so it never looks blown up
  float n=hash(floor(px*u_dpr/1.5)+floor(u_t*24.)*7.3)-.5;
  s.rgb+=n*.055*s.a;
  o=vec4(clamp(s.rgb,0.,s.a),s.a);
}`;

// one curve through a few places, with no corner in its speed anywhere
function path(keys) {
  return (t) => {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const [t0, a, va] = keys[i];
    const [t1, b, vb] = keys[i + 1];
    const d = t1 - t0;
    const s = clamp((t - t0) / d);
    const s2 = s * s;
    const s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * d * va + (-2 * s3 + 3 * s2) * b + (s3 - s2) * d * vb;
  };
}

export const cat = live({
  id: "cat",
  name: "Cat",
  ms: 3150,
  flipAt: 0.6,
  plates: {
    "cat-front": new URL("../assets/cat-front.webp", import.meta.url).href,
    "cat-back": new URL("../assets/cat-back.webp", import.meta.url).href,
    "catw-front": new URL("../assets/catw-front.webp", import.meta.url).href,
    "catw-back": new URL("../assets/catw-back.webp", import.meta.url).href,
  },
  shaders: { cat: FS },
  build({ w, h, toDark }) {
    const small = Math.min(h * 1.12, w * 1.75);
    const big = h * 1.82;
    const LEN = 0.7; // extra middle, in cat heights
    const pose = Math.min(w * 0.02, (w - small * WIDE) * 0.35);
    const rump = -(WIDE * 0.84 + LEN);
    const end = rump - WIDE * 1.02;
    // where the nose is, in cat heights from the pose
    const at = path([
      [0, (w * 1.0 - pose) / small, -2.6],
      [0.95, 0.05, -0.2],
      [1.45, -0.07, -0.42],
      [2.35, rump * 0.72, -2.1],
      [3.15, end, -1.35],
    ]);
    const place = (s) => {
      const u = at(s);
      // it comes right up to the lens as it passes, then there is a whole cat again for the tail
      const near = smooth(-0.1, -0.78, u) * (1 - 0.78 * smooth(rump * 0.9, rump - 0.7, u));
      const hf = lerp(small, big, near);
      return { u, hf, x: pose + u * hf, y: lerp(h * 1.075 - small * 0.96, -h * 0.335, near) };
    };
    let flipAt = 0.6;
    for (let i = 0; i < 400; i++) {
      const q = place((i / 400) * 3.15);
      // flip once the face is out and only flank is left on screen
      if (q.x + q.hf * WIDE * 0.7 < 0) {
        flipAt = (i - 3) / 400;
        break;
      }
    }
    return {
      flipAt,
      draw(pen, p, sec) {
        const c = toDark ? "cat" : "catw";
        const { u, hf, x, y } = place(sec);
        // steps follow the ground covered, so the paws never skate
        pen.plate("cat", 0, 0, w, h, { u_front: pen.plates[`${c}-front`], u_back: pen.plates[`${c}-back`], u_x: x, u_y: y, u_hf: hf, u_len: LEN * hf, u_t: sec, u_step: -u * 5.2 });
      },
    };
  },
});

export default cat;
