# Panel Printer 3D

TO DO:
Add alt light options in settings
Improve help popup
Drop down top menu in app
licensing text text
improve export options
export options in homepage?
research rude motion (mac)
export for laser engravers?
add more options to top menu nav
make create panel presets collapsed (racks)
increse grid snap with 5mm and 10mm options

Desktop software for **designing and 3D printing panels**: lay out a panel with
real millimetre dimensions, cut mounting holes and openings, and export a
print-ready model.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how the renderer's modules are
organised, the wiring pattern new modules follow, and the validation
conventions.

Panel Printer 3D is a fork of
[Sleek3d](https://github.com/gary909/Sleek3d), a minimal Tinkercad-style modeller
built with [Three.js](https://threejs.org) and
[three-bvh-csg](https://github.com/gkjohnson/three-bvh-csg) for boolean (CSG)
operations.

> **Status:** Electron shell in progress. Startup plays the Digital Sunset
> Studios splash, then opens a launcher listing your saved panels next to a big
> "Create new Panel" tile. The renderer carries over Sleek3d's parametric feature
> set (primitives, booleans, gizmos, undo, STL/OBJ/GLB export) with
> millimetre-accurate sizing. Panel-specific tooling (hole patterns, dimension
> callouts, SVG/DXF import) comes next.

## Quick start

```bash
npm install
npm run dev        # Vite dev server + Electron window (renderer at localhost:5173)
npm run build      # production renderer + main-process build
npm run dist       # package a Windows installer with electron-builder
```

## Roadmap

- [ ] Native file open/save through Electron's main process (project files)
- [ ] Dimension callouts and a millimetre grid readout
- [ ] Parametric hole patterns / mounting-hole libraries
- [ ] SVG / DXF outline import (panel cut-outs, logos, vents)
- [ ] Print-oriented export checks (wall thickness, min feature size)
- [ ] macOS packaging (requires macOS + Apple signing)

## Controls

Sleek3d's shortcuts carry over: click to select, Shift-click to multi-select,
drag the gizmo to move/rotate/scale, `Ctrl/Cmd+Z` undo, `Ctrl/Cmd+D` duplicate,
`Ctrl/Cmd+G` group, right-drag to orbit, scroll to zoom.