# Switch place

The top bar switches the miniature between Penang, JB, KLCC, Bukit Jalil and Semantan.

## Sub-features

- `place-default` opens on `George Town, Penang`.
- `place-switch` each radio loads its place and updates the title.
- `place-checked` the chosen radio is checked.

## How to get to it (user POV)

- Open the site.
- Choose `Penang`, `JB`, `KLCC`, `Bukit Jalil` or `Semantan` in the top bar.

## Driving it with verify-browser

Preconditions:

- The instance passed `doctor.sh`, and `verify-browser.mjs start` has run.

- **Default.** `node $B goto "$URL/"`, wait about 4 s. `node $B text h1` is `George Town, Penang`.
- **Switch.** `node $B click-text KLCC`, wait for loading to finish. `h1` reads `KLCC, Kuala Lumpur`, and `input[value=klcc]` is checked.
- **Others.** Repeat for `JB`, `Bukit Jalil`, `Semantan`.
- **Proof.** screenshot per place and `node $B log` with no 404 except favicon.

## Gotchas

- Each place loads its own data and textures; wait until the `正在打开 …` loading text disappears.
- The radios are visually hidden behind labels; `click-text` clicks the label.
