---
name: verify-malaysia-miniature
description: "Drives the 大马微缩模型 static 3D miniature viewer (malaysia-miniature) in headless Chrome: switching places, look options, sun slider and picking a building. Use after changing anything under public/ to prove the viewer still loads and responds."
---

# Verify malaysia-miniature

Primary surface: a static browser page served from `public/` (no build, no backend). A WebGL miniature of five places: Penang, JB, KLCC, Bukit Jalil, Semantan.

Serve `public/` on the verification port. Do not drive port 8000 or a deployed site.

Read [features/README.md](features/README.md) before driving. One convenient control is not proof of the other entry points listed there.

## Launch

From the repo root, on a fresh run directory:

```bash
export VERIFY_RUN=/tmp/verify-malaysia-miniature VERIFY_EVIDENCE=/tmp/verify-malaysia-miniature-evidence
rm -rf "$VERIFY_RUN"
.cursor/skills/verify-malaysia-miniature/launch.sh 4822        # optional port argument; default 4822
```

No build step. `launch.sh` runs `python3 -m http.server` on `public/`.

`launch.sh` refuses a port that is already taken, records the server pid in `$VERIFY_RUN/server.pid`, the URL in `$VERIFY_RUN/url`, and waits until the URL answers. Ready means HTTP 200 from `/`; Doctor then checks it is this app.

## Doctor

```bash
.cursor/skills/verify-malaysia-miniature/doctor.sh
```

Read-only. Exits 0 only when the recorded server pid is alive, `$VERIFY_RUN/url` returns HTTP 200 with a page containing `大马微缩模型`, and the process listening on that port is the recorded pid or one of its children. Run it first whenever the page looks wrong. If it fails, do not drive whatever else is on that port; relaunch on a free port.

## Drive

Harness: [`verify-browser.mjs`](verify-browser.mjs), a zero-dependency headless-Chrome CDP driver (Node 22+). It finds `google-chrome`/`chromium` on PATH, the macOS Chrome path, or `$CHROME`. It renders WebGL through SwiftShader, so 3D scenes draw without a GPU.

```bash
B=.cursor/skills/verify-malaysia-miniature/verify-browser.mjs
URL=$(cat "$VERIFY_RUN/url")
node $B start                 # one headless Chrome for this run, isolated profile
node $B goto "$URL/"          # clears the recorded console/network log, then loads
node $B aria                  # outline of visible controls: role, name, pressed/selected state, id
node $B click '#some-id'      # real mouse click; also: click-text 'Label', click-at X Y
node $B shot after.png        # screenshot into $VERIFY_EVIDENCE
node $B log                   # console errors, page errors, HTTP >= 400, failed requests since goto
node $B stop
```

Other commands: `eval 'JS'`, `save NAME.json 'JS'`, `fill SEL VALUE`, `select SEL VALUE`, `check SEL on|off`, `press KEY`, `keydown CODE`/`keyup CODE`, `drag X1 Y1 X2 Y2`, `wheel X Y DY`, `upload SEL FILE`, `text [SEL]`, `viewport W H`. `node $B help` prints the list.

Stable handles in this app:

| Handle | What it is |
| --- | --- |
| `h1` | current place title, e.g. `George Town, Penang`, `KLCC, Kuala Lumpur` |
| `input[name=place][value=penang\|jb\|klcc\|bukitjalil\|semantan]` | place radios, labelled `Penang`, `JB`, `KLCC`, `Bukit Jalil`, `Semantan` |
| `#about` | `资料说明` |
| `#look-white` / `#look-colour` | `白模` / `彩色` |
| `#blur` | `背景虚化` |
| `#names` | `地名` |
| `#sun` | sun slider `阳光从东到西` |
| `#home` | `回到开头` |
| `#view` | the canvas (`role=application`) |

## Evidence

Write proof under `$VERIFY_EVIDENCE/<feature-id>/` (set `VERIFY_EVIDENCE` to that subfolder before `shot`/`save`, or move the files there).

A proof drives the real user path (clicks, typing, keys), not internal state setters. For each driven sub-feature keep:

- the action and the resulting state: a screenshot after the action is required, and the page identity (大马微缩模型) must be visible or recorded in `state.json`
- `node $B aria` or a `save state.json '...'` snapshot of the relevant DOM state (pressed/selected attributes, text, hash)
- `node $B log > $VERIFY_EVIDENCE/<feature-id>/console.log` so silent load failures are visible


Do not report a skipped entry point as verified through a different one.

## Cleanup

```bash
.cursor/skills/verify-malaysia-miniature/cleanup.sh
ls "$VERIFY_EVIDENCE"
```

Stops this run's Chrome and the server pid recorded at launch (only if it still owns the port), removes the Chrome profile, and never deletes `$VERIFY_EVIDENCE`. Afterwards check the evidence files still exist and the port is free (`ss -ltn | grep :4822` prints nothing).

## Helpers

All helpers live beside this file and are executable:

| Helper | Invocation |
| --- | --- |
| `launch.sh` | `.cursor/skills/verify-malaysia-miniature/launch.sh [PORT]` |
| `doctor.sh` | `.cursor/skills/verify-malaysia-miniature/doctor.sh` |
| `verify-browser.mjs` | `node .cursor/skills/verify-malaysia-miniature/verify-browser.mjs <command> ...` |
| `cleanup.sh` | `.cursor/skills/verify-malaysia-miniature/cleanup.sh` |

They share `VERIFY_RUN` and `VERIFY_EVIDENCE`.
