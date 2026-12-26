# Pick a building and about

Clicking a building shows its name. `资料说明` opens the data notes.

## Sub-features

- `pick-building` clicking a building shows its name.
- `about-open` `资料说明` opens the notes.

## How to get to it (user POV)

- Click a building in the miniature.
- Choose `资料说明` at the top right.

## Driving it with verify-browser

Preconditions:

- The instance passed `doctor.sh`, and `verify-browser.mjs start` has run.

- **Pick.** `node $B goto "$URL/"`, wait, `node $B click-at 640 420` on a building. A name label appears.
- **About.** `node $B click '#about'`. The notes panel opens.
- **Proof.** screenshots.

## Gotchas

- Clicking empty ground or water shows nothing; try another point.
- Orbit drag and click are distinguished by movement; use `click-at`, not `drag`.
