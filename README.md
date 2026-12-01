# David Mendoza — Portfolio

Personal site for **David Mendoza**, Computer Engineering student at the University of Houston, working on embedded systems, FPGA, RF/SDR, robotics and edge AI.

Hosted on GitHub Pages. Built by hand with plain HTML, CSS and JavaScript: no framework, no build step.

**What's on the page**

- **DRIFTS spotlight.** A live, interactive prototype of the sensor-gated driver monitoring app I'm building, running inside a phone frame.
- **Projects.** A large "selected" panel above an auto-scrolling reel of project cards. Picking a card or a filter updates the panel without moving the page. Clicking a skill chip shows the projects that use it.
- **Playground.** Four games, each built on a real project: Reflex (FPGA reaction timer), Balance (self-balancing robot with a tunable PID controller), Logic (a 16-lesson Classic tutorial from single gates to flip-flops, plus Daily, Hard and Verilog puzzle sets every day, with signal tracing, a streak and a shareable result) and Tune (track a satellite's Doppler drift to decode a METEOR-M2 image).
- **Terminal easter egg.** Press <kbd>~</kbd> anywhere on the page. Try `scope` for the hero's lab mode, or `drifts --versions` for earlier DRIFTS builds.

## Project structure

```
.
├── index.html                 # The portfolio (single page)
├── favicon.svg
├── css/
│   ├── style.css              # Base design system, layout, modals, sims
│   ├── features.css           # Hero scope, DRIFTS spotlight, projects reel, playground, terminal
│   ├── theme.css              # Minimal monochrome theme + Mondrian accents (colours, type, lines)
│   ├── case-study.css         # The project write-up panel
│   └── games.css              # Playground tabs + Balance / Logic / Tune game styles
├── js/
│   ├── main.js                # Nav, theme, carousels, modals, reaction timer, Doppler sim
│   ├── features.js            # Hero scope, projects reel, reaction timer, terminal, etc.
│   ├── projects-data.js       # CONTENT for every project write-up (edit this to update projects)
│   ├── experience-data.js     # CONTENT for each Professional Experience brief
│   ├── case-study.js          # Renders a project write-up or experience brief
│   ├── logic-game.js          # Logic Gates: tutorial, daily modes, Verilog checker
│   └── games.js               # Playground tabs + Balance / Tune games
├── assets/
│   ├── profile/               # Portrait and hero background
│   ├── docs/                  # David_Mendoza_Resume.pdf
│   └── projects/<project>/    # Images and videos for each project
├── projects/
│   └── drifts/
│       ├── index.html             # Current DRIFTS app (served at /projects/drifts/)
│       ├── css/ js/ icons/        # The app's styles, one script per feature, PWA icons
│       ├── manifest.webmanifest   # "Add to Home Screen" / install info
│       ├── sw.js                  # Service worker: offline use (bump CACHE_VERSION on changes;
│       │                          #   vendor/mediapipe keeps its own ENGINE_CACHE)
│       ├── vendor/mediapipe/      # Offline face engine + model (~19 MB, Apache 2.0, keep NOTICE.txt)
│       ├── inside/                # "Inside DRIFTS" explainer; netview*.js = own network viewer reading models/*.tflite
│       ├── v3-bluetooth.html      # Old address, redirects to the app
│       ├── dms-simulation.html    # Vision check: app rules + synthetic driver or live camera (vendor model)
│       ├── portfolio-wrapper.js   # Phone safety notice + desktop "Back to portfolio" link (+ optional status badge)
│       ├── portfolio-nav.css/.js  # Portfolio nav bar for Inside DRIFTS and Build history
│       ├── logo.webp
│       └── versions/              # Build history page (index.html) + v1-vision-tester, v2-sensor-gated, v3-bluetooth, v4-single-file, v5-garage/, v6-offline/
```

## Project write-ups

Each project's write-up (the panel that opens from the "Things I've Built" section) is generated from **`js/projects-data.js`**. You never edit HTML to change one. Just fill in fields:

| Field | What it is | If left `null` / empty |
|---|---|---|
| `facts.context / date / role / status` | Sidebar facts | Row is hidden |
| `links` | e.g. `{ label: 'GitHub', url: '...' }` | Links block hidden |
| `iterations` | `[{ label: 'V1', text: 'what changed and why' }]` | Section hidden |
| `challenge` | Hardest problem and how you solved it | Section hidden |
| `next` | What you'd improve or build next | Section hidden |
| `metrics` | *(held, add later)* key numbers | Hidden |
| `diagram` | *(held, add later)* `{ src: 'assets/...', caption: '...' }` | Hidden |

**See what's missing:** open the site with `?draft` at the end of the URL (for example `https://<your-site>/?draft#project-meteor`). Every empty field shows as a dashed red **TO ADD** box. Visitors never see these.

**Share a specific project:** every write-up has its own link, `https://<your-site>/#project-<id>` (ids: `meteor`, `lerobot`, `fpga`, `balance`, `aircraft`, `water`, `parking`, `line`, `vgg`, `laser`).

### Adding a project

1. Put its media in `assets/projects/<project-name>/`.
2. Add an entry to `js/projects-data.js` (copy an existing one). Use `tier: 'early'` for a short write-up.
3. In `index.html`, copy one `<button class="reel-card">` inside `#reelTrack` and set:
   - `data-project`: the same `id` as in the data file.
   - `data-cat`: one or more of `embedded rf robotics ai circuits` (filter buttons).
   - `data-stack`: skill keywords such as `c arduino sensors` (skill chips).
   - `data-cta`: label on the panel's button, e.g. `Details & videos`.
   - The `<template class="reel-detail">` holds the short Problem / Build / Result shown in the big panel.
4. Update the "builds" count in the hero stats.

### Experience briefs

The "Read the full brief" button on each Professional Experience card opens the same panel with an experience layout: overview, what I did and takeaways, plus role, dates, key numbers and skills on the side. Its content lives in **`js/experience-data.js`**. Link to a brief directly with `https://<your-site>/#experience-<id>` (e.g. `#experience-worldcup`).

**Confidentiality:** signal maps, feed counts, match-day schedules, internal room names/acronyms and contractor names are kept off the site on purpose. Remember that everything in `js/` is publicly readable, so never park sensitive content there, even hidden.

To add a job: add an entry to `js/experience-data.js`, copy the `experience-card` block in `index.html`, and set its button's `data-case-open` to the new `id`.

## DRIFTS versions

**Stable vs testing.** v6 is the **stable** build (since Dec 01 2026, after real-world testing; v5 was stable before it): "Open Full Prototype", the live phone on the portfolio, the Vision check modal's app button, the nav's "Open the app" and `drifts open stable` all point to `projects/drifts/versions/v6-offline/`. v7 (`projects/drifts/`) is **in real-world testing**: marked on the portfolio, the Build history page, the terminal, and inside the app (`data-badge="v7 · in real-world testing"` on its `portfolio-wrapper.js` tag). When v7 becomes stable, point those links at `projects/drifts/` and remove its badge.

Every build stays online. Visitors find them on the **Build history** page (`projects/drifts/versions/`), linked from the DRIFTS section ("Other builds: v1 v2 v3 v4 v5 v7 (testing) · Build history"), from Inside DRIFTS, and from the terminal (`drifts --versions`, `drifts open v2`, `drifts history`).

| Build | Date | Address | What it is |
|---|---|---|---|
| v7 (in real-world testing) | Nov 30 2026 | `projects/drifts/` | Offline face model with v7's rules (blink score, head-pose matrix), research-based Driving Score feeding the sensor stage. Multi-file PWA (`css/`, `js/`, `vendor/`, `sw.js`). |
| v6 (stable) | Dec 01 2026 | `projects/drifts/versions/v6-offline/` | v5's code and rules on v7's offline engine: Face Landmarker from its own `vendor/` (landmarks only), own service worker, installable. No Driving Score. |
| v5 (previous stable) | Nov 17 2026 | `projects/drifts/versions/v5-garage/` | First multi-file, installable build: Garage tab, GPS speed and mileage, driving mode, routine face checks, SOS |
| v4 | Nov 04 2026 | `projects/drifts/versions/v4-single-file.html` | Last single-file build (iOS-style redesign) |
| v3 | Oct 22 2026 | `projects/drifts/versions/v3-bluetooth.html` | Adds the Bluetooth alert module + G29 test rig |
| v2 | Oct 14 2026 | `projects/drifts/versions/v2-sensor-gated.html` | Phone sensors decide when the camera wakes |
| v1 | Oct 07 2026 | `projects/drifts/versions/v1-vision-tester.html` | Vision tester: FaceMesh + MobileNetV2 |

Companion pages: `projects/drifts/inside/` (Inside DRIFTS explainer + network viewer, explains v6's model) and `projects/drifts/dms-simulation.html` (Vision check, v6 rules). Inside DRIFTS and Build history open in the same tab and carry the portfolio's navigation (`projects/drifts/portfolio-nav.css` + `portfolio-nav.js`: same logo, section links, Resume, theme switch shared through localStorage `theme`, plus a DRIFTS row: Inside DRIFTS · Build history · Open the app). Inside DRIFTS uses the portfolio's colours and fonts; light mode is `html.light-mode`, as on the main site.

Things to know:

- **`projects/drifts/v3-bluetooth.html` is a redirect** to the current app, so old home-screen bookmarks keep working. The archived v3 is the one in `versions/`.
- **Archived builds are frozen.** v1–v4 load MediaPipe (and v1 Lucide icons) from public CDNs, pinned to exact versions (`face_mesh@0.4.1633559619`, `camera_utils@0.3.1675466862`, `drawing_utils@0.3.1675466124`, `lucide@1.85.0`) so a library update can't break them. Tailwind's play CDN (`cdn.tailwindcss.com`) is unversioned; if it ever changes, v1 and v4 would be the ones to check.
- **v5 / v6 / v7 alertness score (UFAS).** Same formula (`100 − (0.45 eyes + 0.30 sensors + 0.25 gaze)`), same ceiling penalty (25 per camera alert) and recovery. v5 → v6 changes only the engine; v6 → v7 changes only the rules:
  - *Engine:* v5 = FaceMesh 468 from a CDN (online only). v6 and v7 = Face Landmarker 478, bundled (offline).
  - *Eyes closed:* v5 and v6 = eye-shape ratio (EAR) < 0.21. v7 = eyeBlink blendshape ≥ 0.5, EAR as fallback.
  - *Head angle:* v5 and v6 = nose-position estimate. v7 = the model's 3D head-pose matrix.
  - *Sensor anomaly:* v5 and v6 = any gyro axis > 145°/s adds up to 20. v7 = `js/scoring.js` impulses: hard brake +30, very hard +60, rapid acceleration +20, harsh turn +30. All add for jolts > 2.65 g.
- **How v6 was made** (from v5's source, `DRIFTS_Reinforced_V1_BACKUP`): only `js/vision.js` changed (offline Face Landmarker with blendshapes and matrix off; v5's EAR and nose math unchanged), plus the bundled `vendor/`, a service worker, the manifest, the model-status line in the Sensors tab, storage keys `drifts-v6:*`, and the scroll room. `fusion.js`, `sensors.js`, `session.js` (bar a label), `state.js` are byte-for-byte v5.
- **Two service workers, one site.** v7's worker (`projects/drifts/sw.js`, caches `drifts-v*`) and v6's (`versions/v6-offline/sw.js`, caches `drifts6-*`) each delete only their own old caches. Keep those prefixes distinct if you add another offline build. v6 has its own copy of `vendor/mediapipe/` (19 MB) on purpose, so a future engine update in v7 can't change v6's results.
- **Bottom scroll room (v5 and v6):** each tab's `.screen` has `calc(260px + safe area)` of padding at the bottom so the last buttons clear the floating tab bar (`css/layout.css`; the later `.screen` rule is the one that applies, also on phones).
- **The v5 archive is changed in two ways only (plus the scroll room), so it can be tested next to v6:** its storage keys are `drifts-v5:*` instead of `drifts:*` (separate trip log, Garage and settings), and its service worker is off (`js/pwa.js` is a stub, no `sw.js`, no manifest link), because two DRIFTS workers on one site would delete each other's caches. The scoring code (`session.js`, `fusion.js`, `sensors.js`, `vision.js`) is untouched. Source: `DRIFTS_Reinforced_V1_BACKUP` (outside this repo).
- They all share `projects/drifts/portfolio-wrapper.js` (phone safety notice + "Back to portfolio"). Don't move or rename it.
- The current app's service worker (`sw.js`) covers the whole `projects/drifts/` folder, so it also caches visited versions. That's harmless, but bump `CACHE_VERSION` after editing any file in the folder.

### Adding a DRIFTS version

1. Before replacing the app, copy the current build into `projects/drifts/versions/` (e.g. `versions/v6-<short-name>/`, like `v5-garage/`). Then, as was done for v5: leave out `sw.js`, remove the manifest `<link>`, replace `js/pwa.js` with a stub, rename the storage keys (`drifts:` → `drifts-v6:`), and point the wrapper at `../../portfolio-wrapper.js` with `data-home="../../../../"`. Keep `vendor/mediapipe/` inside the archive folder, since the build loads its face model from there.
2. Just before `</body>`, make sure it has:
   `<script src="../portfolio-wrapper.js" data-home="../../../"></script>`
3. Add a card to `projects/drifts/versions/index.html`, a link to the "Earlier builds" row in `index.html`, the `versions` list in the `drifts` command in `js/features.js`, and a row in the table above.

## Logic Gates game

Everything lives in `js/logic-game.js`.

- **Classic** is a tutorial (`LESSONS`): each lesson introduces a gate or circuit with a short "how it works", its equation, and only the gates met so far (`palette`). To add a lesson, copy one and give it `inputs`, `gates` (`id`, `in`, `col`, `row`), `outputs` and a `target` function per output.
- **Daily (5), Hard (3) and Verilog (5: 3 normal + 2 hard)** are generated in the browser from the visitor's local date (`makeDay()`), so everyone gets the same puzzles that day. All three sets are generated together and no truth table repeats within a day. Puzzles come from `TEMPLATES` (tiers 1–4 normal, h1–h3 hard with NOT and 3-input slots: MUX, MAJ, AND3, OR3, XOR3). Add more shapes there for variety. Daily #1 was 1 Nov 2026 (`DAILY_EPOCH`).
- **Verilog** accepts a combinational subset: `assign` with `& | ^ ~ ?:`, and the primitives `and or xor nand nor xnor not buf` (`compileVerilog()`). Compile errors show the line and don't cost an attempt.
- **Share marks:** 🟩 1 attempt · 🟧 2–5 · 🟥 6–10 · 🟪 11+ · ⬛ unsolved.
- Progress is saved in the browser (`logicClassic2`, `logicDay2`, `logicStreak`).

## Publishing changes

The CSS and JS links in `index.html` end in `?v=...` (for example `css/theme.css?v=20261106b`).
After editing any stylesheet or script, change that value (today's date works) so visitors' browsers fetch the new files instead of a cached copy.
