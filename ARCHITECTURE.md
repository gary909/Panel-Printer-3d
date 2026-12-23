# Architecture

This note explains how the renderer (`src/`) is organised after the
modularisation effort: what each module owns, the wiring pattern every module
follows, and the conventions for validating changes.

## Module map

`src/main.js` (~1,600 lines) is the composition root: it creates the scene,
camera, renderer and `state`, then wires every controller together. Everything
else is a focused module with a single charter.

### Controllers (factory modules created by `main.js`)

| Module | Charter |
| --- | --- |
| `commands.js` | Undo/redo plumbing: transform snapshots, the shared `commitHistory` completion sequence, every command factory (`commandAdd`, `commandAddMany`, `commandDelete`, …), `performUndo` / `performRedo` |
| `transformGestures.js` | Every user path that moves/resizes shapes: gizmo drags, the inspector Size & Position fields, the body drag. Drives the gesture ruler overlay; one undo step per gesture |
| `gestureOverlay.js` | The live move/rotate/scale rulers and readout chip rendered during a transform gesture; owns the shared gesture state |
| `booleanTools.js` | Editor-level combine/subtract/intersect plus the parametric recipe that keeps boolean results editable (geometry maths stays in `booleans.js`) |
| `inspectorActions.js` | The inspector's editing gestures: scale slider, colour picker, parameter change/commit, and the shape-rebuild helper history replays through |
| `selectionOps.js` | Selection-wide actions: duplicate, clipboard, group/ungroup, select-all, arrow-key nudges, align, drop-to-plane |
| `placementController.js` | Ghost placement for new shapes, the two-click line chain, and the placement/move coordinate guide |
| `selectionFrame.js` | On-selection transform handles: the resize frame, rotation arcs, line endpoint handles |
| `interaction.js` | Raw pointer/keyboard events: picking, selection, click-vs-drag thresholds, hover cursors, shortcuts. Owns no policy — every decision is a callback |
| `cameraView.js` | The editor camera and every view transition: tweens, zoom, fit, plan views, the view cube |
| `projectController.js` | Projects on the home screen: create, open, rename, delete, autosave scheduling |
| `referenceEditing.js` | Editing gestures for a selected reference image (upload, aspect/opacity/on-top/facing) |

### Widgets (DOM-scoped modules)

| Module | Charter |
| --- | --- |
| `ui.js` | Wiring and the global `refresh()` orchestration; the inspector open/close lifecycle |
| `inspectorRows.js` | The inspector's parameter-row engine: sliders, fields, selects, the font-picker popup |
| `addPanel.js` | The "Add" panel: category tabs, item list, open/close animation |
| `referencePanel.js` | The reference-image upload and controls widget |
| `home.js`, `createPanelDialog.js`, `saveAs.js`, `settingsPanel.js`, `textDialog.js`, `licencesDialog.js` | Screens and dialogs |

### Pure / leaf modules

`shapes.js` (parametric factories + `SHAPE_DEFS`), `booleans.js` (CSG
geometry maths), `selectionResize.js`, `selectionBounds.js`, `lineMarking.js`,
`settings.js`, `history.js` (the undo stacks), `save.js` / `projects.js`
(serialisation and the user-data store), `exporter.js` / `threeMF.js`
(lazy-loaded on first export), plus the small rendering helpers (grid,
lighting, scene, ruler, fresh outlines, screenScale).

## The wiring pattern

Every controller follows the same three rules:

1. **Factory + identical-name destructure.** A module exports
   `createX({ deps… })` and returns an object of named functions.
   `main.js` destructures it with the same names the old code used, so call
   sites never change during an extraction:
   `const { performUndo, commandAdd, … } = commands;`

2. **Direct refs for early objects, closures for later ones.** Anything
   already constructed (`scene`, `state`, `history`, hoisted helpers) is
   passed by value. Anything created *after* the module
   (`ui`, `interaction`, `selectionFrame`, `placementController`, `projects`)
   is passed as a closure seam — safe because seams only run on user action,
   long after initialisation:
   `refreshUI: () => ui.refresh(), setSelected: (o) => interaction.setSelected(o)`

3. **One undo step per gesture.** Continuous inputs keep a `before` snapshot
   (`scaleBefore`, `resizeGesture`, `bodyDrag.entries`, `nudgeGesture`, …) and
   commit a single command when the gesture ends. Commands are plain
   `{ undo, redo }` pairs pushed through `commitHistory`, which centralises
   the completion sequence (history → history UI → autosave → optional
   refresh/measure/ruler).

### Creation order

`main.js` constructs, in order: renderer/scene/camera → `state` →
`history` → `commands` → `booleanTools` → `inspectorActions` →
`referenceEditing` → `selectionOps` → `transformGestures` →
`placementController` → `ui` → `selectionFrame` → `interaction` →
`projects`. Forward references between these (e.g. `commands` receiving
`rebuildShape` from `inspectorActions`, created later) always go through
closure seams, never by value.

## Build layout

`vite.config.js` splits a long-lived `vendor-three` chunk, and CSG evaluation
(plus the three-bvh-csg / three-mesh-bvh code it needs) lives in a lazy
`csgWorker` Web Worker chunk, so heavy boolean passes never block the renderer
and web deployments re-download only the small app chunk (~237 KB) on a
release. `exporter.js` (and `fflate`/`threeMF` with it) is dynamically
imported on first export and never touches the initial load.

## Validation conventions

- `npm run lint && npm test && npm run build` must pass before every commit
  (`tests/` covers the pure modules and the command layer, including the
  regression lock on duplicate/paste undo).
- Behaviour-affecting changes get a **live smoke**: launch with
  `--remote-debugging-port=9223`, drive the real UI through CDP pointer and
  keyboard events in a *temporary project*, and delete the temp project
  afterwards. The user's own projects are never touched.
- CDP gotchas worth remembering: mouse events need `clickCount: 1`; the
  `mouseMoved` `button` must be `'none'` (a numeric `0` is silently rejected,
  which quietly breaks click-dependent flows); camera entrance tweens need
  ~2 s to settle; the default view is a tight orthographic frame, so keep
  assertions screen-relative rather than assuming visible floor space.
