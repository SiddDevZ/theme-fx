# theme-fx

Dark mode switches that go way too far.

**[Try them here](https://sidddevz.github.io/theme-fx/)**

[![Black goo tears the words off a page and dark mode is underneath, then a white cat walks past and brings light mode back](.github/demo.webp)](https://sidddevz.github.io/theme-fx/)

| | |
|---|---|
| **Venom** | Black goo bursts out of your theme button, grabs the words off the page and eats them. Dark mode was underneath. |
| **Cat** | A very happy cat walks past the camera. The black one brings dark mode, the white one brings light. |

They work on the page you already have: your words, your fonts, your colours. No dependencies.

## Use it

```sh
npm install github:SiddDevZ/theme-fx
```

```html
<button id="theme" aria-label="Switch theme">Theme</button>
```

```js
import { themeSwitch } from "theme-fx";
import venom from "theme-fx/venom"; // or theme-fx/cat

themeSwitch("#theme", { effect: venom });
```

It bursts out of your button. Want it from somewhere else? Say where:

```js
themeSwitch("#theme", { effect: venom, from: "top right" });
```

It puts `.dark` on `<html>` and remembers the choice in `localStorage.theme`.

To start in the right theme without a flash, put this in your `<head>`:

```html
<script>
  if (localStorage.theme === "dark") document.documentElement.classList.add("dark");
</script>
```

### React and Next.js

With [next-themes](https://github.com/pacocoursey/next-themes), let it change the theme and theme-fx do the show:

```jsx
"use client";
import { useEffect } from "react";
import { useTheme } from "next-themes";

export function ThemeButton() {
  const { setTheme } = useTheme();
  useEffect(() => {
    let fx;
    let gone = false;
    Promise.all([import("theme-fx"), import("theme-fx/venom")]).then(([{ themeSwitch }, { default: effect }]) => {
      if (!gone) fx = themeSwitch("#theme", { effect, flip: (dark) => setTheme(dark ? "dark" : "light") });
    });
    return () => {
      gone = true;
      fx?.destroy();
    };
  }, [setTheme]);
  return <button id="theme" aria-label="Switch theme">Theme</button>;
}
```

`next-themes` needs `attribute="class"`, or pass the same attribute here.

### No build step

```html
<script type="module">
  import { themeSwitch } from "https://cdn.jsdelivr.net/gh/SiddDevZ/theme-fx/src/index.js";
  import cat from "https://cdn.jsdelivr.net/gh/SiddDevZ/theme-fx/src/cat.js";
  themeSwitch("#theme", { effect: cat });
</script>
```

## Options

| | |
|---|---|
| `effect` | the effect to play |
| `from` | where it bursts out: `"top right"`, `"top left"`, `"bottom right"`, `"bottom left"`, `"center"`, `[x, y]`, an element or a selector. Your button by default |
| `speed` | `1` is normal, `0.5` takes twice as long, `2` is twice as fast |
| `attribute` | `"class"` (default) uses `.dark`. `"data-theme"` sets `data-theme="dark"` |
| `flip` | change the theme yourself: `(dark) => {}` |

`themeSwitch` returns `{ play(from), use(effect), destroy }`.

## Good to know

- It needs WebGL2. Without it, and for people who ask for reduced motion, the theme just switches.
- Venom takes a picture of your page first. Images and fonts from another domain only show up in it if that domain allows it (CORS). For Google Fonts, add `crossorigin` to the `<link>`.
- Click again while Venom is running and it turns round.
- Want to make your own? An effect is one small object, see [src/README.md](src/README.md).

## Licence

MIT. The cats were made with an image model.

Made by [@buildwithsid](https://x.com/buildwithsid)
