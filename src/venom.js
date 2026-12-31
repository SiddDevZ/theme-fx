import { clamp, lerp, noise } from "./gl.js";
import { capturePage, warmCapture } from "./capture.js";
import { rng } from "./live.js";
import { ground, isDark, origin, pressed, seenButton, speed } from "./page.js";
import { pieces } from "./words.js";
import { RAYS, bend, blob, clear, fit, paint, patch, point, stage, strip } from "./venom-gl.js";

// a creature that lives in the toggle and wants what is on the page.
// it strikes at real words and pictures, tears them off like paper and eats them. the dark page is what was underneath
// - what happens when is one clock (me.T), so it can be turned round at any moment and gives everything back
// - how it moves is simulated on top of that clock: limbs are ropes with weight, and they get thrown about
// - one canvas, nothing else moves in the browser, so it keeps up with a 120hz screen

const TAU = Math.PI * 2;
let ink = [0.03, 0.03, 0.035];
const WAKE = 0.045;
// how fast the story runs. the limbs keep more of their own speed, so it takes its time but still snaps
const TEMPO = 0.5;
const SNAP = 0.78;

// ---- pictures of the page in both themes, taken when nothing is happening ----

const view = () => {
  const w = document.documentElement.clientWidth;
  const h = window.innerHeight;
  return { w, h, dpr: Math.min(window.devicePixelRatio || 1, 2), key: `${location.pathname}|${w}|${h}|${Math.round(window.scrollY)}` };
};
const unitOf = (v) => clamp(Math.min(v.h, v.w * 1.25) / 900, 0.55, 1.35);

let shooting = null;
async function shoot(dark) {
  const s = stage();
  const v = view();
  if (s.shots[dark]?.key === v.key) return;
  const pic = await capturePage(v.dpr, dark);
  const { gl } = s;
  const tex = s.shots[dark]?.tex || gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  s.shots[dark] = { tex, key: v.key };
}
const prey = (v) => {
  const s = stage();
  if (s.prey?.key !== v.key) s.prey = { key: v.key, list: pieces({ ...v, unit: unitOf(v), avoid: seenButton(), max: v.w < 640 ? 9 : 13 }) };
  return s.prey.list;
};
const ready = () => {
  shooting ||= (async () => {
    ink = ground(true).rgb;
    await shoot(!isDark());
    await shoot(isDark());
    prey(view());
  })()
    .catch(() => {})
    .finally(() => (shooting = null));
  return shooting;
};
let timer = 0;
const soon = (ms = 250) => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (now || document.hidden) return;
    if (window.requestIdleCallback) requestIdleCallback(() => !now && ready(), { timeout: 1200 });
    else ready();
  }, ms);
};

// ---- what is going to happen ----

// a shove: there in two or three frames, too far, then back
const shove = (x, tau = 0.042, w = 40) => (x <= 0 ? 0 : 1 - Math.exp(-x / tau) * Math.cos(x * w));
const ring = (x, tau, w) => (x <= 0 ? 0 : Math.exp(-x / tau) * Math.sin(x * w));

