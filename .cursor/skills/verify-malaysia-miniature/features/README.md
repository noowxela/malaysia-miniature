# malaysia-miniature verification map

This directory is the maintained source for verifying the user-facing behavior of 大马微缩模型 (malaysia-miniature). Read the index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch a private instance with `launch.sh` from [../SKILL.md](../SKILL.md). The URL is in `$VERIFY_RUN/url`, normally `http://127.0.0.1:4822`.
- Run `doctor.sh` and require its `doctor: ok` line.
- Never drive an instance this run did not start (a dev server on a default port, or the public site).


## Driving conventions

- Start every recipe from a fresh load of that URL unless its preconditions say otherwise.
- Prefer ids and accessible names listed in each recipe over coordinates. Use `click-at` only for the canvas/map itself.
- Keep proof files under `$VERIFY_EVIDENCE/<feature-id>/`.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes a screenshot and an `aria` outline or `state.json`.
- Record the feature ID and the entry point used with every artifact.
- Report an unreachable path with the attempted action and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with verify-browser` starts with `Preconditions:` and pairs each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

## Features

- [Switch place](./switch-place.md) covers the five place radios and the loading of each miniature.
- [Look options and sun](./look-options.md) covers 白模/彩色, 背景虚化, 地名, the sun slider and 回到开头.
- [Pick a building and about](./pick-building.md) covers clicking a building to see its name, and the 资料说明 panel.
