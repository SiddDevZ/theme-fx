import { isDark, paintTheme, pressed, seenButton, setSite } from "./page.js";

const KEY = "theme";
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const middle = (el) => {
  const b = el.getBoundingClientRect();
  return [b.x + b.width / 2, b.y + b.height / 2];
};

/**
 * Turns a button into a theme switch with an effect.
 *
 *   themeSwitch("#theme", { effect: venom })
 *
 * button      element or selector
 * effect      one of the effects in this package
 * attribute   "class" puts .dark on <html>, "data-theme" sets data-theme="dark"
 * flip        change the theme yourself, for example (dark) => setTheme(dark ? "dark" : "light")
 */
export function themeSwitch(button, { effect, attribute = "class", flip } = {}) {
  setSite({ button, attribute });
  let current = effect;
  let running = false;

  const change = (dark) => {
    if (flip) return flip(dark);
    paintTheme(document.documentElement, dark);
    try {
      localStorage.setItem(KEY, dark ? "dark" : "light");
    } catch {}
  };

  const ready = () => {
    if (calm() || !current) return;
    const fx = current;
    Promise.resolve(fx.warm?.())
      .then(() => fx === current && fx.hold?.())
      .catch(() => {});
  };

  async function play(from = seenButton()) {
    // a second click while it runs turns the effect round, if it can do that
    if (current?.turn?.() || running) return;
    const toDark = !isDark();
    const once = () => isDark() !== toDark && change(toDark);
    if (!current || calm()) return once();
    running = true;
    try {
      await current.play({ toDark, origin: from ? middle(from) : [innerWidth / 2, 0], flip: once });
    } catch (e) {
      console.warn("[theme-fx]", e);
      once();
    } finally {
      running = false;
    }
  }

  const click = (e) => {
    const b = pressed(e.target);
    if (b) play(b);
  };
  document.addEventListener("click", click);
  if ("requestIdleCallback" in window) requestIdleCallback(ready, { timeout: 2000 });
  else setTimeout(ready, 600);

  return {
    play,
    use(next) {
      current?.drop?.();
      current = next;
      ready();
    },
    destroy() {
      current?.drop?.();
      document.removeEventListener("click", click);
    },
  };
}