function plan({ w, h, ox, oy, unit, list }) {
  const r = rng(7717);
  const far = Math.max(...[[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => Math.hypot(x - ox, y - oy)));
  // roughly near to far, but it is an animal and not a sweep
  const order = list
    .map((p) => ({ ...p, d: Math.hypot(p.x - ox, p.y - oy) }))
    .sort((a, b) => a.d - b.d)
    .map((p, i) => ({ ...p, rank: i + (r() - 0.5) * 5 }))
    .sort((a, b) => a.rank - b.rank);
  let t = 0.05;
  const grabs = order.map((p, i) => {
    // two or three go together, then a beat
    t += i % 3 === 0 ? 0.05 + 0.025 * r() : 0.01 + 0.012 * r();
    const t0 = i === 0 ? 0.04 : t;
    const th = t0 + 0.055 + (p.d / far) * 0.06;
    const tr = th + 0.055 + 0.06 * r();
    const te = tr + 0.15 + (p.d / far) * 0.1;
    const a = Math.atan2(p.y - oy, p.x - ox);
    return {
      ...p, unit, a, t0, th, tr, te,
      seed: r(),
      side: r() > 0.5 ? 1 : -1,
      arc: 0.1 + 0.2 * r(),
      spin: (r() - 0.5) * 1.9,
      gx: -Math.cos(a) * p.hx * 0.3,
      gy: -Math.sin(a) * p.hy * 0.3,
      pull: (16 + 16 * r()) * unit,
      fat: (9 + 7 * r()) * unit,
      wet: Array.from({ length: 9 }, () => ({ a: a + (r() - 0.5) * 2.6, d: (26 + 105 * r() ** 1.6) * unit, r: (1.6 + 7.5 * r() ** 2.4) * unit })),
      claws: Array.from({ length: 9 }, (_, k) => ({ a: (k / 9) * TAU + (r() - 0.5) * 1.3, len: 0.3 + 1.05 * r() ** 1.4, curl: (r() - 0.5) * 4.4, fat: (1.6 + 4.2 * r() ** 1.6) * unit, seed: r() })),
      // the hole goes on bleeding once the scrap is gone, in jerks
      gush: [0, 0.1 + 0.05 * r(), 0.2 + 0.08 * r(), 0.32 + 0.08 * r()],
      size: (0.75 + 0.5 * r()) * Math.min(270 * unit, far * 0.3),
      rope: null,
    };
  });
  const last = grabs.length ? Math.max(...grabs.map((g) => g.te)) : 0.55;
  const D = last + (grabs.length ? 0.05 : 0.4);

  // the body only grows in lunges. every scrap it swallows is another one, thrown towards the next thing it wants
  const lunges = [
    { t: 0, by: 40 * unit, a: 0, wide: 9 },
    { t: 0.055, by: 46 * unit, a: Math.PI * 0.8, wide: 2.2 },
    { t: 0.1, by: 60 * unit, a: Math.PI * 0.62, wide: 1.1 },
  ];
  const fed = [...grabs].sort((p, q) => p.te - q.te);
  fed.forEach((g, i) => {
    const next = fed[(i + 4) % fed.length];
    lunges.push({ t: g.te - 0.012, by: far * 0.055, a: next.a + (r() - 0.5) * 0.5, wide: 0.5 + 0.5 * r() });
    lunges.push({ t: g.te - 0.012, by: far * 0.022, a: 0, wide: 9 });
  });
  [0.25, 0.13, 0.05].forEach((back, i) => lunges.push({ t: D - back, by: far * (0.13 + 0.06 * i), a: 0, wide: 9 }, { t: D - back + 0.03, by: far * 0.14, a: Math.PI * (0.55 + 0.3 * r()), wide: 0.6 }));

  const limbs = [];
  const N = 30;
  for (let i = 0; i < N; i++) {
    const big = i % 2 === 0;
    limbs.push(limb(r, ((i + (r() - 0.5) * 1.1) / N) * TAU, { len: (big ? 220 + 300 * r() ** 1.5 : 110 + 190 * r()) * unit, fat: (big ? 14 + 13 * r() ** 1.5 : 6 + 6 * r()) * unit, nodes: big ? 13 : 9, unit }));
  }
  // and a few that crawl out of every hole
  for (const g of grabs) for (let i = 0; i < 5; i++) limbs.push({ ...limb(r, g.a + ((i + r() * 0.8) / 5) * TAU, { len: (90 + 170 * r()) * unit, fat: (6 + 8 * r()) * unit, nodes: 10, unit }), from: g });
  const dirs = Array.from({ length: RAYS }, (_, i) => ({ a: (i / RAYS) * TAU, c: Math.cos((i / RAYS) * TAU), s: Math.sin((i / RAYS) * TAU) }));
  for (const l of lunges) l.at = dirs.map((q) => (l.wide > 5 ? 1 : Math.exp(-((Math.atan2(Math.sin(q.a - l.a), Math.cos(q.a - l.a)) / l.wide) ** 2))));
  // the hits you feel
  const knocks = grabs.flatMap((g) => [{ t: g.th, a: g.a, by: 3.2 * unit }, { t: g.tr, a: g.a + Math.PI, by: 5 * unit }]);
  const stops = grabs.filter((_, i) => i % 4 === 1).map((g) => g.th + 0.004);
  return { D, far, grabs, lunges, limbs, dirs, knocks, stops, rim: new Float32Array(RAYS) };
}

function limb(r, a, o) {
  const l = {
    a: ((a % TAU) + TAU) % TAU, len: o.len, fat: o.fat, n: o.nodes,
    lean: (r() - 0.5) * 1.5, bend: (r() - 0.5) * 3, hook: (r() - 0.5) * 4, kink: 0.5 + 0.9 * r(),
    beat: 2.2 + 2.6 * r(), seed: r() * 90, stiff: 0.5 + 0.6 * r(),
    p: new Float32Array(o.nodes * 2), v: new Float32Array(o.nodes * 2), born: false, kids: [],
  };
  const many = o.fat > 9 * o.unit ? 2 : r() < 0.5 ? 1 : 0;
  for (let k = 0; k < many; k++)
    l.kids.push({ at: Math.round(o.nodes * (0.25 + 0.4 * r())), side: k ? -1 : 1, open: 0.5 + 0.8 * r(), n: 7, len: o.len * (0.25 + 0.4 * r()), fat: o.fat * (0.2 + 0.16 * r()), bend: (r() - 0.5) * 4, hook: 0, kink: 0.6, stiff: 0.5, seed: r() * 90, p: new Float32Array(14), v: new Float32Array(14), born: false });
  return l;
}

// where a tip is, at any time. the strike gets faster until it hits, the tear sticks and slips, the haul is a yank
const tipAt = (me, g, t, out) => {
  const tx = g.x + g.gx;
  const ty = g.y + g.gy;
  const bx = Math.cos(g.a);
  const by = Math.sin(g.a);
  if (t <= g.th) {
    const u = clamp((t - g.t0) / (g.th - g.t0)) ** 1.5;
    const side = Math.sin(u * Math.PI) * g.arc * 0.5 * g.side * g.d;
    out[0] = lerp(me.ox, tx, u) - by * side;
    out[1] = lerp(me.oy, ty, u) + bx * side;
  } else if (t <= g.tr) {
    const u = (t - g.th) / (g.tr - g.th);
    const slip = (Math.floor(u * 3) + clamp((u * 3 % 1) * 4)) / 4 + 0.25 * u;
    const e = g.pull * slip + ring(t - g.th, 0.02, 120) * 5 * g.unit;
    out[0] = tx - bx * e;
    out[1] = ty - by * e;
  } else {
    const u = clamp((t - g.tr) / (g.te - g.tr));
    const k = u ** 1.7;
    const side = Math.sin(Math.min(1, u * 1.05) * Math.PI) * g.arc * -g.side * g.d * 0.8;
    out[0] = lerp(tx - bx * g.pull, me.ox, k) - by * side;
    out[1] = lerp(ty - by * g.pull, me.oy, k) + bx * side;
  }
  return out;
};

// ---- one life of it ----

let now = null;

function begin({ origin, toDark, flip, peek }) {
  const s = stage();
  const { canvas } = s;
  const v = view();
  const [ox, oy] = origin;
  const unit = unitOf(v);
  fit(s, v);
  canvas.style.cssText = `position:fixed;left:0;top:0;width:${v.w}px;height:${v.h}px;z-index:2147483000;pointer-events:none`;
  if (!canvas.isConnected) document.body.append(canvas);

  const shots = [s.shots[false], s.shots[true]].map((x) => (x?.key === v.key ? x.tex : null));
  const whole = shots[0] && shots[1];
  const body = plan({ ...v, ox, oy, unit, list: whole ? prey(v) : [] });
  // the clock runs from nothing (0) to everything (D). going to light it runs back
  const me = { ...v, body, ox, oy, unit, toDark, flip, peek, sec: 0, T: toDark ? 0.012 : body.D - 0.05, pace: 1, dir: toDark ? 1 : -1, stop: 0, stops: new Set(), last: null, known: 0, whole, light: whole ? shots[0] : null, done: null, raf: 0, grown: 0, R: 0 };
  now = me;
  const loop = (t) => {
    me.raf = 0;
    if (now !== me) return;
    try {
      if (frame(s, me, t)) me.raf = requestAnimationFrame(loop);
    } catch (e) {
      console.warn("[theme-fx]", e);
      finish(me, true);
    }
  };
  loop(performance.now());
  return new Promise((r) => (me.done = r));
}

function finish(me, arrived) {
  if (now !== me) return;
  now = null;
  cancelAnimationFrame(me.raf);
  const { canvas } = stage();
  if (arrived) {
    // the page takes over in one step, without its own colour fades
    const still = document.createElement("style");
    still.textContent = "*,*::before,*::after{transition:none!important}";
    document.head.append(still);
    me.flip();
    void document.documentElement.offsetWidth;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      still.remove();
      if (!now) canvas.remove();
    }));
  } else canvas.remove();
  me.done?.();
  soon(300);
}

