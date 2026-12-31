import { ground, lookAs, paintTheme } from "./page.js";

const XHTML = "http://www.w3.org/1999/xhtml";
const dataUrls = new Map();
let cssCache = null;

function toDataUrl(url) {
  if (!url || url.startsWith("data:")) return Promise.resolve(url);
  if (!dataUrls.has(url)) {
    dataUrls.set(
      url,
      fetch(url)
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(url))))
        .then(
          (blob) =>
            new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result);
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            })
        )
        .catch(() => null)
    );
  }
  return dataUrls.get(url);
}

const bare = (s) => s.replace(/["']/g, "").trim();

async function pageCss() {
  if (cssCache) return cssCache;
  const loaded = new Set();
  document.fonts.forEach((f) => {
    if (f.status === "loaded") loaded.add(`${bare(f.family)}|${f.unicodeRange}`);
  });

  const parts = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) {
        parts.push(rule.cssText);
        continue;
      }
      const family = bare(rule.style.getPropertyValue("font-family"));
      const range = rule.style.getPropertyValue("unicode-range") || "U+0-10FFFF";
      const remote = rule.cssText.match(/url\("?([^")]+)"?\)/);
      if (!remote) {
        parts.push(rule.cssText);
        continue;
      }
      if (![...loaded].some((k) => k === `${family}|${range}`)) continue;
      const abs = new URL(remote[1], sheet.href || location.href).href;
      const data = await toDataUrl(abs);
      if (data) parts.push(rule.cssText.replace(remote[0], `url("${data}")`));
    }
  }
  // the clone is a nested <html>, so :root would match the svg instead
  cssCache = parts.join("\n").replace(/:root/g, "html");
  return cssCache;
}

export async function warmCapture() {
  await document.fonts.ready;
  await Promise.all([
    pageCss(),
    ...[...document.images].map((img) => toDataUrl(img.currentSrc || img.src)),
  ]);
}

export async function capturePage(dpr, dark = null) {
  const root = document.documentElement;
  const width = root.clientWidth;
  const height = window.innerHeight;
  const css = await pageCss();

  const body = document.body.cloneNode(true);
  const liveImgs = [...document.body.querySelectorAll("img")];
  const imgs = [...body.querySelectorAll("img")];
  const liveCanvases = [...document.body.querySelectorAll("canvas:not([data-theme-fx])")];
  body
    .querySelectorAll("script,noscript,link,iframe,video,nextjs-portal,vite-error-overlay,[data-theme-fx]")
    .forEach((n) => n.remove());

  // src-based filter rules stop matching once the src is inlined, so read them first
  const looks = [];
  const read = () => liveImgs.forEach((n, i) => { const cs = getComputedStyle(n); looks[i] = [cs.filter, cs.opacity]; });
  if (dark === null) read();
  else lookAs(dark, read);
  await Promise.all(
    imgs.map(async (img, i) => {
      const live = liveImgs[i];
      img.style.setProperty("filter", looks[i][0], "important");
      img.style.setProperty("opacity", looks[i][1], "important");
      img.removeAttribute("srcset");
      img.removeAttribute("loading");
      const r = live.getBoundingClientRect();
      if (r.bottom < 0 || r.top > height) {
        img.style.width = `${r.width}px`;
        img.style.height = `${r.height}px`;
        img.removeAttribute("src");
        return;
      }
      const data = await toDataUrl(live.currentSrc || live.src);
      if (data) img.setAttribute("src", data);
    })
  );
  body.querySelectorAll("canvas").forEach((c, i) => {
    const img = document.createElement("img");
    img.className = c.className;
    img.style.cssText = c.style.cssText;
    try {
      img.src = liveCanvases[i].toDataURL();
    } catch {}
    c.replaceWith(img);
  });

  const html = document.createElementNS(XHTML, "html");
  for (const a of root.attributes) html.setAttribute(a.name, a.value);
  if (dark !== null) paintTheme(html, dark);
  const style = document.createElement("style");
  style.textContent = `${css}
*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}
html,body{background:transparent!important}
html{display:block;height:${height}px;overflow:hidden!important}
body{margin:0;top:${-window.scrollY}px}`;
  html.append(style, body);

  const markup = new XMLSerializer().serializeToString(html);
  const bg = dark === null ? getComputedStyle(document.body).backgroundColor : ground(dark).css;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${bg}"/><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`;

  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
