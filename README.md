# Cookie Cutter Designer

A free, browser-only tool to design cookie cutters and clay cutters for 3D printing. Pick a shape, set the size and wall thickness, check the live 3D preview and download a print-ready STL. Everything runs locally in your browser, there is no backend and no account.

![Screenshot](docs/screenshot.png)

## Features

- Shape presets: cat head, circle, heart, star, oval.
- Your own shapes: import an SVG, draw with the 2D point editor, or copy a preset and edit it. Custom shapes are saved in your browser.
- Corner rounding from 0 to 2 mm, for presets and custom shapes.
- Press mold (stamp) mode: a block with a cavity in the shape, for pressing clay or dough. Block size, cavity depth, draft, clearance, grip notches and more are adjustable.
- Pusher: an optional plate with a handle that fits in the cutter and pushes the clay out. Its clearance follows the cutter.
- Detail lines: draw open lines (eyes, whiskers) in the 2D editor. They become thin ribs in the cutter, slots in the pusher and raised lines on the stamp.
- Photo to shape: load an image, set the threshold, check the traced outline and use it as a shape.
- Export as STL or 3MF. A cutter with a pusher gives a zip with two STLs, or one 3MF with both parts arranged side by side.
- Batch export: a zip with one file per size, in the chosen mode and format.
- Export and import your settings and custom shapes as a JSON file.
- Constant wall thickness at every size: the outline is offset, not scaled, so a 25 mm and a 55 mm cutter both get the same wall.
- Sliders and number fields for size (by width or height), wall, cutting edge, height, flange thickness and width, taper and clearance.
- Live 3D preview with orbit camera, print bed grid and dimension lines.
- Print checks in plain language: wall too thin, wall not a multiple of your line width, tiny details, height, and fit on your bed.
- Fully configurable for your own printer: built-in profiles, a custom profile with nozzle, line width and bed size, and saved named profiles.
- Material notes for PLA, PETG, TPU or your own material.
- Dutch and English interface.
- Settings are saved in your browser (localStorage).
- Binary STL export, named `<shape-name>_<width>mm.stl` (with `_cutter`, `_pusher` or `_stamp` when there are several parts or a stamp).

Print with the flange on the bed and the cutting edge up. Cutter and stamp are printed mirrored by default ("Mirror for use" under Advanced), because you use them flipped over and the cookie then matches the design. The pusher is not mirrored.

## Custom shapes

**Import an SVG.** Use "Import SVG" in the Shape section, or drop an `.svg` file on the page. Only the outer closed shape is used. Curves are turned into a polygon, and the result is scaled to the target width. Set the target width and the curve tolerance (mm) under "Import SVG". If it fails you get a message such as "not closed" or "no shapes found".

**Point editor.** Switch to "2D edit" above the preview. Presets cannot be edited, use "Edit copy" or "New shape" first.

- Drag a point to move it. Click a line to add a point.
- Remove a point with right-click, Alt-click, the Delete key or the "Remove point" button.
- "Mirror" draws only the right half and mirrors it around the y-axis (dashed line). Turning it off turns the mirrored outline into normal points.
- "Snap" locks points to a 0.5 mm grid. Scroll or pinch (touch or trackpad) to zoom, drag the background or use two fingers to pan, "Fit" shows everything.
- Undo and redo with Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z.
- If the outline crosses itself you get a warning and no 3D model until it is fixed.

The editor works in the drawing's own units. The size slider sets the final width.

**Photo to shape.** Use "Import photo" in the Shape section, or drop an image on the page. A dialog shows the image with the selected area in orange and the traced outline next to it. Set the threshold (or press "Auto"), try "Invert" when the background was selected, and adjust blur, simplify and the target width. "Use transparency" is available for PNGs with a transparent background. "Use shape" adds it to My shapes, where you can refine it in the point editor. Everything stays in your browser.

**Detail lines.** In the 2D editor choose "Detail lines" next to "Outline". Click to add points, press Enter or double-click to finish a line, Escape cancels. Click a line to select it and press Delete to remove it, drag its points to move them. Undo and redo cover lines too. Presets have no lines, make a copy first. Open the "Detail lines" section in the panel to set rib width, how far the ribs stop below the cutting edge (relative to the cutter height), wall overlap and end shape. Lines scale with the shape.

**Stamp and pusher.** Switch to "Press mold (stamp)" at the top of the panel. Print the stamp with the flat side on the bed and the cavity up. The block grows by itself when the shape needs more margin (the panel shows the real block size). In cutter mode, tick "Include pusher": print the pusher with the plate on the bed and the handle up. With a pusher you can preview the cutter, the pusher or both.

**Batch export.** Type widths such as `25, 30, 35, 45, 55` in the Batch export section and download a zip with one file per width, named `<shape-name>_<width>mm.stl` (or `.3mf`, `_stamp`, `_cutter` and `_pusher` depending on the mode and format). Wall, flange and taper stay the same for every size.

**Settings file.** "Export settings" saves a JSON file with your settings and custom shapes. "Import" loads it again after asking for confirmation.

![Point editor](docs/editor.png)

![Cutter with pusher](docs/pusher.png)

![Stamp](docs/stamp.png)

![Photo import](docs/photo.png)

## Quick start

```bash
npm install && npm run dev
```

Then open the URL that Vite prints. Add `?view=edit` or `?view=3d` to choose the initial tab.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Typecheck and build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm run test` | Run the unit tests (Vitest) |
| `npm run typecheck` | Run the TypeScript compiler without emitting |

## How the geometry works

The code in `src/geometry/` is plain TypeScript with no React or three.js. Given a closed 2D outline `inner` in millimetres:

1. The flange is `inner` offset by `wall + flangeWidth`, extruded `flangeThickness` at z = 0.
2. The wall is `inner` offset by `wall`, from the flange up to `height - taper`.
3. The cutting edge is the top `taper` mm, built from stepped slices that shrink the outer offset from `wall` to `edge`. The inside stays straight.
4. Clearance is added to `inner` first, so the cutter is slightly larger than the shape.

Offsets use Clipper (`js-angusj-clipper`) with mitre joins so sharp points stay sharp. The result is a closed mesh of plain arrays (`positions`, `indices`). A thin adapter in `src/ui/meshGeometry.ts` turns it into a three.js geometry for preview, and `src/export/stl.ts` writes the binary STL.

## Add a printer profile

Printer profiles are listed in `src/config/printers.ts`. Add an entry:

```ts
{ id: 'my-printer', name: 'My Printer', nozzleDiameter: 0.4, lineWidth: 0.4, bedX: 220, bedY: 220, bedZ: 250 },
```

Users can also create and save their own profiles in the app, without code changes.

## Add a shape preset

1. Write a function in `src/shapes/presets.ts` that returns a polygon (`normalizeOutline` makes it counter-clockwise, scales it and centers it).
2. Add it to `SHAPE_PRESETS` with a stable English `id` and a `defaultWidth` in mm.
3. Add the display names `shape.<id>` to both dictionaries in `src/i18n/dictionaries.ts`.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Food safety disclaimer

3D printed parts are not food safe by default. Layer lines are porous and hard to clean, PLA softens in warm water, and filaments can contain additives. This tool is meant mainly for clay and polymer clay. If you use a printed cutter with dough, you do so at your own risk: use a food-safe filament, keep contact short, and do not put it in the dishwasher. The warnings in the app are hints, not a guarantee.

## License

MIT, see [LICENSE](LICENSE).