function frame(s, me, t) {
  // real time, always. if the machine is late the creature is further on, not slower
  const dt = me.last === null ? 0.008 : clamp((t - me.last) / 1000, 0.001, 0.06);
  me.last = t;
  const { D } = me.body;
  const steps = Math.max(1, Math.round(dt / 0.0042));
  for (let i = 0; i < steps; i++) move(me, (dt / steps) * SNAP * speed());
  if (!me.peek) {
    if (me.T >= D && me.dir > 0) return void finish(me, me.toDark);
    if (me.T <= 0.004 && me.dir < 0) return void finish(me, !me.toDark);
  } else if (me.dir < 0 && me.T <= 0.004) return void finish(me, false);
  draw(s, me);
  return true;
}

const tip = [0, 0];
function move(me, dt) {
  const { body, unit, ox, oy } = me;
  const { D, grabs, lunges, limbs, rim, dirs, stops } = body;
  me.sec += dt;
  me.pace += ((me.dir > 0 ? 0.88 : -1) - me.pace) * (1 - Math.exp(-dt / (me.sec < 0.02 ? 0.001 : 0.035)));
  let step = (me.pace * dt * TEMPO) / SNAP;
  // a hit stops the world for two frames
  if (me.stop > 0) {
    me.stop -= dt;
    step *= 0.12;
  }
  const was = me.T;
  me.T = clamp(me.T + step, 0, D);
  if (me.peek && me.dir > 0) me.T = Math.min(me.T, WAKE);
  for (const x of stops) if (was < x !== me.T < x && !me.stops.has(x)) (me.stop = 0.02), me.stops.add(x);

  const T = me.T;
  const live = lunges.filter((l) => T > l.t);
  let mean = 0;
  for (let i = 0; i < RAYS; i++) {
    const q = dirs[i];
    let d = 0;
    for (const l of live) d += l.by * l.at[i] * shove(T - l.t);
    // it never holds still
    d *= 1 + (noise(q.c * 1.8 + 9 + me.sec * 2.4, q.s * 1.8 + 5) - 0.5) * 0.34;
    rim[i] = d;
    mean += d / RAYS;
  }
  const kick = mean - me.R;
  me.R = mean;

  const size = clamp(mean / (300 * unit), 0, 1) ** 0.62;
  for (const l of limbs) {
    let x, y, k;
    if (l.from) {
      const g = l.from;
      const R = bleed(g, T, D);
      k = clamp(R / (90 * unit), 0, 1);
      x = g.x + Math.cos(l.a) * R * 0.8;
      y = g.y + Math.sin(l.a) * R * 0.8;
    } else {
      const i = Math.floor((l.a / TAU) * RAYS) % RAYS;
      k = size;
      x = ox + dirs[i].c * rim[i];
      y = oy + dirs[i].s * rim[i];
    }
    if (k < 0.04) {
      l.born = false;
      continue;
    }
    // twitches: mostly it hangs there, then it whips
    const n = noise(me.sec * l.beat + l.seed, l.seed) - 0.5;
    l.dir = l.a + l.lean * 0.5 + n * Math.abs(n) * 9;
    const jolt = Math.abs(kick) > 3 * unit ? kick * 30 : 0;
    chain(l, dt, x, y, l.dir, (l.len * k) / (l.n - 1), k, jolt);
    for (const c of l.kids) {
      const i = c.at * 2;
      const h = Math.atan2(l.p[i + 1] - l.p[i - 1], l.p[i] - l.p[i - 2]);
      chain(c, dt, l.p[i], l.p[i + 1], h + c.side * c.open + (noise(me.sec * 4 + c.seed, 3) - 0.5) * 1.6, (c.len * k) / (c.n - 1), k, 0);
    }
  }
  for (const g of grabs) rope(me, g, dt);
}

