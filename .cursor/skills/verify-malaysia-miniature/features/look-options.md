# Look options and sun

The bottom bar changes the rendering: white model or colour, background blur, place names, sun direction, and reset.

## Sub-features

- `look-white` switches to the white model.
- `look-colour` switches back to colour.
- `blur-toggle` toggles background blur.
- `names-toggle` hides and shows place names.
- `sun-move` moves the sun slider.
- `reset-view` `回到开头` restores the starting angle.

## How to get to it (user POV)

- Use the bottom bar: `白模`, `彩色`, `背景虚化`, `地名`, `阳光`, `回到开头`.

## Driving it with verify-browser

Preconditions:

- The instance passed `doctor.sh`, and `verify-browser.mjs start` has run.

- **White.** `node $B click-text 白模`. `#look-white` is checked and the model turns white.
- **Colour.** `node $B click-text 彩色`. `#look-colour` is checked.
- **Blur / names.** `node $B click '#blur'`, `node $B click '#names'`; read `.checked` after each.
- **Sun.** `node $B eval` is not a user action; drag the slider with `drag` or focus it and press arrow keys.
- **Reset.** drag the canvas, then `node $B click '#home'`.
- **Proof.** screenshots and checked states.

## Gotchas

- Look changes are visual; compare screenshots, not only the checked state.
