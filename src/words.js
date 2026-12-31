// what there is on the page to grab: real words, pictures and icons, as rects on screen

const SEEN = "img,svg,canvas,h1,h2,h3,h4,p,button,a,span,li,time,label";

export function pieces({ w, h, unit, avoid, max }) {
  const wide = 330 * unit;
  const found = [];
  const add = (x, y, x2, y2, rank) => {
    x = Math.max(4, x);
    y = Math.max(4, y);
    x2 = Math.min(w - 4, x2);
    y2 = Math.min(h - 4, y2);
    if (x2 - x < 10 || y2 - y < 8 || (x2 - x) * (y2 - y) < 260) return;
    if (y2 - y > h * 0.34) return;
    // a long line comes off in a few scraps, not as one plank
    const n = Math.max(1, Math.round((x2 - x) / wide));
    for (let i = 0; i < n; i++) {
      const a = x + ((x2 - x) * i) / n;
      const b = x + ((x2 - x) * (i + 1)) / n;
      found.push({ x: (a + b) / 2, y: (y + y2) / 2, hx: (b - a) / 2, hy: (y2 - y) / 2, rank });
    }
  };
  const loose = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).position === "fixed") return true;
    return false;
  };
  const walk = (el) => {
    if (el.closest("[data-theme-fx]") || avoid?.contains(el)) return;
    const b = el.getBoundingClientRect();
    if (b.width < 2 || b.height < 2 || b.bottom < 0 || b.top > h || b.right < 0 || b.left > w) return;
    const kids = [...el.children].filter((c) => !["SCRIPT", "STYLE", "BR"].includes(c.tagName));
    const words = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const many = kids.length > 40;
    if (el !== avoid && !el.contains(avoid) && (words || many || !kids.length || el.tagName.toLowerCase() === "svg")) {
      if (!many && !el.matches(SEEN) && !words) return;
      if (loose(el)) return;
      let r = b;
      if (words) {
        const range = document.createRange();
        range.selectNodeContents(el);
        r = range.getBoundingClientRect();
      }
      const tag = el.tagName;
      add(r.left, r.top, r.right, r.bottom, tag === "IMG" ? 3 : /^H[12]$/.test(tag) ? 4 : tag === "P" ? 2.4 : many ? 2 : 1);
      return;
    }
    if (el !== avoid) kids.forEach(walk);
  };
  walk(document.body);

  // the best known things first, then whatever is furthest from what is already taken
  const out = [];
  const hit = (a, b) => Math.abs(a.x - b.x) < a.hx + b.hx + 6 && Math.abs(a.y - b.y) < a.hy + b.hy + 6;
  while (out.length < max) {
    let best = null;
    let top = -1;
    for (const p of found) {
      if (p.used || out.some((q) => hit(p, q))) continue;
      const near = out.length ? Math.min(...out.map((q) => Math.hypot(p.x - q.x, (p.y - q.y) * 1.3))) : 300;
      const score = p.rank * 90 * unit + Math.min(near, 420 * unit);
      if (score > top) (top = score), (best = p);
    }
    if (!best) break;
    best.used = true;
    out.push(best);
  }
  return out.map(({ x, y, hx, hy }) => ({ x, y, hx, hy }));
}