const bleed = (g, T, D) => {
  if (T <= g.tr) return 0;
  let k = 0;
  for (const x of g.gush) k += 0.13 * shove(T - g.tr - x, 0.03, 34);
  return g.size * (k + 0.75 * clamp((T - g.tr) / (D - g.tr)) ** 1.8);
};

// joints with weight, on springs that want a crooked shape. loose enough to be thrown
function chain(l, dt, x, y, dir, seg, k, jolt) {
  const { p, v, n } = l;
  const mx = x - p[0];
  const my = y - p[1];
  const swell = l.born ? k / l.k : 1;
  l.k = k;
  p[0] = x;
  p[1] = y;
  let rx = x;
  let ry = y;
  for (let j = 1; j < n; j++) {
    const s = j / (n - 1);
    const h = dir + l.bend * s * s * 0.7 + l.hook * s * s * s * 0.5 + (noise(j * 1.7 + l.seed, 7) - 0.5) * 2 * l.kink;
    rx += Math.cos(h) * seg;
    ry += Math.sin(h) * seg;
    const i = j * 2;
    if (!l.born) {
      p[i] = rx;
      p[i + 1] = ry;
      v[i] = v[i + 1] = 0;
      continue;
    }
    const stiff = lerp(1300, 190, Math.sqrt(s)) * l.stiff;
    const damp = 2 * 0.3 * Math.sqrt(stiff);
    const ride = 1 - 0.3 * s * k;
    p[i] = x + (p[i] + mx * ride - x) * swell;
    p[i + 1] = y + (p[i + 1] + my * ride - y) * swell;
    const throw_ = jolt * (noise(j + l.seed, l.k * 40) - 0.5) * s;
    v[i] += ((rx - p[i]) * stiff - v[i] * damp) * dt - Math.sin(h) * throw_;
    v[i + 1] += ((ry - p[i + 1]) * stiff - v[i + 1] * damp) * dt + Math.cos(h) * throw_;
    p[i] += v[i] * dt;
    p[i + 1] += v[i + 1] * dt;
    const dx = p[i] - p[i - 2];
    const dy = p[i + 1] - p[i - 1];
    const e = Math.hypot(dx, dy) || 1e-3;
    const ok = clamp(e, seg * 0.7, seg * 1.45);
    if (ok !== e) {
      p[i] = p[i - 2] + (dx / e) * ok;
      p[i + 1] = p[i - 1] + (dy / e) * ok;
    }
  }
  l.born = true;
}

