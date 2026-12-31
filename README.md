# theme-fx

Dark mode switches that go way too far.

| | |
|---|---|
| **Venom** | Black goo bursts out of your theme button, grabs the words off the page and eats them. Dark mode was underneath. |
| **Cat** | A very happy cat walks past the camera. The black one brings dark mode, the white one brings light. |
| **Rip** | Your page is cloth, and something behind it wants out. |
| **Popcorn** | Real popcorn floods the page and falls away. Blackberries for dark mode. |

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
import venom from "theme-fx/venom"; // or cat, rip, popcorn

themeSwitch("#theme", { effect: venom });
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
| `attribute` | `"class"` (default) uses `.dark`. `"data-theme"` sets `data-theme="dark"` |
| `flip` | change the theme yourself: `(dark) => {}` |

`themeSwitch` returns `{ play, use(effect), destroy }`.

## Good to know

- It needs WebGL2. Without it, and for people who ask for reduced motion, the theme just switches.
- Venom and Rip take a picture of your page first. Images and fonts from another domain only show up in it if that domain allows it (CORS). For Google Fonts, add `crossorigin` to the `<link>`.
- Click again while Venom is running and it turns round.
- Want to make your own? An effect is one small object, see [src/README.md](src/README.md).

## Licence

MIT. The cats were made with an image model. Where the food photos come from is in [assets/popcorn-sources.md](assets/popcorn-sources.md).

Made by [@buildwithsid](https://x.com/buildwithsid)
