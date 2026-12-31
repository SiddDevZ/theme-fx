# Writing an effect

An effect is a plain object:

```js
export const boom = {
  id: "boom",
  name: "Boom",
  warm() {},   // optional, called when the page is idle. load pictures, compile shaders
  hold() {},   // optional, called after warm when this effect is the chosen one
  drop() {},   // optional, another effect was chosen. stop everything
  turn() {},   // optional, clicked again while running. return true if you turned round
  play({ toDark, origin, flip }) {}, // origin is the middle of the button in px. call flip() once, when the page is hidden
};
```

- Everything you add to the page carries `data-theme-fx` and is gone when `play` is done.
- `flip()` may be called more than once, only the first one counts.
- `live()` in `live.js` runs sprites and pictures over the real page. `cat.js` is the shortest example.
- `capturePage(dpr, dark)` in `capture.js` gives a canvas with the page as it looks in either theme.
- `page.js` knows the site: `isDark()`, `ground(dark)` for the bare page colour, `seenButton()`.