// the arm that has hold of something: a rope between the mouth and the tip. slack when thrown, a bar when it pulls
const JOINTS = 17;
function rope(me, g, dt) {
  const T = me.T;
  if (T <= g.t0 || T >= g.te + 0.05) {
    g.rope = null;
    return;
  }
  tipAt(me, g, T, tip);
  const [x, y] = tip;
  const { unit } = me;
  const from = g.a + g.side * (0.25 + g.arc * 2);
  const out = Math.min(me.R * 0.62, Math.hypot(x - me.ox, y - me.oy) * 0.5);
  const ox = me.ox + Math.cos(from) * out;
  const oy = me.oy + Math.sin(from) * out;
  const dx = x - ox;
  const dy = y - oy;
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  const taut = T > g.th && T < g.tr ? 1 : T >= g.tr ? 0.25 : 0;
  const curl = (1 - taut) * d * g.arc * 0.55 * g.side * (T < g.th ? 1 : -1.3);
  const hum = ring(T - g.th, 0.05, 190) * 11 * unit + ring(T - g.tr, 0.07, 90) * 30 * unit;
  const fresh = !g.rope;
  g.rope ||= { p: new Float32Array(JOINTS * 2), v: new Float32Array(JOINTS * 2) };
  const { p, v } = g.rope;
  for (let j = 0; j < JOINTS; j++) {
    const s = j / (JOINTS - 1);
    const b = Math.sin(s * Math.PI);
    const w = (noise(s * 5 + g.seed * 50, me.sec * 3) - 0.5) * 2 * Math.min(d * 0.16, 50 * unit) * b * (1 - taut * 0.72);
    const off = curl * b * (0.6 + 0.8 * s) + w + hum * Math.sin(s * TAU);
    const rx = ox + dx * s + nx * off;
    const ry = oy + dy * s + ny * off;
    const i = j * 2;
    if (fresh || j === 0 || j === JOINTS - 1) {
      p[i] = rx;
      p[i + 1] = ry;
      v[i] = v[i + 1] = 0;
      continue;
    }
    const k = lerp(2600, 14000, taut);
    const damp = 2 * 0.34 * Math.sqrt(k);
    v[i] += ((rx - p[i]) * k - v[i] * damp) * dt;
    v[i + 1] += ((ry - p[i + 1]) * k - v[i + 1] * damp) * dt;
    p[i] += v[i] * dt;
    p[i + 1] += v[i + 1] * dt;
  }
}

