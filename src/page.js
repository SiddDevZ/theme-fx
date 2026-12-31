// what the effects need to know about the site they run on
const site = { button: null, attribute: "class", from: null, speed: 1 };

export function setSite(options) {
  Object.assign(site, options);
}

// 1 is how an effect was meant, 0.5 takes twice as long
export const speed = () => Math.min(4, Math.max(0.1, Number(site.speed) || 1));

export function paintTheme(root, dark) {
  if (site.attribute === "class") {
    root.classList.toggle("dark", dark);
    root.classList.toggle("light", !dark && root.classList.contains("light"));
  } else root.setAttribute(site.attribute, dark ? "dark" : "light");
  if (root.style.colorScheme) root.style.colorScheme = dark ? "dark" : "light";
}

export function isDark(root = document.documentElement) {
  return site.attribute === "class" ? root.classList.contains("dark") : root.getAttribute(site.attribute) === "dark";
}

// the button may be a selector, so a site can have one in the header and one in the phone menu
export const buttons = () => (typeof site.button === "string" ? [...document.querySelectorAll(site.button)] : site.button ? [site.button] : []);
export const pressed = (target) => buttons().find((b) => b.contains(target)) || null;
export const seenButton = () => buttons().find((b) => b.getClientRects().length) || null;

const middle = (el) => {
  const b = el.getBoundingClientRect();
  return [b.x + b.width / 2, b.y + b.height / 2];
};

// where an effect bursts out: "top right", [x, y], an element or a selector. the button when nothing is said
const SIDE = /^(top|bottom|left|right|center)( (left|right))?$/;
export function origin(button, from = site.from) {
  const w = document.documentElement.clientWidth;
  const h = innerHeight;
  if (Array.isArray(from)) return from;
  if (typeof from === "string" && SIDE.test(from)) {
    const x = from.includes("left") ? 36 : from.includes("right") ? w - 36 : w / 2;
    const y = from.includes("top") ? 36 : from.includes("bottom") ? h - 36 : h / 2;
    return [x, y];
  }
  const el = (typeof from === "string" ? document.querySelector(from) : from) || button || seenButton();
  return el ? middle(el) : [w - 36, 36];
}

const clearColour = (c) => c === "transparent" || /[,/]\s*0\)$/.test(c);

// reads something from the page as it looks in the other theme, without anybody seeing it
export function lookAs(dark, read) {
  const root = document.documentElement;
  const was = isDark();
  if (was === dark) return read();
  const before = [root.className, root.getAttribute(site.attribute), root.style.colorScheme];
  const still = document.createElement("style");
  still.textContent = "*,*::before,*::after{transition:none!important}";
  document.head.append(still);
  paintTheme(root, dark);
  try {
    return read();
  } finally {
    root.className = before[0];
    if (site.attribute !== "class") before[1] === null ? root.removeAttribute(site.attribute) : root.setAttribute(site.attribute, before[1]);
    root.style.colorScheme = before[2];
    void root.offsetWidth;
    still.remove();
  }
}

// the colour of the bare page in a theme, as css and as 0..1 numbers
const dot = () => {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  return c.getContext("2d", { willReadFrequently: true });
};
export function ground(dark) {
  const css = lookAs(dark, () => {
    for (const el of [document.body, document.documentElement]) {
      const c = getComputedStyle(el).backgroundColor;
      if (!clearColour(c)) return c;
    }
    return dark ? "#0a0a0a" : "#ffffff";
  });
  const ctx = dot();
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  return { css, rgb: [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v / 255) };
}