// ---- turning that into shapes ----

// knots: a limb is never an even taper
const knot = (u, seed) => 0.72 + 0.62 * noise(u * 7 + seed, seed * 3.1) + 0.25 * noise(u * 19 + seed, 4);

function curve(s, p, n, sub, shape, seed, keep, lead) {
  let m = 0;
  const all = (n - 1) * sub + (lead ? 4 : 0);
  if (lead)
    for (let i = 0; i < 4; i++, m++) point(m, p[0] - lead[0] * (1 - i / 4), p[1] - lead[1] * (1 - i / 4), shape(m / all));
  for (let j = 0; j < n - 1; j++) {
    const a = Math.max(0, j - 1) * 2;
    const b = j * 2;
    const c = (j + 1) * 2;
    const d = Math.min(n - 1, j + 2) * 2;
    for (let k = 0; k < sub; k++, m++) {
      const t = k / sub;
      const t2 = t * t;
      const t3 = t2 * t;
      const w0 = -0.5 * t3 + t2 - 0.5 * t;
      const w1 = 1.5 * t3 - 2.5 * t2 + 1;
      const w2 = -1.5 * t3 + 2 * t2 + 0.5 * t;
      const w3 = 0.5 * t3 - 0.5 * t2;
      point(m, p[a] * w0 + p[b] * w1 + p[c] * w2 + p[d] * w3, p[a + 1] * w0 + p[b + 1] * w1 + p[c + 1] * w2 + p[d + 1] * w3, shape(m / all));
    }
  }
  point(m, p[(n - 1) * 2], p[(n - 1) * 2 + 1], shape(1));
  strip(s, m + 1, seed, keep);
}

// where one point of a torn scrap is. the held end goes first and the rest is dragged after it
const spot = [0, 0, 1];
const pose = [0, 0];
function scrapAt(me, g, lx, ly) {
  const qx = lx - g.gx;
  const qy = ly - g.gy;
  const q = Math.hypot(qx, qy);
  const reach = q / Math.hypot(g.hx, g.hy);
  const t = me.T - 0.016 * reach * (me.dir > 0 ? 1 : -1) * clamp((me.T - g.tr) / 0.03);
  tipAt(me, g, t, pose);
  const held = Math.exp(-q / (55 * me.unit));
  const lift = clamp((t - g.tr) / 0.028);
  const hx = g.x + lx + (pose[0] - g.x - g.gx) * held;
  const hy = g.y + ly + (pose[1] - g.y - g.gy) * held;
  spot[2] = 1 - 0.1 * (1 - held) * (1 - lift);
  if (lift <= 0) {
    spot[0] = hx;
    spot[1] = hy;
    return spot;
  }
  const u = clamp((t - g.tr) / (g.te - g.tr));
  const near = Math.hypot(pose[0] - me.ox, pose[1] - me.oy);
  const scale = clamp(near / (170 * me.unit) + 0.04, 0.04, 1) ** 0.8;
  const a = g.spin * u + Math.sin(u * 9 + g.seed * 9) * 0.12;
  // it folds as it goes
  const fold = Math.sin(qx * 0.035 / me.unit + t * 46 + g.seed * 20) * Math.min(1, u * 5);
  const c = Math.cos(a) * scale * (1 - 0.1 * Math.abs(fold));
  const s = Math.sin(a) * scale;
  const x = pose[0] + c * qx - s * qy;
  const y = pose[1] + s * qx + c * qy + fold * 7 * me.unit * scale;
  spot[0] = lerp(hx, x, lift);
  spot[1] = lerp(hy, y, lift);
  spot[2] = lerp(spot[2], (0.9 + fold * 0.17) * clamp(near / (120 * me.unit) + 0.15), lift);
  return spot;
}

const hung = [0, 0];
function draw(s, me) {
  const { body, unit, w, h, T, ox, oy } = me;
  const { D, grabs, limbs, knocks, rim } = body;
  clear(s);
  const size = clamp(me.R / (300 * unit), 0, 1) ** 0.62;
  const out = 380 * unit;

  let jx = 0;
  let jy = 0;
  for (const k of knocks) {
    const x = T - k.t;
    if (x <= 0 || x > 0.3) continue;
    const e = k.by * Math.exp(-x / 0.045) * Math.cos(x * 85);
    jx += Math.cos(k.a) * e;
    jy += Math.sin(k.a) * e;
  }
  const busy = grabs.filter((g) => T > g.th && T < g.tr + 0.25);
  if (me.light) {
    for (const g of busy) {
      if (T < g.tr) (tipAt(me, g, T, tip), (g.mx = tip[0] - g.x - g.gx), (g.my = tip[1] - g.y - g.gy));
      else {
        const e = -g.pull * Math.exp(-(T - g.tr) / 0.05) * Math.cos((T - g.tr) * 70);
        g.mx = Math.cos(g.a) * e;
        g.my = Math.sin(g.a) * e;
      }
    }
    // the whole sheet jolts, and is dragged along round every grip
    bend(s, w, h, (x, y) => {
      hung[0] = jx;
      hung[1] = jy;
      for (const g of busy) {
        const dx = (x - g.x) / (g.hx + 90 * unit);
        const dy = (y - g.y) / (g.hy + 70 * unit);
        const e = Math.exp(-(dx * dx + dy * dy)) * 0.8;
        hung[0] += g.mx * e;
        hung[1] += g.my * e;
      }
      return hung;
    });
    for (const g of grabs) if (T > g.th) patch(s, g, 0, 1, (x, y) => ((spot[0] = g.x + x + jx), (spot[1] = g.y + y + jy), (spot[2] = 1), spot));
  }
  const holes = s.pn;
  if (me.light) for (const g of grabs) if (T > g.th && T < g.te) patch(s, g, 1, 1, (x, y) => scrapAt(me, g, x, y));

  for (const g of grabs) {
    const hit = shove(T - g.th, 0.016, 60);
    if (hit > 0 && T < g.te + 0.3) for (const b of g.wet) blob(s, g.x + Math.cos(b.a) * b.d * (0.6 + 0.4 * hit), g.y + Math.sin(b.a) * b.d * (0.6 + 0.4 * hit), b.r * hit);
    const R = bleed(g, T, D);
    if (R > 1) {
      blob(s, g.x, g.y, R);
      // wide things bleed all along
      if (g.hx > 70 * unit) (blob(s, g.x - g.hx * 0.6, g.y, R * 0.72), blob(s, g.x + g.hx * 0.6, g.y, R * 0.8));
    }
  }
  for (const l of limbs) {
    if (!l.born || l.p[0] < -out || l.p[1] < -out || l.p[0] > w + out || l.p[1] > h + out) continue;
    const fat = l.fat * lerp(0.3, 1, l.k);
    for (const c of l.kids) curve(s, c.p, c.n, 3, (u) => Math.max(0.2, c.fat * lerp(0.4, 1, l.k) * (1 - u) ** 1.1 * knot(u, c.seed)), c.seed, 0);
    const back = Math.min(fat * 2.6, me.R * 0.8);
    curve(s, l.p, l.n, 3, (u) => Math.max(0.2, fat * (u < 0.16 ? Math.sin((u / 0.16) * 1.5708) : (1 - (u - 0.16) / 0.84) ** 1.35) * knot(u, l.seed)), l.seed, 0, [Math.cos(l.a) * back, Math.sin(l.a) * back]);
  }
  for (const g of grabs) {
    if (!g.rope) continue;
    const on = clamp((T - g.t0) / 0.02) * clamp((g.te + 0.05 - T) / 0.05);
    const { p } = g.rope;
    const thin = T > g.th && T < g.tr ? 0.78 : 1;
    const fat = g.fat * on * thin;
    // a second cord wound round the first
    const q = (g.cord ||= new Float32Array(JOINTS * 2));
    for (let j = 0; j < JOINTS; j++) {
      const a = Math.max(0, j - 1) * 2;
      const b = Math.min(JOINTS - 1, j + 1) * 2;
      const e = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]) || 1;
      const off = Math.sin(j * 1.15 + g.seed * 20 + me.sec * 9) * fat * 0.95;
      q[j * 2] = p[j * 2] - ((p[b + 1] - p[a + 1]) / e) * off;
      q[j * 2 + 1] = p[j * 2 + 1] + ((p[b] - p[a]) / e) * off;
    }
    curve(s, q, JOINTS, 3, (u) => Math.max(0.2, fat * 0.34 * knot(u, g.seed * 7 + 3)), g.seed + 0.3, 1);
    curve(s, p, JOINTS, 3, (u) => Math.max(0.3, fat * lerp(1.25, 0.42, u ** 0.7) * knot(u, g.seed * 40)), g.seed, 1);
    claws(s, me, g, on);
  }

  const dark = s.shots[true]?.key === me.key ? s.shots[true].tex : null;
  me.known = dark ? Math.min(1, me.known + (me.sec < 0.03 ? 1 : 0.12)) : 0;
  paint(s, {
    w, h, unit, ox, oy, rim, holes, dark, light: me.light, plain: ink, known: me.known,
    rough: unit * (5 + 40 * clamp((T - 0.03) / 0.3)),
    all: 420 * unit * clamp((T - (D - 0.06)) / 0.055) ** 2,
  });
}

// splayed out as it comes, shut on what it hits
const claw = new Float32Array(10);
function claws(s, me, g, on) {
  const { T, unit } = me;
  const { p } = g.rope;
  const e = (JOINTS - 1) * 2;
  const head = Math.atan2(p[e + 1] - p[e - 3], p[e] - p[e - 4]);
  const shut = clamp((T - g.th + 0.012) / 0.02);
  const near = Math.hypot(p[e] - me.ox, p[e + 1] - me.oy);
  const scale = T > g.tr ? clamp(near / (170 * unit) + 0.1, 0.1, 1) ** 0.8 : 1;
  const turn = T > g.tr ? g.spin * clamp((T - g.tr) / (g.te - g.tr)) : 0;
  for (const c of g.claws) {
    const wrap = Math.min(Math.abs(g.hx / (Math.cos(c.a) || 0.01)), Math.abs(g.hy / (Math.sin(c.a) || 0.01)), 78 * unit) + 12 * unit;
    const open = Math.atan2(Math.sin(c.a - head), Math.cos(c.a - head)) * 0.42;
    const a = lerp(head + open, c.a + turn, shut);
    const len = lerp(34 * unit, wrap, shut) * c.len * scale * on;
    let x = p[e];
    let y = p[e + 1];
    for (let j = 0; j < 5; j++) {
      claw[j * 2] = x;
      claw[j * 2 + 1] = y;
      const k = a + c.curl * (j / 4) * (shut > 0.5 ? 1 : 0.3) + (noise(j * 2 + c.seed * 30, me.sec * 5) - 0.5) * 0.9;
      x += (Math.cos(k) * len) / 4;
      y += (Math.sin(k) * len) / 4;
    }
    curve(s, claw, 5, 4, (u) => Math.max(0.2, c.fat * scale * on * 1.5 * (1 - u) ** 0.8 * knot(u, c.seed * 9)), c.seed, 2);
  }
}

// ---- the button ----

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let listening = false;
let picked = false;
function listen() {
  if (listening) return;
  listening = true;
  const other = () => (now ? finish(now, now.toDark ? now.dir > 0 && !now.peek : now.dir < 0) : soon());
  window.addEventListener("scroll", other, { passive: true });
  window.addEventListener("resize", other);
  // the finger is down: it is already stirring before the click is a click
  document.addEventListener("pointerdown", (e) => {
    const el = picked && !now && !calm() && !isDark() && e.button === 0 && pressed(e.target);
    if (!el) return;
    begin({ origin: origin(el), toDark: true, flip: () => {}, peek: true });
    const me = now;
    const up = () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setTimeout(() => {
        if (now === me && me.peek) me.dir = -1;
      }, 60);
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  });
  document.addEventListener("pointerover", (e) => picked && !now && pressed(e.target) && ready(), { passive: true });
}

function turn() {
  if (!now || now.peek) return false;
  now.dir *= -1;
  return true;
}

function play({ toDark, origin, flip }) {
  if (now?.peek) {
    // the click arrived: what was stirring is let go
    now.peek = false;
    now.dir = 1;
    now.flip = flip;
  } else begin({ origin, toDark, flip });
}

export const venom = {
  id: "venom",
  name: "Venom",
  async warm() {
    stage();
    listen();
    await warmCapture();
  },
  hold() {
    picked = true;
    soon(80);
  },
  drop() {
    picked = false;
  },
  turn,
  play,
};

export default venom;
